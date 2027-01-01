import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ControlStore, MAX_CONTROLS_PER_GROUP, MAX_GROUPS_PER_INSTANCE, MAX_INSTANCES } from "../src/control-store";
import { HubClient } from "../src/hub-client";
import { IconCache, MAX_CACHED_CONTROLS, MAX_PNG_CHARS, MAX_SVG_CHARS } from "../src/icon-cache";
import { ANY_INSTANCE, type ControlKey } from "../src/messages";
import { catalog, group, RECORD, state } from "./support/catalog";
import { FakeHub } from "./support/fake-hub";
import { ManualClock } from "./support/manual-clock";

const DEJAVU = "@alaydriem/dejavu";
const ID = `${DEJAVU}|record`;
const KEY: ControlKey = { instance: ANY_INSTANCE, modId: DEJAVU, control: "record", step: 0 };
const instance = (id: string, ...groups: unknown[]) => ({ id, groups: groups.length ? groups : [group(DEJAVU)] });

let dir: string;
let hub: FakeHub;
let clock: ManualClock;
let client: HubClient;
let store: ControlStore;
let changes: string[][];

beforeEach(async () => {
	dir = mkdtempSync(join(tmpdir(), "amml-sd-"));
	hub = new FakeHub();
	await hub.start();
	clock = new ManualClock();
	client = new HubClient({ schedule: clock.schedule });
	store = new ControlStore(client, new IconCache(join(dir, "icons.json")));
	changes = [];
	store.on("change", (keys) => changes.push([...keys].sort()));
	client.setPairing(hub.pairing());
	await until(() => expect(hub.connections).toBe(1));
});

afterEach(async () => {
	client.setPairing(undefined);
	await hub.stop();
	rmSync(dir, { recursive: true, force: true });
});

const until = (check: () => void) => vi.waitFor(check, { timeout: 4000, interval: 5 });

async function send(message: unknown): Promise<void> {
	const before = changes.length;
	hub.send(message);
	await until(() => expect(changes.length).toBeGreaterThan(before));
}

describe("ControlStore", () => {
	it("any_instance_resolves_to_the_only_one_with_the_mod", async () => {
		await send(catalog(instance("a", group("launcher")), instance("b")));
		expect(store.resolve(KEY)).toEqual({
			instance: "b",
			modId: DEJAVU,
			modName: DEJAVU,
			control: "record",
			step: 0,
			label: "Record",
			kind: "toggle",
			icon: RECORD.icon,
			iconOn: RECORD.icon_on,
			accent: "#FF8266",
			modIcon: "cG5n",
			on: false,
			available: true,
		});
		expect(changes).toEqual([[ID, "launcher|record"]]);
	});

	it("any_instance_with_two_matches_is_refused", async () => {
		await send(catalog(instance("a"), instance("b")));
		expect(store.match(KEY)).toEqual({ kind: "many", count: 2 });
		expect(store.resolve(KEY)).toBeUndefined();
		expect(store.match({ ...KEY, control: "gone" })).toEqual({ kind: "none" });
		expect(store.match({ ...KEY, instance: "c" })).toEqual({ kind: "none" });
		expect(store.resolve({ ...KEY, instance: "b" })?.instance).toBe("b");
	});

	it("follows the state and names only the controls that changed", async () => {
		const shot = { id: "shot", label: "Screenshot", kind: "button" };
		await send(catalog(instance("a", group(DEJAVU, [RECORD, shot]))));
		await send(state("a", { mod_id: DEJAVU, control: "record", on: true, text: "12:41", available: true }));
		expect(store.resolve(KEY)).toMatchObject({ on: true, text: "12:41", available: true });
		expect(changes[1]).toEqual([ID]);

		await send(state("a", { mod_id: DEJAVU, control: "record", on: true, text: null, available: false }));
		expect(store.resolve(KEY)).toMatchObject({ on: true, available: false });
		expect(store.resolve(KEY)?.text).toBeUndefined();

		hub.send(state("a", { mod_id: DEJAVU, control: "record", on: true, available: false }));
		hub.send(state("other", { mod_id: DEJAVU, control: "record", on: true }));
		await send(state("a"));
		expect(changes.length).toBe(4);
		expect(store.resolve(KEY)).toMatchObject({ on: false, available: true });
	});

	it("replaces the catalog in full", async () => {
		await send(catalog(instance("a"), instance("b")));
		await send(catalog(instance("b")));
		expect(changes[1]).toEqual([ID, "launcher|launch:a"]);
		expect(store.instances().map((entry) => entry.id)).toEqual(["b"]);
		expect(store.resolve(KEY)?.instance).toBe("b");
	});

	it("has no live control when the hub is away, but keeps the last look on disk", async () => {
		await send(catalog(instance("a")));
		const before = changes.length;
		await hub.stop();
		await until(() => expect(changes.length).toBeGreaterThan(before));
		expect(changes.at(-1)).toEqual([ID, "launcher|launch:a"]);
		expect(store.resolve(KEY)).toBeUndefined();
		expect(store.instances()).toEqual([]);

		const reread = new IconCache(join(dir, "icons.json"));
		expect(reread.get({ ...KEY, step: 1 })).toEqual({
			modId: DEJAVU,
			modName: DEJAVU,
			control: "record",
			step: 1,
			label: "Record",
			kind: "toggle",
			icon: RECORD.icon,
			iconOn: RECORD.icon_on,
			accent: "#FF8266",
			modIcon: "cG5n",
		});
		expect(store.cached(KEY)?.label).toBe("Record");
	});

	it("keeps the target of a control on disk", async () => {
		const main = { id: "launch_default", label: "Default", kind: "toggle", target: "launch:Play" };
		await send(catalog(instance("launcher", group("launcher", [main]))));
		const key: ControlKey = { instance: ANY_INSTANCE, modId: "launcher", control: "launch_default", step: 0 };
		expect(new IconCache(join(dir, "icons.json")).get(key)?.target).toBe("launch:Play");
	});

	it("leaves out an icon that is too large, live and on disk", async () => {
		const icon = (length: number) => "x".repeat(length);
		const large = { ...RECORD, icon: icon(MAX_SVG_CHARS + 1), icon_on: icon(MAX_SVG_CHARS) };
		await send(catalog(instance("a", { ...group(DEJAVU, [large]), icon_png: icon(MAX_PNG_CHARS + 1) })));
		for (const look of [store.resolve(KEY), new IconCache(join(dir, "icons.json")).get(KEY)]) {
			expect(look?.icon).toBeUndefined();
			expect(look?.modIcon).toBeUndefined();
			expect(look?.iconOn).toHaveLength(MAX_SVG_CHARS);
		}
		expect(store.instances()[0]!.groups[0]!.controls[0]!.icon).toBeUndefined();
	});

	it("keeps the PNG of the largest file that Mod Manager accepts", async () => {
		const png = Buffer.alloc(256 * 1024, 1).toString("base64");
		await send(catalog(instance("a", { ...group(DEJAVU), icon_png: png })));
		expect(store.resolve(KEY)?.modIcon).toBe(png);
		expect(new IconCache(join(dir, "icons.json")).get(KEY)?.modIcon).toBe(png);
	});

	it("cuts a mod name that is too long, live and on disk", async () => {
		await send(catalog(instance("a", { ...group(DEJAVU), name: "n".repeat(129) })));
		const cut = "n".repeat(128);
		expect(store.instances()[0]!.groups[0]!.name).toBe(cut);
		expect(store.resolve(KEY)?.modName).toBe(cut);
		expect(new IconCache(join(dir, "icons.json")).get(KEY)?.modName).toBe(cut);
	});

	it("keeps a bounded number of instances, groups and controls", async () => {
		const many = Array.from({ length: MAX_CONTROLS_PER_GROUP + 1 }, (_, i) => ({ id: `c${i}`, label: "c", kind: "button" }));
		await send(catalog(...Array.from({ length: MAX_INSTANCES + 1 }, (_, i) => instance(`i${i}`, group(DEJAVU, many)))));
		expect(store.instances().length).toBe(MAX_INSTANCES);
		expect(store.instances()[0].groups[0].controls.length).toBe(MAX_CONTROLS_PER_GROUP);

		const groups = Array.from({ length: MAX_GROUPS_PER_INSTANCE + 1 }, (_, i) => group(`@alaydriem/m${i}`));
		await send(catalog(instance("a", ...groups)));
		expect(store.instances()[0].groups.length).toBe(MAX_GROUPS_PER_INSTANCE);
	});
});

describe("ControlStore with an active game", () => {
	const SHOT = { id: "shot", label: "Screenshot", kind: "button" };
	const SHOT_ID = `${DEJAVU}|shot`;
	const launcher = instance("launcher", group("launcher"));

	it("lists the games by name, without the launcher", async () => {
		await send(catalog(instance("b"), launcher, instance("a")));
		expect(store.games()).toEqual(["a", "b"]);
		store.setActiveGame("launcher");
		expect(store.activeGame()).toBeUndefined();
	});

	it("does not count an instance whose mods have no control", async () => {
		await send(catalog(instance("a", group(DEJAVU, [])), instance("b")));
		expect(store.games()).toEqual(["b"]);
		store.setActiveGame("a");
		expect(store.activeGame()).toBeUndefined();
		expect(store.target(KEY)).toEqual(KEY);
	});

	it("any_follows_the_active_game", async () => {
		await send(catalog(instance("a"), instance("b")));
		expect(store.activeGame()).toBeUndefined();
		expect(store.target(KEY)).toEqual(KEY);
		store.setActiveGame("b");
		expect(store.activeGame()).toBe("b");
		expect(store.target(KEY)).toEqual({ ...KEY, instance: "b" });
		expect(store.match(KEY)).toMatchObject({ kind: "one", control: { instance: "b" } });
		expect(store.resolve(KEY)?.instance).toBe("b");
	});

	it("any_is_none_when_the_active_game_has_no_such_control", async () => {
		await send(catalog(instance("a", group(DEJAVU, [SHOT])), instance("b")));
		store.setActiveGame("a");
		expect(store.match(KEY).kind).toBe("none");
	});

	it("a_named_key_and_a_launcher_key_ignore_the_active_game", async () => {
		await send(catalog(instance("a"), instance("b"), launcher));
		store.setActiveGame("b");
		const named: ControlKey = { ...KEY, instance: "a" };
		expect(store.target(named)).toEqual(named);
		expect(store.resolve(named)?.instance).toBe("a");
		const launch: ControlKey = { instance: ANY_INSTANCE, modId: "launcher", control: "record", step: 0 };
		expect(store.target(launch)).toEqual(launch);
		expect(store.resolve(launch)?.instance).toBe("launcher");
	});

	it("the_choice_counts_again_when_the_game_comes_back", async () => {
		await send(catalog(instance("a"), instance("b"), instance("c")));
		store.setActiveGame("a");
		await send(catalog(instance("b"), instance("c")));
		expect(store.activeGame()).toBeUndefined();
		expect(store.match(KEY)).toEqual({ kind: "many", count: 2 });
		await send(catalog(instance("a"), instance("b"), instance("c")));
		expect(store.activeGame()).toBe("a");
		expect(store.resolve(KEY)?.instance).toBe("a");
	});

	it("a_change_of_the_running_active_game_reports_every_control", async () => {
		await send(catalog(instance("a", group(DEJAVU, [SHOT])), instance("b")));
		store.setActiveGame("a");
		expect(changes.at(-1)).toEqual(expect.arrayContaining([ID, SHOT_ID]));

		const before = changes.length;
		store.setActiveGame("a");
		expect(changes.length).toBe(before);

		// Nothing about `record` itself changes: only which game an "any" key follows.
		await send(catalog(instance("b")));
		expect(changes.at(-1)).toContain(ID);
	});
});

describe("IconCache", () => {
	const entry = (control: string) => ({ modId: DEJAVU, modName: "DejaVu", control, label: control, kind: "button" as const });

	it("drops the control that was seen longest ago", () => {
		const path = join(dir, "bounded.json");
		const cache = new IconCache(path);
		cache.put(Array.from({ length: MAX_CACHED_CONTROLS }, (_, i) => entry(`c${i}`)));
		cache.put([entry("c0"), entry("new")]);
		const reread = new IconCache(path);
		expect(reread.get({ ...KEY, control: "c1" })).toBeUndefined();
		expect(reread.get({ ...KEY, control: "c0" })).toBeDefined();
		expect(reread.get({ ...KEY, control: "new" })).toBeDefined();
		expect(JSON.parse(readFileSync(path, "utf8")).controls.length).toBe(MAX_CACHED_CONTROLS);
	});

	it("starts empty from a file it cannot read", () => {
		const path = join(dir, "broken.json");
		writeFileSync(path, "{");
		const cache = new IconCache(path);
		expect(cache.get(KEY)).toBeUndefined();
		cache.put([entry("record")]);
		expect(new IconCache(path).get(KEY)?.label).toBe("record");
	});
});
