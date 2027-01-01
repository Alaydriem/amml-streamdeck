import { BaseKeyAction } from "./base-key-action";
import { instanceItems, parseSettings, statusItems, type ControlSettings } from "./control-items";
import { crowdedControl, watchesControl } from "./control-key";
import { drawValue } from "./key-image";

export const STATUS_UUID = "com.alaydriem.amml.streamdeck.status";

/** A key shows the value of one control of a mod. A press does nothing. */
export class StatusAction extends BaseKeyAction<ControlSettings> {
	override readonly manifestId = STATUS_UUID;

	protected override picture(settings: ControlSettings): string {
		const key = parseSettings(settings);
		if (!key) return drawValue(undefined);
		const { store } = this.options;
		const cached = store.cached(key);
		const match = store.match(key);
		if (match.kind !== "many") return drawValue(match.kind === "one" ? match.control : undefined, cached);
		return drawValue(crowdedControl(key, cached, match.count), cached);
	}

	protected override watches(settings: ControlSettings, ids: Set<string>): boolean {
		return watchesControl(parseSettings(settings), ids);
	}

	/** The key only shows, so a press is not an error either. */
	protected override async press(): Promise<void> {}

	protected override lists(settings: ControlSettings): Record<string, () => unknown[]> {
		const { store } = this.options;
		return {
			getInstances: () => instanceItems(store.instances(), settings),
			getControls: () => statusItems(store.instances(), settings, (key) => store.cached(key)),
		};
	}
}
