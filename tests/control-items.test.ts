import { describe, expect, it } from "vitest";
import { controlItems, instanceItems, parseSettings } from "../src/control-items";
import type { InstanceControls } from "../src/messages";

const DEJAVU = "@alaydriem/dejavu";
const STRATUM = "@alaydriem/stratum";

const dejavu = { modId: DEJAVU, name: "DejaVu", controls: [{ id: "record", label: "Record", kind: "toggle" as const }] };
const stratum = { modId: STRATUM, name: "Stratum", controls: [{ id: "layer", label: "Layer", kind: "stepper" as const }] };
const launcher = { modId: "launcher", name: "Launcher", controls: [{ id: "launch_default", label: "Default instance", kind: "button" as const }] };
const CATALOG: InstanceControls[] = [
	{ id: "hub-launcher", groups: [launcher] },
	{ id: "a", groups: [dejavu, stratum] },
	{ id: "b", groups: [dejavu] },
];
const nothingCached = () => undefined;

describe("control items", () => {
	it("items_are_grouped_by_mod_and_a_stepper_gives_two_items", () => {
		expect(controlItems(CATALOG, {}, nothingCached)).toEqual([
			{ label: "Launcher", children: [{ label: "Default instance", value: "launcher|launch_default|0" }] },
			{ label: "DejaVu", children: [{ label: "Record", value: `${DEJAVU}|record|0` }] },
			{
				label: "Stratum",
				children: [
					{ label: "Layer -", value: `${STRATUM}|layer|-1` },
					{ label: "Layer +", value: `${STRATUM}|layer|1` },
				],
			},
		]);
	});

	it("keeps a saved control that is offline, under its mod", () => {
		const cached = () => ({ modId: DEJAVU, modName: "DejaVu", control: "shot", step: 0 as const, label: "Screenshot", kind: "button" as const });
		expect(controlItems(CATALOG, { control: `${DEJAVU}|shot|0` }, cached)[1]!.children).toEqual([
			{ label: "Record", value: `${DEJAVU}|record|0` },
			{ label: "Screenshot (offline)", value: `${DEJAVU}|shot|0` },
		]);
		expect(controlItems([], { control: `${STRATUM}|layer|1`, label: "Layer +" }, nothingCached)).toEqual([
			{ label: STRATUM, children: [{ label: "Layer + (offline)", value: `${STRATUM}|layer|1` }] },
		]);
	});

	it("offers any instance first, the game instances and the saved one", () => {
		expect(instanceItems([...CATALOG, { id: "any", groups: [dejavu] }], { instance: "gone" })).toEqual([
			{ label: "Any running instance", value: "any" },
			{ label: "a", value: "a" },
			{ label: "b", value: "b" },
			{ label: "gone (offline)", value: "gone" },
		]);
	});

	it("splits the saved control at the first and the last bar", () => {
		expect(parseSettings({ instance: "a", control: "launcher|launch:A | B|0" })).toEqual({
			instance: "any",
			modId: "launcher",
			control: "launch:A | B",
			step: 0,
		});
		expect(parseSettings({ instance: "a", control: `${STRATUM}|layer|-1` })).toEqual({ instance: "a", modId: STRATUM, control: "layer", step: -1 });
		for (const control of [undefined, "", "record", `${DEJAVU}|record`, `${DEJAVU}|record|2`, "|record|0", `${DEJAVU}||0`]) {
			expect(parseSettings({ control })).toBeUndefined();
		}
	});
});
