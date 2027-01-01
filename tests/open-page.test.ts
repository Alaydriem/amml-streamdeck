import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { sendToOpenPage } from "../src/base-key-action";
import { ControlAction } from "../src/control-action";
import { LaunchAction } from "../src/launch-action";
import { ActionBench, type FakeKey } from "./support/action-bench";
import { catalog, group } from "./support/catalog";

let bench: ActionBench;

beforeEach(async () => {
	bench = await ActionBench.start();
});

afterEach(() => bench.stop());

describe("sendToOpenPage", () => {
	it("a_stale_page_of_one_action_sends_nothing_to_the_page_of_another", async () => {
		// As the SDK does it: the open page is set before an action hears of it.
		const received: unknown[] = [];
		const ui = {
			action: undefined as FakeKey | undefined,
			sendToPropertyInspector: async (payload: unknown) => void received.push(payload),
		};
		const options = { ...bench.options, sendToPage: sendToOpenPage(ui) };
		const control = new ControlAction(options);
		const launch = new LaunchAction(options);

		const open = (action: ControlAction | LaunchAction, key: FakeKey) => {
			ui.action = key;
			action.onPropertyInspectorDidAppear({ action: key } as never);
			action.onSendToPlugin({ action: key, payload: { event: "getInstances" } } as never);
		};

		const first = bench.appear(control, "c", {});
		open(control, first);
		expect(received).toHaveLength(1);
		// The key leaves, and the SDK then drops the event that says its page is gone.
		control.onWillDisappear({ action: first } as never);
		open(launch, bench.appear(launch, "l", {}));

		received.length = 0;
		const launcher = group("launcher", [{ id: "launch:My World", label: "My World", kind: "button" }]);
		await bench.send(catalog({ id: "hub-launcher", groups: [launcher] }, { id: "a", groups: [group("@alaydriem/dejavu")] }));
		expect(received).toEqual([
			{
				event: "getInstances",
				items: [
					{ label: "Default", value: "launcher|launch_default|0" },
					{ label: "My World", value: "launcher|launch:My World|0" },
				],
			},
		]);
	});
});
