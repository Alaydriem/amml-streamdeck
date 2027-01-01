import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PresetRunner } from "../src/preset-runner";
import { ActionBench } from "./support/action-bench";
import { catalog, group, state } from "./support/catalog";
import { ManualClock } from "./support/manual-clock";

const MOD = "@alaydriem/dejavu";
const toggle = (id: string) => ({ id, label: id, kind: "toggle" });
const rows = (...controls: string[]) => controls.map((control) => ({ modId: MOD, control, on: true }));

let bench: ActionBench;
let runner: PresetRunner;
let clock: ManualClock;
let listeners: number;
/** The controls of game "a" that are on. */
let lit: Set<string>;

const game = () => catalog({ id: "a", groups: [group(MOD, ["c1", "c2", "c3"].map(toggle))] });

beforeEach(async () => {
	bench = await ActionBench.start();
	clock = new ManualClock();
	runner = new PresetRunner(bench.client, bench.store, { schedule: clock.schedule });
	lit = new Set();
	await bench.send(game());
	listeners = bench.store.listenerCount("change");
});

afterEach(() => bench.stop());

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });
const pressed = () => bench.presses().map(({ control }) => control);
const sent = (count: number) => until(() => expect(bench.presses()).toHaveLength(count));

async function turnOn(control: string): Promise<void> {
	lit.add(control);
	await bench.send(state("a", ...[...lit].map((id) => ({ mod_id: MOD, control: id, on: true }))));
}

/** The outcome of a run, as soon as it is made, so that no rejection is unhandled. */
const outcome = (run: Promise<void>) =>
	run.then(
		() => "ok",
		(error: Error) => error.message,
	);

const nothingStays = () => {
	expect(bench.store.listenerCount("change")).toBe(listeners);
	expect(clock.size).toBe(0);
};

describe("PresetRunner", () => {
	it("presses_only_what_is_wrong_from_top_to_bottom", async () => {
		await turnOn("c2");
		const run = outcome(runner.run("k", "a", rows("c1", "c2", "c3")));
		await sent(1);
		bench.hub.send({ type: "accepted", press: 1 });
		// A change of another control: the first row is not right yet.
		await bench.send(catalog({ id: "a", groups: [group(MOD, ["c1", "c2", "c3", "c4"].map(toggle))] }));
		expect(pressed()).toEqual(["c1"]);
		await turnOn("c1");
		await sent(2);
		expect(bench.presses()[1]).toMatchObject({ instance: "a", control: "c3", step: 0 });
		await turnOn("c3");
		expect(await run).toBe("ok");
		expect(pressed()).toEqual(["c1", "c3"]);
		nothingStays();
	});

	it("a_failed_row_does_not_stop_the_others", async () => {
		const run = outcome(runner.run("k", "a", rows("c1", "c2", "c3")));
		await sent(1);
		bench.hub.send({ type: "refused", press: 1, reason: "no" });
		await sent(2);
		expect(clock.waits.at(-1)).toBe(2000);
		clock.fire();
		await sent(3);
		await turnOn("c3");
		expect(await run).toBe("2 of 3 rows failed");
		nothingStays();
	});

	it("a row that is not there, not a toggle or not available is not pressed", async () => {
		await bench.send(
			catalog({ id: "a", groups: [group(MOD, [toggle("c1"), { id: "go", label: "Go", kind: "button" }, toggle("c3")])] }),
		);
		await bench.send(state("a", { mod_id: MOD, control: "c1", on: false, available: false }));
		expect(await outcome(runner.run("k", "a", rows("c1", "go", "gone")))).toBe("3 of 3 rows failed");
		expect(await outcome(runner.run("k", "other", rows("c3")))).toBe("1 of 1 rows failed");
		// A frame of these runs would be here before the change of the next message is read.
		await bench.send(game());
		expect(pressed()).toEqual([]);
		nothingStays();
	});

	it("a row that is right and not available does not fail and is not pressed", async () => {
		await bench.send(state("a", { mod_id: MOD, control: "c1", on: true, available: false }));
		expect(await outcome(runner.run("k", "a", rows("c1")))).toBe("ok");
		// A frame of this run would be here before the change of the next message is read.
		await bench.send(catalog());
		expect(pressed()).toEqual([]);
		nothingStays();
	});

	it("a late answer of the hub changes nothing", async () => {
		const run = outcome(runner.run("k", "a", rows("c1", "c2")));
		await sent(1);
		clock.fire();
		await sent(2);
		bench.hub.send({ type: "refused", press: 1, reason: "late" });
		await turnOn("c2");
		expect(await run).toBe("1 of 2 rows failed");
		nothingStays();
	});

	it("a_second_press_on_the_same_key_sends_nothing_more", async () => {
		const run = outcome(runner.run("k", "a", rows("c1")));
		await sent(1);
		await runner.run("k", "a", rows("c1", "c2"));
		await turnOn("c1");
		expect(await run).toBe("ok");
		expect(pressed()).toEqual(["c1"]);
		// The key is free again.
		const again = outcome(runner.run("k", "a", rows("c2")));
		await sent(2);
		await turnOn("c2");
		expect(await again).toBe("ok");
	});

	it("another_preset_waits_for_its_turn", async () => {
		const first = outcome(runner.run("k0", "a", rows("c1")));
		const second = outcome(runner.run("k1", "a", rows("c2")));
		// They have nothing to press, once it is their turn.
		const rest = [2, 3, 4, 5, 6, 7, 8].map((n) => outcome(runner.run(`k${n}`, "a", rows("c1"))));
		await sent(1);
		await expect(runner.run("k9", "a", rows("c1"))).rejects.toThrow("busy");
		await runner.run("k8", "a", rows("c1"));
		expect(pressed()).toEqual(["c1"]);
		await turnOn("c1");
		expect(await first).toBe("ok");
		await sent(2);
		await turnOn("c2");
		expect(await second).toBe("ok");
		expect(await Promise.all(rest)).toEqual(Array(7).fill("ok"));
		expect(pressed()).toEqual(["c1", "c2"]);
		nothingStays();
	});

	it("the_next_preset_runs_after_the_hub_went_away", async () => {
		const run = outcome(runner.run("k", "a", rows("c1", "c2", "c3")));
		const waiting = outcome(runner.run("w", "a", rows("c2")));
		await sent(1);
		// No timer is fired: no row waits its 2 seconds.
		await bench.hub.stop();
		expect(await run).toBe("3 of 3 rows failed");
		expect(await waiting).toBe("1 of 1 rows failed");
		nothingStays();

		await bench.hub.start();
		bench.client.setPairing(bench.hub.pairing());
		await until(() => expect(bench.client.status).toBe("connected"));
		await until(() => expect(bench.hub.connections).toBe(2));
		await bench.send(game());
		const next = outcome(runner.run("k", "a", rows("c1")));
		await sent(2);
		await turnOn("c1");
		expect(await next).toBe("ok");
		nothingStays();
	});
});
