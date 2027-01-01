import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { presetRows, toggleItems, type PresetSettings } from "../src/control-items";
import { PresetAction } from "../src/preset-action";
import { ActionBench, type FakeKey } from "./support/action-bench";
import { catalog, group, state } from "./support/catalog";

const DEJAVU = "@alaydriem/dejavu";
const LEVELS = "@alaydriem/levels";
const RECORD = `${DEJAVU}|record|0`;
const PLAY = `${DEJAVU}|play|0`;
const LOOP = `${DEJAVU}|loop|0`;
const SHOW = `${LEVELS}|show|0`;
const GREY = "#1B1B1E";
const DIM = "#7A6E96";
const BAR = 'y="138"';

const THREE: PresetSettings = { name: "Building", control1: RECORD, control2: PLAY, control3: LOOP, want3: "off" };

const toggle = (id: string) => ({ id, label: id, kind: "toggle" });
const dejavu = group(DEJAVU, ["record", "play", "loop"].map(toggle));
const levels = group(LEVELS, [toggle("show")]);

let bench: ActionBench;
let action: PresetAction;

beforeEach(async () => {
	bench = await ActionBench.start();
	action = new PresetAction(bench.options);
});

afterEach(() => bench.stop());

async function send(message: unknown): Promise<void> {
	bench.time += 1000;
	await bench.send(message);
}

const on = (instance: string, modId: string, ...controls: string[]) =>
	send(state(instance, ...controls.map((control) => ({ mod_id: modId, control, on: true }))));

const picture = (key: FakeKey) => key.images.at(-1)!;
const pressed = () => bench.presses().map(({ instance, control }) => `${instance}:${control}`);
const sent = (count: number) => vi.waitFor(() => expect(bench.presses()).toHaveLength(count), { timeout: 4000, interval: 5 });

function activate(game: string): void {
	bench.time += 1000;
	bench.store.setActiveGame(game);
}

describe("presetRows", () => {
	it("leaves out what is not a toggle control of a mod", () => {
		const settings = {
			control1: "",
			control2: "none",
			control3: "launcher|launch_default|0",
			control4: `${DEJAVU}|layer|1`,
			control5: 7 as unknown as string,
			control6: RECORD,
			want6: "sideways" as "on",
			control7: PLAY,
		} as PresetSettings;
		expect(presetRows(settings)).toEqual([{ modId: DEJAVU, control: "record", on: true }]);
	});

	it("the_last_row_of_a_control_counts", () => {
		expect(presetRows({ control1: RECORD, control2: PLAY, control3: RECORD, want3: "off" })).toEqual([
			{ modId: DEJAVU, control: "play", on: true },
			{ modId: DEJAVU, control: "record", on: false },
		]);
	});
});

describe("PresetAction", () => {
	it("a_press_changes_one_game_only", async () => {
		const settings: PresetSettings = { control1: RECORD, control2: SHOW };
		const key = bench.appear(action, "k", settings);
		await send(catalog({ id: "a", groups: [dejavu] }, { id: "b", groups: [levels] }));

		await bench.press(action, key, settings);
		expect(key.alerts).toBe(1);
		expect(pressed()).toEqual([]);

		activate("a");
		const run = bench.press(action, key, settings);
		await sent(1);
		await on("a", DEJAVU, "record");
		await run;
		expect(key.alerts).toBe(2);
		// The row of the other game is not pressed.
		await send(catalog());
		expect(pressed()).toEqual(["a:record"]);
	});

	it("the last row of a control is the one that a press sets", async () => {
		const settings: PresetSettings = { control1: RECORD, control2: RECORD, want2: "off" };
		const key = bench.appear(action, "k", settings);
		await send(catalog({ id: "a", groups: [dejavu] }));
		expect(picture(key)).toContain(BAR);
		await bench.press(action, key, settings);
		await send(catalog());
		expect(pressed()).toEqual([]);
		expect(key.alerts).toBe(0);
	});

	it("the game is fixed at the press, and so are the rows", async () => {
		const settings: PresetSettings = { control1: RECORD, control2: PLAY };
		const key = bench.appear(action, "k", settings);
		await send(catalog({ id: "a", groups: [dejavu] }, { id: "b", groups: [dejavu] }));
		activate("a");
		const run = bench.press(action, key, settings);
		await sent(1);
		activate("b");
		settings.control2 = LOOP;
		action.onDidReceiveSettings({ action: key, payload: { settings: { instance: "b", control1: LOOP } } } as never);
		// A second press does nothing, also when the key would now be refused.
		await bench.press(action, key, { name: "empty" });
		await on("a", DEJAVU, "record");
		await sent(2);
		await on("a", DEJAVU, "record", "play");
		await run;
		expect(pressed()).toEqual(["a:record", "a:play"]);
		expect(key.alerts).toBe(0);
	});

	it("refuses a press with no row, or with a game that has none of the rows", async () => {
		const key = bench.appear(action, "k", {});
		await send(catalog({ id: "a", groups: [levels] }, { id: "b", groups: [dejavu] }));
		await bench.press(action, key, { name: "x" });
		await bench.press(action, key, { instance: "a", control1: RECORD });
		await bench.press(action, key, { instance: "gone", control1: RECORD });
		// The active game comes first, also when another one has the row.
		activate("a");
		await bench.press(action, key, { control1: RECORD });
		expect(picture(bench.appear(action, "g", { control1: RECORD }))).toContain(GREY);
		expect(key.alerts).toBe(4);
		await send(catalog());
		expect(pressed()).toEqual([]);
	});

	it("gameFor takes the named game, then the active one, then the one that fits", async () => {
		const rows = presetRows({ control1: RECORD });
		expect(bench.store.gameFor("any", rows)).toEqual({ kind: "none" });
		await send(catalog({ id: "a", groups: [levels] }, { id: "b", groups: [dejavu] }));
		expect(bench.store.gameFor("any", rows)).toEqual({ kind: "one", id: "b" });
		expect(bench.store.gameFor("a", rows)).toEqual({ kind: "one", id: "a" });
		activate("a");
		expect(bench.store.gameFor("any", rows)).toEqual({ kind: "one", id: "a" });
		expect(bench.store.gameFor("b", rows)).toEqual({ kind: "one", id: "b" });
	});

	it("the_key_shows_how_many_rows_are_right", async () => {
		const key = bench.appear(action, "k", THREE);
		expect(picture(key)).toContain(GREY);
		await send(catalog({ id: "a", groups: [dejavu] }));
		await on("a", DEJAVU, "record");
		expect(picture(key)).toContain(">Building<");
		expect(picture(key)).toContain(">2/3<");
		expect(picture(key)).not.toContain(BAR);
		expect(picture(key)).not.toContain(DIM);

		await on("a", DEJAVU, "record", "play");
		expect(picture(key)).toContain(BAR);
		expect(picture(key)).toContain(">Building<");
		expect(picture(key)).not.toContain("/3<");

		// All rows are right, and one of them is not available.
		await send(
			state("a", { mod_id: DEJAVU, control: "record", on: true }, { mod_id: DEJAVU, control: "play", on: true, available: false }),
		);
		expect(picture(key)).toContain(DIM);
		expect(picture(key)).toContain(">3/3<");
		expect(picture(key)).not.toContain(BAR);

		await send(
			state("a", { mod_id: DEJAVU, control: "record", on: true }, { mod_id: DEJAVU, control: "play", on: false, available: false }),
		);
		expect(picture(key)).toContain(DIM);
		expect(picture(key)).toContain(">2/3<");

		await send(catalog({ id: "a", groups: [dejavu] }, { id: "b", groups: [dejavu] }));
		expect(picture(key)).toContain(">2 running<");
		expect(picture(key)).toContain(DIM);

		await send(catalog());
		expect(picture(key)).toContain(GREY);
		expect(picture(key)).not.toContain("running");

		expect(picture(bench.appear(action, "n", { control1: RECORD }))).toContain(">Preset<");
	});

	it("the_rows_list_only_toggles_of_mods", async () => {
		await send(
			catalog(
				{ id: "hub", groups: [group("launcher", [toggle("launch_default")])] },
				{ id: "a", groups: [group(DEJAVU, [toggle("record"), { id: "shot", label: "Shot", kind: "button" }])] },
			),
		);
		const settings: PresetSettings = { control1: SHOW, control2: RECORD, control3: `${DEJAVU}|gone|0` };
		const cached = (key: { modId: string; control: string }) => bench.store.cached({ instance: "any", step: 0, ...key });
		expect(toggleItems(bench.store.instances(), settings, cached)).toEqual([
			{ label: "None", value: "none" },
			{
				label: DEJAVU,
				children: [
					{ label: "record", value: RECORD },
					{ label: "gone (offline)", value: `${DEJAVU}|gone|0` },
				],
			},
			{ label: LEVELS, children: [{ label: "show (offline)", value: SHOW }] },
		]);

		const key = bench.appear(action, "k", settings);
		action.onPropertyInspectorDidAppear({ action: key } as never);
		for (const event of ["getInstances", "getToggles"]) action.onSendToPlugin({ action: key, payload: { event } } as never);
		expect(bench.pages.map((page) => page.event)).toEqual(["getInstances", "getToggles"]);
	});

	it("a row that fails after the key left the screen ends the run", async () => {
		const settings: PresetSettings = { control1: RECORD };
		const key = bench.appear(action, "k", settings);
		await send(catalog({ id: "a", groups: [dejavu] }));
		const run = bench.press(action, key, settings);
		await sent(1);
		action.onWillDisappear({ action: key } as never);
		bench.hub.send({ type: "refused", press: 1, reason: "no" });
		await run;
		expect(key.alerts).toBe(1);
	});

	it("a_key_that_left_the_screen_does_not_break_a_running_preset", async () => {
		const settings: PresetSettings = { control1: RECORD, control2: PLAY };
		const key = bench.appear(action, "k", settings);
		await send(catalog({ id: "a", groups: [dejavu] }));
		const run = bench.press(action, key, settings);
		await sent(1);
		action.onWillDisappear({ action: key } as never);
		const drawn = key.images.length;
		await on("a", DEJAVU, "record");
		await sent(2);
		await on("a", DEJAVU, "record", "play");
		await run;
		expect(key.images).toHaveLength(drawn);
		expect(key.alerts).toBe(0);
	});
});
