import { BaseKeyAction, MAX_KEYS, type ActionOptions } from "./base-key-action";
import { controlItems, instanceItems, itemLabel, LAUNCHER_MOD, parseSettings, type ControlSettings } from "./control-items";
import { crowdedControl, watchesControl } from "./control-key";
import { drawKey } from "./key-image";
import { LauncherStarter } from "./launcher-starter";
import type { ControlKey } from "./messages";
import { pressControl } from "./press-control";

export { MAX_KEYS };
export type { ControlSettings };
export type ControlActionOptions = ActionOptions;

export const ACTION_UUID = "com.alaydriem.amml.streamdeck.control";

/** A key shows one control of a mod or of the launcher, and presses it. */
export class ControlAction extends BaseKeyAction<ControlSettings> {
	override readonly manifestId = ACTION_UUID;

	private readonly starter: LauncherStarter;

	constructor(options: ControlActionOptions) {
		super(options);
		this.starter = options.starter ?? new LauncherStarter(options);
	}

	protected override picture(settings: ControlSettings): string {
		const key = parseSettings(settings);
		if (!key) return drawKey(undefined);
		const { store } = this.options;
		const cached = store.cached(key);
		const showName = settings.showName !== false;
		const running = store.running(key);
		if (running) return drawKey(running, cached, showName);
		const match = store.match(key);
		if (match.kind !== "many") return drawKey(match.kind === "one" ? match.control : undefined, cached, showName);
		return drawKey(crowdedControl(key, cached, match.count), cached, showName);
	}

	protected override watches(settings: ControlSettings, ids: Set<string>): boolean {
		return watchesControl(parseSettings(settings), ids);
	}

	protected override async press(settings: ControlSettings): Promise<void> {
		const key = parseSettings(settings);
		if (!key) throw new Error("no control is chosen");
		await pressControl({ ...this.options, starter: this.starter }, key);
	}

	protected override lists(settings: ControlSettings): Record<string, () => unknown[]> {
		const { store } = this.options;
		return {
			getInstances: () => instanceItems(store.instances(), settings),
			// The launch controls have their own action. A key that has one keeps it.
			getControls: () =>
				controlItems(store.instances(), settings, (key) => store.cached(key), (modId) => modId !== LAUNCHER_MOD),
		};
	}

	/** The page only writes the choice. The label is kept for when no look is known. */
	protected override kept(settings: ControlSettings): ControlSettings | undefined {
		const chosen = parseSettings(settings);
		const look = chosen && this.look(chosen);
		if (!chosen || !look) return undefined;
		const label = itemLabel(look.label, chosen.step);
		return label === settings.label ? undefined : { ...settings, label };
	}

	private look(key: ControlKey) {
		return this.options.store.resolve(key) ?? this.options.store.cached(key);
	}
}
