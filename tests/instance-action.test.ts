import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DEFAULT_ICONS } from "../src/default-icons";
import { InstanceAction, type InstanceSettings } from "../src/instance-action";
import { parseSymbol } from "../src/symbol";
import { ActionBench, type FakeKey } from "./support/action-bench";
import { catalog, group } from "./support/catalog";

const NEXT: InstanceSettings = { target: "next" };
const named = (id: string): InstanceSettings => ({ target: `named:${id}` });
const BAR = 'y="138"';
const GREY = "#1B1B1E";

let bench: ActionBench;
let action: InstanceAction;

beforeEach(async () => {
	bench = await ActionBench.start();
	action = new InstanceAction(bench.options);
});

afterEach(() => bench.stop());

/** Puts these games on the hub, late enough for the keys to draw at once. */
async function running(...ids: string[]): Promise<void> {
	bench.time += 1000;
	await bench.send(catalog(...ids.map((id) => ({ id, groups: [group("@alaydriem/dejavu")] }))));
}

async function press(key: FakeKey, settings: InstanceSettings): Promise<void> {
	bench.time += 1000;
	await bench.press(action, key, settings);
}

const picture = (key: FakeKey) => key.images.at(-1)!;

describe("InstanceAction", () => {
	it("next_goes_through_the_games_by_name", async () => {
		await running("b", "a", "c");
		const key = bench.appear(action, "k", NEXT);
		const chosen: (string | undefined)[] = [];
		for (let at = 0; at < 4; at += 1) {
			await press(key, NEXT);
			chosen.push(bench.store.activeGame());
			expect(picture(key)).toContain(`>${chosen.at(-1)}<`);
		}
		expect(chosen).toEqual(["a", "b", "c", "a"]);
		expect(key.alerts).toBe(0);
	});

	it("next_does_nothing_with_one_game", async () => {
		const key = bench.appear(action, "k", NEXT);
		await press(key, NEXT);
		await running("a");
		await press(key, NEXT);
		expect(bench.store.activeGame()).toBeUndefined();
		expect(key.alerts).toBe(0);
	});

	it("a_named_key_makes_its_game_active", async () => {
		await running("a", "b");
		const key = bench.appear(action, "k", named("b"));
		await press(key, named("b"));
		expect(bench.store.activeGame()).toBe("b");
		expect(key.alerts).toBe(0);

		const other = bench.appear(action, "o", named("c"));
		await press(other, named("c"));
		expect(other.alerts).toBe(1);
		expect(bench.store.activeGame()).toBe("b");
		// The refused game must not be kept as the choice for when it starts.
		await running("a", "b", "c");
		expect(bench.store.activeGame()).toBe("b");
	});

	it("the_key_shows_which_game_is_active", async () => {
		const symbol = parseSymbol(DEFAULT_ICONS.active)!.body.replaceAll("currentColor", "");
		const next = bench.appear(action, "n", NEXT);
		const a = bench.appear(action, "a", named("a"));
		expect(picture(next)).toContain(GREY);
		expect(picture(next)).toContain(">Active<");
		expect(picture(next)).toContain(symbol.slice(0, symbol.indexOf("<circle")));
		expect(picture(a)).toContain(GREY);
		expect(picture(a)).toContain(">a<");

		await running("a");
		for (const key of [next, a]) {
			expect(picture(key)).toContain(">Active<");
			expect(picture(key)).toContain(">a<");
			expect(picture(key)).toContain(BAR);
		}

		await running("a", "b");
		expect(picture(next)).toContain(">2 running<");
		expect(picture(next)).not.toContain(BAR);
		expect(picture(a)).toContain(">a<");
		expect(picture(a)).not.toContain(BAR);
		expect(picture(a)).not.toContain(GREY);

		bench.time += 1000;
		bench.store.setActiveGame("b");
		expect(picture(next)).toContain(">b<");
		expect(picture(next)).toContain(BAR);
		expect(picture(a)).not.toContain(BAR);

		bench.time += 1000;
		bench.store.setActiveGame("a");
		expect(picture(next)).toContain(">a<");
		expect(picture(a)).toContain(BAR);
	});

	it("the_list_has_next_then_the_games_then_the_saved_one", async () => {
		await running("b", "a");
		const key = bench.appear(action, "k", named("c"));
		action.onPropertyInspectorDidAppear({ action: key } as never);
		action.onSendToPlugin({ action: key, payload: { event: "getInstances" } } as never);
		expect(bench.pages.find((page) => page.event === "getInstances").items).toEqual([
			{ label: "Next running instance", value: "next" },
			{ label: "a", value: "named:a" },
			{ label: "b", value: "named:b" },
			{ label: "c (offline)", value: "named:c" },
		]);
	});

	it("takes a missing or unknown target as next", async () => {
		await running("a", "b");
		const fresh = bench.appear(action, "f", {});
		expect(fresh.saved).toEqual([NEXT]);
		await press(fresh, {});
		expect(bench.store.activeGame()).toBe("a");
		for (const target of ["named:", "b", 7]) await press(fresh, { target } as InstanceSettings);
		expect(bench.store.activeGame()).toBe("b");
		expect(fresh.alerts).toBe(0);
	});
});
