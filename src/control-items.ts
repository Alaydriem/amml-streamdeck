/** The settings of one key, and the two lists of the settings page. */

import type { CachedIcon } from "./icon-cache";
import { ANY_INSTANCE, controlId, type ControlKey, type InstanceControls, type Step } from "./messages";

export type ControlSettings = {
	/** `any` or an instance id. */
	instance?: string;
	/** `<mod>|<control>|<step>` */
	control?: string;
	label?: string;
	/** Off shows the symbol and the value only. Anything but `false` is on. */
	showName?: boolean;
};

export interface Item {
	label: string;
	value: string;
}

export interface ItemGroup {
	label: string;
	children: Item[];
}

export const LAUNCHER_MOD = "launcher";

/** How the settings spell "any running instance". An instance with this id cannot be named. */
const ANY_SETTING = "any";

function instanceSetting(settings: ControlSettings): string {
	const { instance } = settings;
	return typeof instance === "string" && instance !== "" ? instance : ANY_SETTING;
}

/** Splits at the first and the last bar, because a control id can hold bars. */
export function parseSettings(settings: ControlSettings): ControlKey | undefined {
	const { control: text } = settings;
	if (typeof text !== "string") return undefined;
	const first = text.indexOf("|");
	const last = text.lastIndexOf("|");
	if (first <= 0 || last <= first + 1) return undefined;
	const modId = text.slice(0, first);
	const step = ["-1", "0", "1"].indexOf(text.slice(last + 1)) - 1;
	if (step < -1) return undefined;
	const chosen = instanceSetting(settings);
	// Only one launcher is on the hub, so its keys never name an instance.
	const instance = chosen === ANY_SETTING || modId === LAUNCHER_MOD ? ANY_INSTANCE : chosen;
	return { instance, modId, control: text.slice(first + 1, last), step: step as Step };
}

export function itemLabel(label: string, step: Step): string {
	if (step === 0) return label;
	return `${label} ${step === 1 ? "+" : "-"}`;
}

/** The instances with game controls, and the saved one when it is not among them. */
export function instanceItems(instances: readonly InstanceControls[], settings: ControlSettings): Item[] {
	const ids = instances
		.filter(({ id, groups }) => id !== ANY_SETTING && groups.some((group) => group.modId !== LAUNCHER_MOD))
		.map(({ id }) => id);
	const items = [{ label: "Any running instance", value: ANY_SETTING }, ...ids.map((id) => ({ label: id, value: id }))];
	const saved = instanceSetting(settings);
	if (saved !== ANY_SETTING && !ids.includes(saved)) items.push({ label: `${saved} (offline)`, value: saved });
	return items;
}

/**
 * Every control of every instance once, grouped by mod. The saved control
 * stays in the list when no instance has it.
 */
export function controlItems(
	instances: readonly InstanceControls[],
	settings: ControlSettings,
	cached: (key: ControlKey) => CachedIcon | undefined,
): ItemGroup[] {
	const groups = new Map<string, ItemGroup>();
	const seen = new Set<string>();
	const group = (modId: string, name: string) => {
		let entry = groups.get(modId);
		if (!entry) groups.set(modId, (entry = { label: name, children: [] }));
		return entry;
	};
	for (const instance of instances) {
		for (const { modId, name, controls } of instance.groups) {
			for (const { id, label, kind } of controls) {
				if (seen.has(controlId(modId, id))) continue;
				seen.add(controlId(modId, id));
				const steps: Step[] = kind === "stepper" ? [-1, 1] : [0];
				group(modId, name).children.push(
					...steps.map((step) => ({ label: itemLabel(label, step), value: `${controlId(modId, id)}|${step}` })),
				);
			}
		}
	}
	const saved = parseSettings(settings);
	if (saved && !seen.has(controlId(saved.modId, saved.control))) {
		const look = cached(saved);
		const label = look ? itemLabel(look.label, saved.step) : settings.label || saved.control;
		group(saved.modId, look?.modName ?? saved.modId).children.push({ label: `${label} (offline)`, value: settings.control! });
	}
	return [...groups.values()];
}
