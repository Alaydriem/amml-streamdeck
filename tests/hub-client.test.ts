import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HubClient, MAX_PENDING_PRESSES } from "../src/hub-client";
import { ANY_INSTANCE, type ControlKey } from "../src/messages";
import { catalog, group } from "./support/catalog";
import { FakeHub } from "./support/fake-hub";
import { ManualClock } from "./support/manual-clock";

const KEY: ControlKey = { instance: ANY_INSTANCE, modId: "@alaydriem/dejavu", control: "record", step: 0 };
const one = catalog({ id: "a", groups: [group("@alaydriem/dejavu")] });
const two = catalog({ id: "b", groups: [group("@alaydriem/dejavu")] });

let hub: FakeHub;
let clock: ManualClock;
let client: HubClient;
let catalogs: string[][];
let statuses: string[];

beforeEach(async () => {
	hub = new FakeHub();
	await hub.start([one]);
	clock = new ManualClock();
	client = new HubClient({ schedule: clock.schedule });
	catalogs = [];
	statuses = [];
	client.on("catalog", (instances) => catalogs.push(instances.map((instance) => instance.id)));
	client.on("status", (status) => statuses.push(status));
});

afterEach(async () => {
	client.setPairing(undefined);
	await hub.stop();
});

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });

async function connected(): Promise<void> {
	client.setPairing(hub.pairing());
	await until(() => expect(catalogs.length).toBeGreaterThan(0));
}

function presses(): { press: number; instance: string | null; step: number }[] {
	return hub.received as { press: number; instance: string | null; step: number }[];
}

describe("HubClient", () => {
	it("reconnects_after_the_hub_changes_owner", async () => {
		await connected();
		const port = hub.port;
		await hub.stop();
		await until(() => expect(clock.size).toBe(1));
		for (let failed = 2; failed <= 5; failed++) {
			clock.fire();
			await until(() => expect(clock.waits.length).toBe(failed));
		}
		expect(clock.waits).toEqual([1000, 2000, 5000, 5000, 5000]);

		const next = new FakeHub();
		await next.start([two], port);
		try {
			clock.fire();
			await until(() => expect(catalogs).toEqual([["a"], ["b"]]));

			await next.stop();
			await until(() => expect(clock.waits.length).toBe(6));
			expect(clock.waits[5]).toBe(1000);
		} finally {
			await next.stop();
		}
	});

	it("tries again after a 403 every 30 s", async () => {
		client.setPairing({ ...hub.pairing(), secret: "old" });
		await until(() => expect(clock.size).toBe(1));
		expect(client.status).toBe("rejected");
		for (let attempt = 2; attempt <= 4; attempt++) {
			clock.fire();
			await until(() => expect(clock.waits.length).toBe(attempt));
		}
		expect(clock.waits).toEqual([30000, 30000, 30000, 30000]);
		expect(clock.size).toBe(1);
		expect(hub.attempts).toBe(4);
		expect(statuses).toEqual(["rejected"]);
	});

	it("tries a refused pairing text again at once when the same settings arrive", async () => {
		hub.refuseWith = 403;
		client.setPairing(hub.pairing());
		await until(() => expect(clock.size).toBe(1));
		hub.refuseWith = undefined;
		client.setPairing(hub.pairing());
		// A second arrival while the connect runs does not start another one.
		client.setPairing(hub.pairing());
		expect(client.status).toBe("rejected");
		expect(clock.size).toBe(0);
		await until(() => expect(catalogs).toEqual([["a"]]));
		expect(hub.attempts).toBe(2);
		client.setPairing(hub.pairing());
		expect(client.connecting).toBe(false);
	});

	it("keeps trying after a 404 and keeps that the hub is too old", async () => {
		hub.refuseWith = 404;
		client.setPairing(hub.pairing());
		await until(() => expect(clock.waits).toEqual([1000]));
		expect(client.status).toBe("outdated");
		clock.fire();
		expect(client.status).toBe("outdated");
		await until(() => expect(clock.waits).toEqual([1000, 2000]));
		hub.refuseWith = undefined;
		clock.fire();
		await until(() => expect(catalogs).toEqual([["a"]]));
		expect(statuses).toEqual(["outdated", "connected"]);
	});

	it("tries again after a 503", async () => {
		hub.refuseWith = 503;
		client.setPairing(hub.pairing());
		await until(() => expect(clock.waits).toEqual([1000]));
		hub.refuseWith = undefined;
		clock.fire();
		await until(() => expect(catalogs).toEqual([["a"]]));
		expect(statuses).not.toContain("rejected");
	});

	it("sends a press and resolves on accepted", async () => {
		await connected();
		const done = client.press(KEY);
		const named = client.press({ ...KEY, instance: "a", step: -1 });
		await until(() => expect(presses().length).toBe(2));
		expect(presses()[0]).toEqual({ type: "press", press: presses()[0].press, instance: null, mod_id: KEY.modId, control: "record", step: 0 });
		expect(presses()[1]).toMatchObject({ instance: "a", step: -1 });
		for (const sent of presses()) hub.send({ type: "accepted", press: sent.press });
		await expect(done).resolves.toBeUndefined();
		await expect(named).resolves.toBeUndefined();
	});

	it("rejects a refused press with the reason", async () => {
		await connected();
		const done = expect(client.press(KEY)).rejects.toThrow("ambiguous");
		await until(() => expect(presses().length).toBe(1));
		hub.send({ type: "refused", press: presses()[0].press, reason: "ambiguous" });
		await done;
	});

	it("rejects a press with no answer after 5 s", async () => {
		await connected();
		const done = expect(client.press(KEY)).rejects.toThrow("timeout");
		expect(clock.waits).toEqual([5000]);
		clock.fire();
		await done;
	});

	it("rejects a press when the socket closes, or when there is none", async () => {
		await expect(client.press(KEY)).rejects.toThrow("offline");
		await connected();
		const done = expect(client.press(KEY)).rejects.toThrow("closed");
		await hub.stop();
		await done;
	});

	it("refuses a press when too many wait for an answer", async () => {
		await connected();
		const waiting = Array.from({ length: MAX_PENDING_PRESSES }, () => client.press(KEY).catch((error) => error.message));
		await expect(client.press(KEY)).rejects.toThrow("busy");
		client.setPairing(undefined);
		expect(new Set(await Promise.all(waiting))).toEqual(new Set(["closed"]));
		expect(clock.size).toBe(0);
	});

	it("keeps a hub that answers the ping", async () => {
		const beat = new ManualClock();
		client = new HubClient({ schedule: clock.schedule, heartbeat: beat.schedule });
		client.on("catalog", (instances) => catalogs.push(instances.map((instance) => instance.id)));
		await connected();
		for (let ping = 0; ping < 3; ping++) {
			expect(beat.size).toBe(1);
			beat.fire();
			await new Promise((resolve) => setTimeout(resolve, 50));
		}
		expect(client.status).toBe("connected");
		expect(beat.waits).toEqual([10000, 10000, 10000, 10000]);
		client.setPairing(undefined);
		await until(() => expect(beat.size).toBe(0));
	});

	it("closes a socket with no pong before the next ping, and starts the normal retry", async () => {
		await hub.stop();
		hub.silent = true;
		await hub.start([one]);
		const beat = new ManualClock();
		client = new HubClient({ schedule: clock.schedule, heartbeat: beat.schedule });
		client.on("catalog", (instances) => catalogs.push(instances.map((instance) => instance.id)));
		await connected();
		beat.fire();
		expect(client.status).toBe("connected");
		beat.fire();
		await until(() => expect(client.status).toBe("offline"));
		expect(clock.waits).toEqual([1000]);
		expect(beat.size).toBe(0);
	});

	it("ignores a bad frame and keeps the socket", async () => {
		const ignored: string[] = [];
		client = new HubClient({ schedule: clock.schedule, log: (line) => ignored.push(line) });
		client.on("catalog", (instances) => catalogs.push(instances.map((instance) => instance.id)));
		await connected();
		for (const frame of ["{", "null", '{"type":"other"}', '{"type":"catalog","instances":5}']) hub.send(frame);
		hub.send(two);
		await until(() => expect(catalogs).toEqual([["a"], ["b"]]));
		expect(ignored.length).toBe(4);
		expect(hub.connections).toBe(1);
	});
});
