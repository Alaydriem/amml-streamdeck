import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlAction, type ControlSettings } from "../src/control-action";
import { ActionBench } from "./support/action-bench";
import { catalog, group, RECORD, state } from "./support/catalog";

const DEJAVU = "@alaydriem/dejavu";
const SETTINGS: ControlSettings = { instance: "any", control: `${DEJAVU}|record|0` };
const SHOT = { id: "shot", label: "Screenshot", kind: "button" };

let bench: ActionBench;
let action: ControlAction;

beforeEach(async () => {
	bench = await ActionBench.start();
	action = new ControlAction(bench.options);
});

afterEach(() => bench.stop());

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });
const game = (id: string, ...controls: unknown[]) => ({ id, groups: [group(DEJAVU, controls.length ? controls : [RECORD])] });
const recording = (instance: string, text: string) => state(instance, { mod_id: DEJAVU, control: "record", on: true, text });

/** Presses the key, and answers as the hub does. */
async function accepted(key: ReturnType<ActionBench["appear"]>): Promise<void> {
	const count = bench.presses().length;
	const done = bench.press(action, key, SETTINGS);
	await until(() => expect(bench.presses()).toHaveLength(count + 1));
	bench.hub.send({ type: "accepted", press: bench.presses().at(-1)!.press });
	await done;
}

describe("An any key and the active game", () => {
	it("a_press_names_the_active_game", async () => {
		await bench.send(catalog(game("a"), game("b")));
		const key = bench.appear(action, "k", SETTINGS);
		bench.time += 1000;
		bench.store.setActiveGame("b");
		await accepted(key);
		expect(bench.presses()[0]!.instance).toBe("b");
		expect(key.alerts).toBe(0);
	});

	it("names no instance while no game is chosen", async () => {
		await bench.send(catalog(game("a")));
		await accepted(bench.appear(action, "k", SETTINGS));
		expect(bench.presses()[0]!.instance).toBeNull();
	});

	it("shows the active game only", async () => {
		await bench.send(catalog(game("a"), game("b")));
		await bench.send(recording("a", "1:11"));
		await bench.send(recording("b", "2:22"));
		const key = bench.appear(action, "k", SETTINGS);
		expect(key.images.at(-1)).toContain(">2 running<");
		bench.time += 1000;
		bench.store.setActiveGame("b");
		expect(key.images.at(-1)).toContain(">2:22<");
		bench.time += 1000;
		bench.store.setActiveGame("a");
		expect(key.images.at(-1)).toContain(">1:11<");
	});

	it("refuses a press when the active game has no such control, though another game has it", async () => {
		await bench.send(catalog(game("a", SHOT), game("b")));
		const key = bench.appear(action, "k", SETTINGS);
		bench.time += 1000;
		bench.store.setActiveGame("a");
		await bench.press(action, key, SETTINGS);
		expect(key.alerts).toBe(1);
		expect(bench.presses()).toEqual([]);
	});
});
