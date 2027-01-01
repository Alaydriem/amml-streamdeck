import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { statusItems, type ControlSettings } from "../src/control-items";
import type { InstanceControls } from "../src/messages";
import { StatusAction } from "../src/status-action";
import { ActionBench, type FakeKey } from "./support/action-bench";
import { catalog, group, RECORD, state } from "./support/catalog";

const DEJAVU = "@alaydriem/dejavu";
const SETTINGS: ControlSettings = { control: `${DEJAVU}|record|0` };
const GREY = "#1B1B1E";

let bench: ActionBench;
let action: StatusAction;

beforeEach(async () => {
	bench = await ActionBench.start();
	action = new StatusAction(bench.options);
});

afterEach(() => bench.stop());

async function send(message: unknown): Promise<void> {
	bench.time += 1000;
	await bench.send(message);
}

const running = (...ids: string[]) => send(catalog(...ids.map((id) => ({ id, groups: [group(DEJAVU, [RECORD])] }))));

const picture = (key: FakeKey) => key.images.at(-1)!;

describe("StatusAction", () => {
	it("the key follows the live value", async () => {
		const key = bench.appear(action, "k", SETTINGS);
		await running("a");
		expect(picture(key)).toContain(">Off<");
		await send(state("a", { mod_id: DEJAVU, control: "record", on: true, text: "12:41" }));
		expect(picture(key)).toContain(">12:41<");
		expect(picture(key)).toContain(">Record<");
		await send(catalog());
		expect(picture(key)).toContain(GREY);
		expect(picture(key)).toContain(">-<");
		expect(picture(key)).toContain(">Record<");
	});

	it("a_press_does_nothing", async () => {
		const key = bench.appear(action, "k", SETTINGS);
		await bench.press(action, key, SETTINGS);
		await running("a");
		await bench.press(action, key, SETTINGS);
		const unset = bench.appear(action, "u", {});
		await bench.press(action, unset, {});
		// A frame of the press would be here before the next one of the hub is read.
		await running("a", "b");
		expect(bench.presses()).toEqual([]);
		expect(key.alerts + unset.alerts).toBe(0);
		expect(bench.spawned).toEqual([]);
	});

	it("two_games_show_2_running_dim", async () => {
		const key = bench.appear(action, "k", SETTINGS);
		await running("a", "b");
		expect(picture(key)).toContain(">2 running<");
		expect(picture(key)).toContain(">Record<");
		expect(picture(key)).toContain("#7A6E96");
		expect(picture(key)).not.toContain(GREY);
		expect(picture(key)).not.toContain('y="138"');

		bench.time += 1000;
		bench.store.setActiveGame("b");
		expect(picture(key)).toContain(">Off<");
	});

	it("status_items_leave_out_buttons_and_the_launcher", () => {
		const control = (id: string, label: string, kind: "button" | "toggle" | "choice" | "stepper") => ({ id, label, kind });
		const instances: InstanceControls[] = [
			{ id: "hub-launcher", groups: [{ modId: "launcher", name: "Launcher", controls: [control("launch_default", "Default", "toggle")] }] },
			{
				id: "a",
				groups: [
					{
						modId: DEJAVU,
						name: "DejaVu",
						controls: [
							control("shot", "Screenshot", "button"),
							control("record", "Record", "toggle"),
							control("mode", "Mode", "choice"),
							control("layer", "Layer", "stepper"),
						],
					},
				],
			},
		];
		expect(statusItems(instances, {}, () => undefined)).toEqual([
			{
				label: "DejaVu",
				children: [
					{ label: "Record", value: `${DEJAVU}|record|0` },
					{ label: "Mode", value: `${DEJAVU}|mode|0` },
					{ label: "Layer", value: `${DEJAVU}|layer|0` },
				],
			},
		]);
	});

	it("fills the lists of the settings page", async () => {
		await running("a");
		const key = bench.appear(action, "k", SETTINGS);
		action.onPropertyInspectorDidAppear({ action: key } as never);
		for (const event of ["getInstances", "getControls"]) action.onSendToPlugin({ action: key, payload: { event } } as never);
		expect(bench.pages.map((page) => page.event)).toEqual(["getInstances", "getControls"]);
		expect(bench.pages[1].items).toEqual([{ label: DEJAVU, children: [{ label: "Record", value: SETTINGS.control }] }]);
	});
});
