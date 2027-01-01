import { BaseKeyAction } from "./base-key-action";
import { namedTarget, NEXT_TARGET, targetItems, type InstanceSettings } from "./control-items";
import { DEFAULT_ICONS } from "./default-icons";
import type { CachedIcon } from "./icon-cache";
import { drawKey } from "./key-image";

export type { InstanceSettings };

export const INSTANCE_UUID = "com.alaydriem.amml.streamdeck.instance";

/** Drawn as a control, so that it looks like the other keys. */
const LOOK: CachedIcon = {
	modId: "plugin",
	modName: "AMML",
	control: "instance",
	step: 0,
	label: "Active",
	kind: "toggle",
	icon: DEFAULT_ICONS.active,
};

/** A key shows and changes the game that the "any" keys use. */
export class InstanceAction extends BaseKeyAction<InstanceSettings> {
	override readonly manifestId = INSTANCE_UUID;

	protected override picture(settings: InstanceSettings): string {
		const { store } = this.options;
		const games = store.games();
		const active = store.activeGame() ?? (games.length === 1 ? games[0] : undefined);
		const named = namedTarget(settings);
		if (named !== undefined && !games.includes(named)) return drawKey(undefined, { ...LOOK, label: named });
		const shown = named ?? active;
		if (shown === undefined && games.length === 0) return drawKey(undefined, LOOK);
		return drawKey({
			...LOOK,
			instance: shown ?? "",
			on: shown !== undefined && shown === active,
			text: shown ?? `${games.length} running`,
			available: true,
		});
	}

	/** Any change can start or stop a game. */
	protected override watches(): boolean {
		return true;
	}

	protected override async press(settings: InstanceSettings): Promise<void> {
		const { store } = this.options;
		const games = store.games();
		const named = namedTarget(settings);
		if (named !== undefined) {
			// Checked first: the store keeps a choice also for a game that does not run.
			if (!games.includes(named)) throw new Error(`${named} does not run`);
			store.setActiveGame(named);
		} else if (games.length > 1) {
			const active = store.activeGame();
			// No choice gives -1, and so the first game.
			const at = active === undefined ? -1 : games.indexOf(active);
			store.setActiveGame(games[(at + 1) % games.length]!);
		}
	}

	protected override lists(settings: InstanceSettings): Record<string, () => unknown[]> {
		return { getInstances: () => targetItems(this.options.store.games(), settings) };
	}

	/** So that the list of the settings page shows the choice of a new key. */
	protected override initial(settings: InstanceSettings): InstanceSettings | undefined {
		return settings.target ? undefined : { ...settings, target: NEXT_TARGET };
	}
}
