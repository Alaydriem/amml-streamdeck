import { BaseKeyAction, type ActionOptions } from "./base-key-action";
import { instanceItems, instanceSetting, presetRows, toggleItems, type PresetSettings } from "./control-items";
import { DEFAULT_ICONS } from "./default-icons";
import type { CachedIcon } from "./icon-cache";
import { drawKey } from "./key-image";
import { controlId } from "./messages";
import { PresetRunner } from "./preset-runner";

export type { PresetSettings };

export const PRESET_UUID = "com.alaydriem.amml.streamdeck.preset";

/** Drawn as a control, so that it looks like the other keys. */
function look(settings: PresetSettings): CachedIcon {
	const name = typeof settings.name === "string" ? settings.name.trim() : "";
	return {
		modId: "plugin",
		modName: "AMML",
		control: "preset",
		step: 0,
		label: name || "Preset",
		kind: "toggle",
		icon: DEFAULT_ICONS.preset,
	};
}

/** A key sets some on/off controls of one game. */
export class PresetAction extends BaseKeyAction<PresetSettings> {
	override readonly manifestId = PRESET_UUID;

	private readonly runner: PresetRunner;

	constructor(options: ActionOptions) {
		super(options);
		this.runner = new PresetRunner(options.client, options.store, { schedule: options.schedule });
	}

	protected override picture(settings: PresetSettings): string {
		const { store } = this.options;
		const rows = presetRows(settings);
		const game = store.gameFor(instanceSetting(settings), rows);
		if (game.kind === "many") {
			const text = `${game.count} running`;
			return drawKey({ ...look(settings), instance: "", on: false, available: false, text });
		}
		const found = game.kind === "one" ? rows.map((row) => ({ row, control: store.toggle(game.id, row) })) : [];
		if (game.kind !== "one" || !found.some(({ control }) => control)) return drawKey(undefined, look(settings));
		const right = found.filter(({ row, control }) => control?.on === row.on).length;
		// A row that is not there or not available keeps the key dim, also when all that is there is right.
		const available = found.every(({ control }) => control?.available);
		const on = available && right === rows.length;
		return drawKey({
			...look(settings),
			instance: game.id,
			on,
			text: on ? undefined : `${right}/${rows.length}`,
			available,
		});
	}

	protected override watches(settings: PresetSettings, ids: Set<string>): boolean {
		return presetRows(settings).some(({ modId, control }) => ids.has(controlId(modId, control)));
	}

	protected override async press(settings: PresetSettings, keyId: string): Promise<void> {
		// Before the checks: a second press does nothing, also if it would now be refused.
		if (this.runner.holds(keyId)) return;
		const { store } = this.options;
		const rows = presetRows(settings);
		if (rows.length === 0) throw new Error("no control is chosen");
		const game = store.gameFor(instanceSetting(settings), rows);
		if (game.kind !== "one") throw new Error(game.kind === "many" ? "ambiguous" : "not_found");
		if (!rows.some((row) => store.toggle(game.id, row))) throw new Error("not_found");
		await this.runner.run(keyId, game.id, rows);
	}

	protected override lists(settings: PresetSettings): Record<string, () => unknown[]> {
		const { store } = this.options;
		return {
			getInstances: () => instanceItems(store.instances(), settings),
			getToggles: () => toggleItems(store.instances(), settings, (key) => store.cached(key)),
		};
	}
}
