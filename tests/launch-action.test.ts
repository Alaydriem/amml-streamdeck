import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlAction } from "../src/control-action";
import type { ControlSettings } from "../src/control-items";
import { DEFAULT_ICONS } from "../src/default-icons";
import { LaunchAction } from "../src/launch-action";
import { LauncherStarter } from "../src/launcher-starter";
import { parseSymbol } from "../src/symbol";
import { ActionBench, type FakeKey } from "./support/action-bench";
import { catalog, group } from "./support/catalog";

const EXE = "C:\\AMML\\amml-launcher-app.exe";
const DEFAULT: ControlSettings = { control: "launcher|launch_default|0" };
const WORLD: ControlSettings = { control: "launcher|launch:My World|0" };
const LAUNCHER = {
	id: "hub-launcher",
	groups: [
		group("launcher", [
			{ id: "launch_default", label: "Default instance", kind: "button" },
			{ id: "launch:My World", label: "My World", kind: "button" },
		]),
	],
};

let bench: ActionBench;
let action: LaunchAction;

beforeEach(async () => {
	bench = await ActionBench.start();
	action = new LaunchAction(bench.options);
});

afterEach(() => bench.stop());

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });

/** The list that a settings page gets from an action. */
function asked(of: LaunchAction | ControlAction, key: FakeKey, list: string): any[] {
	bench.pages = [];
	of.onPropertyInspectorDidAppear({ action: key } as never);
	of.onSendToPlugin({ action: key, payload: { event: list } } as never);
	return bench.pages.find((page) => page.event === list).items;
}

describe("LaunchAction", () => {
	it("a_new_key_is_set_to_default", () => {
		const key = bench.appear(action, "k", {});
		expect(key.saved).toEqual([DEFAULT]);
		expect(key.images).toHaveLength(1);
		expect(bench.appear(action, "w", WORLD).saved).toEqual([]);
	});

	it("a_key_with_no_known_look_shows_default_and_starts_the_launcher", async () => {
		const key = bench.appear(action, "k", {});
		const symbol = parseSymbol(DEFAULT_ICONS.plugin)!.body;
		expect(key.images.at(-1)).toContain(">Default<");
		expect(key.images.at(-1)).toContain(symbol);
		await bench.press(action, key, DEFAULT);
		expect(bench.spawned).toEqual([[EXE, ["--launch-default"]]]);
		expect(key.alerts).toBe(0);

		expect(bench.appear(action, "w", WORLD).images.at(-1)).toContain(">My World<");
	});

	it("sends a press to the launcher when it is on the hub", async () => {
		await bench.send(catalog(LAUNCHER));
		const key = bench.appear(action, "k", WORLD);
		const done = bench.press(action, key, WORLD);
		await until(() => expect(bench.presses()).toHaveLength(1));
		expect(bench.presses()[0]).toMatchObject({ instance: null, control: "launch:My World" });
		bench.hub.send({ type: "accepted", press: bench.presses()[0]!.press });
		await done;
		expect(key.alerts).toBe(0);
		expect(bench.spawned).toEqual([]);
	});

	it("shows Running while the game of the instance runs and the launcher is closed", async () => {
		const key = bench.appear(action, "k", WORLD);
		bench.time += 1000;
		await bench.send(catalog({ id: "My World", groups: [group("@alaydriem/dejavu")] }));
		expect(key.images.at(-1)).toContain(">Running<");
		await bench.press(action, key, WORLD);
		expect(bench.spawned).toEqual([]);
		expect(key.alerts).toBe(0);
	});

	it("launch_and_control_share_the_start_guard", async () => {
		const options = { ...bench.options, starter: new LauncherStarter(bench.options) };
		const launch = new LaunchAction(options);
		const control = new ControlAction(options);
		await bench.press(launch, bench.appear(launch, "a", WORLD), WORLD);
		await bench.press(control, bench.appear(control, "b", WORLD), WORLD);
		expect(bench.spawned).toHaveLength(1);
	});

	it("fills the list of the settings page", async () => {
		await bench.send(catalog(LAUNCHER));
		expect(asked(action, bench.appear(action, "k", {}), "getInstances")).toEqual([
			{ label: "Default", value: "launcher|launch_default|0" },
			{ label: "My World", value: "launcher|launch:My World|0" },
		]);
	});

	it("amml_control_does_not_list_launch_controls", async () => {
		const control = new ControlAction(bench.options);
		await bench.send(catalog(LAUNCHER, { id: "a", groups: [group("@alaydriem/dejavu")] }));
		const values = (key: FakeKey) => asked(control, key, "getControls").flatMap((entry) => entry.children);
		const fresh = values(bench.appear(control, "new", {}));
		expect(fresh.filter(({ value }) => value.startsWith("launcher|"))).toEqual([]);
		expect(fresh).toHaveLength(1);
		const saved = values(bench.appear(control, "old", WORLD));
		expect(saved.filter(({ value }) => value.startsWith("launcher|"))).toEqual([
			{ label: "My World", value: "launcher|launch:My World|0" },
		]);
	});
});
