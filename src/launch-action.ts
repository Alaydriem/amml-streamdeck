import { BaseKeyAction, type ActionOptions } from "./base-key-action";
import { DEFAULT_LAUNCH, LAUNCHER_MOD, launchItems, parseSettings, type ControlSettings } from "./control-items";
import { DEFAULT_ICONS } from "./default-icons";
import type { CachedIcon } from "./icon-cache";
import { drawKey } from "./key-image";
import { LauncherStarter } from "./launcher-starter";
import { ANY_INSTANCE, controlId, LAUNCH_DEFAULT, LAUNCH_PREFIX, type ControlKey } from "./messages";
import { pressControl } from "./press-control";

export const LAUNCH_UUID = "com.alaydriem.amml.streamdeck.launch";

const DEFAULT_KEY: ControlKey = { instance: ANY_INSTANCE, modId: LAUNCHER_MOD, control: LAUNCH_DEFAULT, step: 0 };

/** A key without a launch control is the Default key. */
function launchKey(settings: ControlSettings): ControlKey {
	const key = parseSettings(settings);
	return key?.modId === LAUNCHER_MOD ? key : DEFAULT_KEY;
}

/** What a key shows before the launcher ever named its control. */
function unknownLook({ modId, control, step }: ControlKey): CachedIcon {
	const label = control === LAUNCH_DEFAULT ? "Default" : control.slice(LAUNCH_PREFIX.length);
	return { modId, modName: "Launcher", control, step, label, kind: "button", icon: DEFAULT_ICONS.plugin };
}

/** A key starts one instance of the launcher. */
export class LaunchAction extends BaseKeyAction<ControlSettings> {
	override readonly manifestId = LAUNCH_UUID;

	private readonly starter: LauncherStarter;

	constructor(options: ActionOptions) {
		super(options);
		this.starter = options.starter ?? new LauncherStarter(options);
	}

	protected override picture(settings: ControlSettings): string {
		const key = launchKey(settings);
		const { store } = this.options;
		const cached = store.cached(key);
		const running = store.running(key);
		if (running) return drawKey(running, cached);
		return drawKey(store.resolve(key), cached ?? unknownLook(key));
	}

	protected override watches(settings: ControlSettings, ids: Set<string>): boolean {
		const key = launchKey(settings);
		return ids.has(controlId(key.modId, key.control));
	}

	protected override async press(settings: ControlSettings): Promise<void> {
		await pressControl({ ...this.options, starter: this.starter }, launchKey(settings));
	}

	protected override lists(settings: ControlSettings): Record<string, () => unknown[]> {
		const { store } = this.options;
		return {
			getInstances: () => launchItems(store.instances(), settings, (key) => store.cached(key)),
		};
	}

	/** A new key works at once, without a visit to its settings page. */
	protected override initial(settings: ControlSettings): ControlSettings | undefined {
		return settings.control ? undefined : { ...settings, control: DEFAULT_LAUNCH };
	}
}
