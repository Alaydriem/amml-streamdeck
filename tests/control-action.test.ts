import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlAction, MAX_KEYS, type ControlSettings } from "../src/control-action";
import { ControlStore } from "../src/control-store";
import { HubClient } from "../src/hub-client";
import { IconCache } from "../src/icon-cache";
import type { Spawn } from "../src/launcher-start";
import { catalog, group, RECORD, state } from "./support/catalog";
import { FakeHub } from "./support/fake-hub";
import { ManualClock } from "./support/manual-clock";

const DEJAVU = "@alaydriem/dejavu";
const EXE = "C:\\AMML\\amml-launcher-app.exe";
const RECORD_KEY: ControlSettings = { instance: "any", control: `${DEJAVU}|record|0` };
const WORLD = { id: "launch:My World", label: "My World", kind: "button" };
const DEFAULT = { id: "launch_default", label: "Default instance", kind: "button" };

const DATA_URL = "data:image/svg+xml;base64,";

class FakeKey {
	/** What was given to `setImage`. */
	readonly sent: string[] = [];
	/** The drawn SVG of each. */
	readonly images: string[] = [];
	/** How many of the next draws fail. */
	failures = 0;
	readonly saved: ControlSettings[] = [];
	alerts = 0;

	constructor(readonly id: string) {}

	isKey(): boolean {
		return true;
	}

	async setImage(image: string): Promise<void> {
		if (this.failures > 0) {
			this.failures -= 1;
			throw new Error("no device");
		}
		this.sent.push(image);
		this.images.push(Buffer.from(image.slice(DATA_URL.length), "base64").toString("utf8"));
	}

	async setSettings(settings: ControlSettings): Promise<void> {
		this.saved.push(settings);
	}

	async showAlert(): Promise<void> {
		this.alerts += 1;
	}
}

let dir: string;
let hub: FakeHub;
let client: HubClient;
let store: ControlStore;
let action: ControlAction;
let timer: ManualClock;
let time: number;
let spawned: unknown[][];
let spawnFails: boolean;
let launcherPath: string | undefined;
let pages: any[];
let changes: number;

const spawn: Spawn = (path, args) => {
	spawned.push([path, args]);
	const child = Object.assign(new EventEmitter(), { unref: () => {} });
	queueMicrotask(() => (spawnFails ? child.emit("error", new Error("ENOENT")) : child.emit("spawn")));
	return child;
};

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });
const event = (key: FakeKey, settings?: ControlSettings) => ({ action: key, payload: { settings } }) as never;

async function send(message: unknown): Promise<void> {
	const before = changes;
	hub.send(message);
	await until(() => expect(changes).toBeGreaterThan(before));
}

function appear(id: string, settings: ControlSettings = RECORD_KEY): FakeKey {
	const key = new FakeKey(id);
	action.onWillAppear(event(key, settings));
	return key;
}

const press = (key: FakeKey, settings: ControlSettings = RECORD_KEY) => action.onKeyDown(event(key, settings));
const presses = () => hub.received as { press: number; instance: string | null; control: string; step: number }[];
const record = (change: object) => state("a", { mod_id: DEJAVU, control: "record", on: false, available: true, ...change });

beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), "amml-sd-"));
	hub = new FakeHub();
	await hub.start();
	client = new HubClient({ schedule: new ManualClock().schedule });
	store = new ControlStore(client, new IconCache(join(dir, "icons.json")));
	timer = new ManualClock();
	time = 1000;
	spawned = [];
	spawnFails = false;
	launcherPath = EXE;
	pages = [];
	changes = 0;
	action = new ControlAction({
		client,
		store,
		launcherPath: () => launcherPath,
		sendToPage: async (payload) => void pages.push(payload),
		spawn,
		schedule: timer.schedule,
		now: () => time,
	});
	store.on("change", () => (changes += 1));
	client.setPairing(hub.pairing());
	await until(() => expect(client.status).toBe("connected"));
	await until(() => expect(hub.connections).toBe(1));
});

afterEach(async () => {
	client.setPairing(undefined);
	await hub.stop();
	rmSync(dir, { recursive: true, force: true });
});

describe("ControlAction", () => {
	it("a_key_is_drawn_again_only_when_its_picture_changed", async () => {
		const shot = { id: "shot", label: "Screenshot", kind: "button" };
		await send(catalog({ id: "a", groups: [group(DEJAVU, [RECORD, shot])] }));
		const key = appear("k1");
		const other = appear("k2", { instance: "any", control: `${DEJAVU}|shot|0` });
		expect(key.images.length).toBe(1);

		time += 1000;
		await send(record({ on: true, text: "00:01" }));
		expect(key.images.length).toBe(2);
		expect(other.images.length).toBe(1);
		action.onDidReceiveSettings(event(key, RECORD_KEY));
		expect(key.images.length).toBe(2);

		// Inside 100 ms of the last draw, only one later draw waits, and it shows the newest picture.
		time += 30;
		await send(record({ on: true, text: "00:02" }));
		await send(record({ on: true, text: "00:03" }));
		expect(key.images.length).toBe(2);
		expect(timer.waits).toEqual([70]);
		time += 70;
		timer.fire();
		expect(key.images.length).toBe(3);
		expect(key.images[2]).toContain("00:03");
		expect(timer.size).toBe(0);

		// A key that left the screen is not drawn.
		time += 10;
		await send(record({ on: true, text: "00:04" }));
		action.onWillDisappear(event(key));
		expect(timer.size).toBe(0);
		time += 1000;
		await send(record({ on: false }));
		expect(key.images.length).toBe(3);
	});

	it("presses the control and does not draw before the reply", async () => {
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = appear("k1");
		const done = press(key);
		await until(() => expect(presses().length).toBe(1));
		expect(presses()[0]).toMatchObject({ instance: null, control: "record", step: 0 });
		hub.send({ type: "accepted", press: presses()[0]!.press });
		await done;
		expect(key.alerts).toBe(0);
		expect(key.images.length).toBe(1);
	});

	it("a_refused_press_shows_the_alert", async () => {
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = appear("k1");
		const done = press(key);
		await until(() => expect(presses().length).toBe(1));
		hub.send({ type: "refused", press: presses()[0]!.press, reason: "failed" });
		await done;
		expect(key.alerts).toBe(1);
	});

	it("shows the alert and sends nothing when the press cannot work", async () => {
		const key = appear("k1");
		await press(key);
		await press(key, {});
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }, { id: "b", groups: [group(DEJAVU)] }));
		await press(key);
		await press(key, { instance: "c", control: RECORD_KEY.control });
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		await send(record({ available: false }));
		await press(key);
		expect(key.alerts).toBe(5);
		expect(presses()).toEqual([]);
		expect(spawned).toEqual([]);
	});

	it("a_launcher_key_without_a_launcher_on_the_hub_starts_the_program", async () => {
		const world = { instance: "any", control: "launcher|launch:My World|0" };
		const main = { instance: "any", control: "launcher|launch_default|0" };
		const key = appear("k1", world);
		await press(key, world);
		await client.setPairing(undefined);
		await press(key, main);
		expect(spawned).toEqual([
			[EXE, ["--launch", "My World"]],
			[EXE, ["--launch-default"]],
		]);
		expect(key.alerts).toBe(0);
	});

	it("starts the program once for one launcher key within 10 s", async () => {
		const settings = { instance: "any", control: "launcher|launch_default|0" };
		const key = appear("k1", settings);
		await press(key, settings);
		time += 9999;
		await press(key, settings);
		expect(spawned.length).toBe(1);
		time += 1;
		await press(key, settings);
		expect(spawned.length).toBe(2);
		expect(key.alerts).toBe(0);

		// A start that failed does not hold the next press back.
		time += 10000;
		spawnFails = true;
		await press(key, settings);
		await press(key, settings);
		expect(spawned.length).toBe(4);
		expect(key.alerts).toBe(2);
	});

	it("keeps a bounded number of recent starts", async () => {
		const key = appear("k1");
		for (let i = 0; i <= MAX_KEYS; i++) await press(key, { control: `launcher|launch:w${i}|0` });
		expect(spawned.length).toBe(MAX_KEYS);
		expect(key.alerts).toBe(1);
	});

	it("shows how many instances run on a key that follows any of them", async () => {
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = appear("k1");
		time += 1000;
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }, { id: "b", groups: [group(DEJAVU)] }, { id: "c", groups: [group(DEJAVU)] }));
		const image = key.images.at(-1)!;
		expect(image).toContain(">3 running<");
		expect(image).toContain(">Record<");
		expect(image).toContain("#7A6E96");
		expect(image).not.toContain("#1B1B1E");
	});

	it("does not wait longer to draw when the clock of the computer is set back", async () => {
		action = new ControlAction({ client, store, launcherPath: () => EXE, sendToPage: async () => {}, schedule: timer.schedule });
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = appear("k9");
		const wall = vi.spyOn(Date, "now").mockReturnValue(Date.now() - 3_600_000);
		await send(record({ on: true }));
		wall.mockRestore();
		expect(timer.waits.every((wait) => wait <= 100)).toBe(true);
		expect(key.images.length + timer.size).toBe(2);
	});

	it("tries a failed draw again, once by itself and then at the next change", async () => {
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = new FakeKey("k1");
		key.failures = 2;
		action.onWillAppear(event(key, RECORD_KEY));
		await until(() => expect(timer.waits).toEqual([500]));
		time += 500;
		timer.fire();
		await until(() => expect(key.failures).toBe(0));
		await new Promise((resolve) => setTimeout(resolve, 20));
		expect(timer.size).toBe(0);
		expect(key.images.length).toBe(0);

		time += 500;
		action.onDidReceiveSettings(event(key, RECORD_KEY));
		expect(key.images.length).toBe(1);
	});

	it("shows one status line on the settings page", async () => {
		const key = appear("k1");
		action.onPropertyInspectorDidAppear(event(key));
		const ask = () => action.onSendToPlugin({ action: key, payload: { event: "getStatus" } } as never);
		const lines = () => pages.filter((page) => page.event === "getStatus").map((page) => page.text);
		ask();
		launcherPath = undefined;
		client.setPairing(undefined);
		action.pairingChanged();
		launcherPath = EXE;
		client.setPairing({ ...hub.pairing(), secret: "old" });
		action.pairingChanged();
		await until(() => expect(client.status).toBe("rejected"));
		client.setPairing(hub.pairing());
		await until(() => expect(client.status).toBe("connected"));
		const none = "No connection. Check that the launcher runs and that Stream Deck access is on.";
		expect(lines()).toEqual([
			"Connected",
			"Not paired. Paste the pairing text.",
			"Connecting...",
			"Refused. Copy the pairing text again.",
			none,
			"Connecting...",
			"Connected",
		]);

		// The status stays "offline" when a connect fails, and the line still changes.
		pages = [];
		hub.refuseWith = 503;
		client.setPairing({ ...hub.pairing(), secret: "new" });
		await until(() => expect(lines().slice(-2)).toEqual(["Connecting...", none]));
		client.setPairing({ ...hub.pairing(), secret: "newer" });
		await until(() => expect(lines().slice(-4)).toEqual(["Connecting...", none, "Connecting...", none]));
	});

	it("says that the hub is too old, also while it tries again", async () => {
		const retry = new ManualClock();
		client.setPairing(undefined);
		client = new HubClient({ schedule: retry.schedule });
		action = new ControlAction({ client, store, launcherPath: () => EXE, sendToPage: async (payload) => void pages.push(payload) });
		const key = appear("k1");
		action.onPropertyInspectorDidAppear(event(key));
		action.onSendToPlugin({ action: key, payload: { event: "getStatus" } } as never);
		pages = [];
		hub.refuseWith = 404;
		client.setPairing(hub.pairing());
		await until(() => expect(retry.size).toBe(1));
		retry.fire();
		await until(() => expect(retry.waits.length).toBe(2));
		expect(pages.map((page) => page.text)).toEqual([
			"Connecting...",
			"The AMML hub is too old. Update the launcher and Mod Manager, then restart the game.",
		]);
	});

	it("shows the alert and starts nothing for a launcher path with another program name", async () => {
		const settings = { instance: "any", control: "launcher|launch_default|0" };
		const key = appear("k1", settings);
		launcherPath = "C:\\AMML\\other.exe";
		await press(key, settings);
		expect(spawned).toEqual([]);
		expect(key.alerts).toBe(1);
	});

	describe("launch keys with the launcher closed", () => {
		const world = { instance: "any", control: "launcher|launch:My World|0" };
		// A launch key does not follow the instance setting.
		const main = { instance: "My World", control: "launcher|launch_default|0" };
		const launcher = (target?: string) => ({
			id: "hub-launcher",
			groups: [group("launcher", [WORLD, { ...DEFAULT, target }])],
		});
		const game = { id: "My World", groups: [group(DEJAVU)] };
		const stopped = (control: string) => state("hub-launcher", { mod_id: "launcher", control, on: false, text: "Stopped" });

		function expectRunning(key: FakeKey): void {
			expect(key.images.at(-1)).toContain(">Running<");
			expect(key.images.at(-1)).toContain('y="138"');
		}

		function expectGrey(key: FakeKey): void {
			expect(key.images.at(-1)).toContain("#1B1B1E");
			expect(key.images.at(-1)).not.toContain(">Running<");
		}

		const keys = (): [FakeKey, FakeKey] => [appear("world", world), appear("main", main)];

		async function change(message: unknown): Promise<void> {
			time += 1000;
			await send(message);
		}

		it("shows Running while the game of the instance is on the hub", async () => {
			await change(catalog(launcher("launch:My World")));
			const [named, byDefault] = keys();
			await change(catalog(game));
			expectRunning(named);
			expectRunning(byDefault);

			await press(named, world);
			await press(byDefault, main);
			expect(named.alerts + byDefault.alerts).toBe(0);
			expect(spawned).toEqual([]);
			expect(presses()).toEqual([]);

			await change(catalog({ id: "another", groups: [group(DEJAVU)] }));
			expectGrey(named);
			expectGrey(byDefault);
			await press(byDefault, main);
			expect(spawned).toEqual([[EXE, ["--launch-default"]]]);
		});

		it("counts only the state of the launcher while it is on the hub", async () => {
			await change(catalog(launcher("launch:My World"), game));
			await change(stopped("launch:My World"));
			const [named] = keys();
			expect(named.images.at(-1)).toContain(">Stopped<");
			expect(named.images.at(-1)).not.toContain(">Running<");
		});

		it("keeps Default grey when the launcher never named its instance", async () => {
			await change(catalog(launcher()));
			const [named, byDefault] = keys();
			await change(catalog(game));
			expectRunning(named);
			expectGrey(byDefault);
		});

		it("is grey again when the hub goes away", async () => {
			await change(catalog(launcher("launch:My World")));
			const [named] = keys();
			await change(catalog(game));
			time += 1000;
			await hub.stop();
			await until(() => expectGrey(named));
		});
	});

	it("sends a launcher key to the launcher when it is on the hub", async () => {
		await send(catalog({ id: "hub-launcher", groups: [group("launcher", [WORLD, DEFAULT])] }));
		const settings = { instance: "a", control: "launcher|launch:My World|0" };
		const done = press(appear("k1", settings), settings);
		await until(() => expect(presses().length).toBe(1));
		expect(presses()[0]).toMatchObject({ instance: null, control: "launch:My World" });
		hub.send({ type: "accepted", press: presses()[0]!.press });
		await done;
		expect(spawned).toEqual([]);
	});

	it("keeps the label of the chosen control in the settings", async () => {
		const layer = { id: "layer", label: "Layer", kind: "stepper" };
		await send(catalog({ id: "a", groups: [group(DEJAVU, [layer])] }));
		const key = appear("k1", {});
		const chosen = { instance: "any", control: `${DEJAVU}|layer|1` };
		action.onDidReceiveSettings(event(key, chosen));
		expect(key.saved).toEqual([{ ...chosen, label: "Layer +" }]);
		action.onDidReceiveSettings(event(key, key.saved[0]));
		expect(key.saved.length).toBe(1);
	});

	it("fills the lists of the settings page and fills them again when they change", async () => {
		const key = appear("k1");
		action.onPropertyInspectorDidAppear(event(key));
		action.onSendToPlugin({ action: key, payload: { event: "getControls" } } as never);
		action.onSendToPlugin({ action: key, payload: { event: "getInstances" } } as never);
		expect(pages.map((page) => page.event)).toEqual(["getControls", "getInstances"]);

		pages = [];
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		expect(pages.find((page) => page.event === "getInstances").items.map((item: any) => item.value)).toEqual(["any", "a"]);

		// A new state leaves the lists as they are, so an open list is not drawn again.
		pages = [];
		await send(record({ on: true, text: "00:01" }));
		expect(pages).toEqual([]);

		action.onPropertyInspectorDidDisappear(event(key));
		await send(catalog({ id: "b", groups: [group(DEJAVU)] }));
		expect(pages).toEqual([]);
	});

	it("gives the app each picture as a base64 data URL of the SVG", async () => {
		const label = "Aufnahme läuft • 録画";
		await send(catalog({ id: "a", groups: [group(DEJAVU, [{ ...RECORD, label }])] }));
		const key = appear("k1");
		time += 1000;
		await send(record({ on: true }));

		expect(key.sent.length).toBe(2);
		for (const sent of key.sent) expect(sent.startsWith(DATA_URL)).toBe(true);
		for (const image of key.images) {
			expect(image).toMatch(/^<svg [^]*<\/svg>$/);
			expect(image).toContain(">Aufnahme");
			expect(image).toContain("録画");
		}
		// The same picture is not sent again.
		action.onDidReceiveSettings(event(key, RECORD_KEY));
		expect(key.sent.length).toBe(2);
	});

	it("draws the name unless the key has Show name off, at once on a change", async () => {
		await send(catalog({ id: "a", groups: [group(DEJAVU)] }));
		const key = appear("k1");
		const odd = appear("k2", { ...RECORD_KEY, showName: "false" as never });
		expect(key.images.at(-1)).toContain(">Record<");
		expect(odd.images.at(-1)).toContain(">Record<");

		time += 1000;
		action.onDidReceiveSettings(event(key, { ...RECORD_KEY, showName: false }));
		expect(key.images.length).toBe(2);
		expect(key.images.at(-1)).not.toContain(">Record<");
		// The label is saved for the settings page, and the choice stays with it.
		expect(key.saved).toEqual([{ ...RECORD_KEY, showName: false, label: "Record" }]);

		time += 1000;
		action.onDidReceiveSettings(event(key, { ...RECORD_KEY, showName: true }));
		expect(key.images.at(-1)).toContain(">Record<");
	});

	it("keeps a bounded number of keys", async () => {
		const keys = Array.from({ length: MAX_KEYS + 1 }, (_, i) => appear(`k${i}`));
		expect(keys[MAX_KEYS - 1]!.images.length).toBe(1);
		expect(keys[MAX_KEYS]!.images.length).toBe(0);
		action.onWillDisappear(event(keys[0]!));
		expect(appear("late").images.length).toBe(1);
	});
});
