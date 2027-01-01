/** The settings of the keys, and the lists of the settings pages. */

import type { CachedIcon } from "./icon-cache";
import {
	ANY_INSTANCE,
	controlId,
	LAUNCH_DEFAULT,
	LAUNCH_PREFIX,
	type ControlKey,
	type ControlSpec,
	type InstanceControls,
	type Step,
} from "./messages";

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

export const DEFAULT_LAUNCH = `${controlId(LAUNCHER_MOD, LAUNCH_DEFAULT)}|0`;

/** How the settings spell "any running instance". An instance with this id cannot be named. */
const ANY_SETTING = "any";

export function instanceSetting(settings: ControlSettings): string {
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

export type InstanceSettings = {
	/** `next` or `named:<id>`. */
	target?: string;
};

export const NEXT_TARGET = "next";

const NAMED_TARGET = "named:";

/** The game that a key names. Every other setting means the next game. */
export function namedTarget({ target }: InstanceSettings): string | undefined {
	if (typeof target !== "string" || !target.startsWith(NAMED_TARGET)) return undefined;
	return target.slice(NAMED_TARGET.length) || undefined;
}

/** Next, the running games, and the saved one when it is not among them. */
export function targetItems(games: readonly string[], settings: InstanceSettings): Item[] {
	const item = (id: string) => ({ label: id, value: `${NAMED_TARGET}${id}` });
	const items = [{ label: "Next running instance", value: NEXT_TARGET }, ...games.map(item)];
	const saved = namedTarget(settings);
	if (saved !== undefined && !games.includes(saved)) items.push({ ...item(saved), label: `${saved} (offline)` });
	return items;
}

/** Default, the instances of the launcher, and the saved one when it is not among them. */
export function launchItems(
	instances: readonly InstanceControls[],
	settings: ControlSettings,
	cached: (key: ControlKey) => CachedIcon | undefined,
): Item[] {
	const items = [{ label: "Default", value: DEFAULT_LAUNCH }];
	for (const { groups } of instances) {
		for (const { modId, controls } of groups) {
			if (modId !== LAUNCHER_MOD) continue;
			for (const { id, label } of controls) {
				const value = `${controlId(modId, id)}|0`;
				if (id.startsWith(LAUNCH_PREFIX) && !items.some((item) => item.value === value)) items.push({ label, value });
			}
		}
	}
	const saved = parseSettings(settings);
	if (saved?.modId === LAUNCHER_MOD && !items.some((item) => item.value === settings.control)) {
		const label = cached(saved)?.label ?? saved.control.slice(LAUNCH_PREFIX.length);
		items.push({ label: `${label} (offline)`, value: settings.control! });
	}
	return items;
}

/**
 * Every control of every instance once, grouped by mod. The saved control
 * stays in the list when no instance has it, or when `accept` leaves it out.
 * A stepper has one entry for each of `stepperSteps`.
 */
export function controlItems(
	instances: readonly InstanceControls[],
	settings: ControlSettings,
	cached: (key: ControlKey) => CachedIcon | undefined,
	accept?: (modId: string, spec: ControlSpec) => boolean,
	stepperSteps: readonly Step[] = [-1, 1],
): ItemGroup[] {
	const saved = parseSettings(settings);
	const groups = new Map<string, ItemGroup>();
	const seen = new Set<string>();
	const group = (modId: string, name: string) => {
		let entry = groups.get(modId);
		if (!entry) groups.set(modId, (entry = { label: name, children: [] }));
		return entry;
	};
	for (const instance of instances) {
		for (const { modId, name, controls } of instance.groups) {
			for (const spec of controls) {
				const { id, label, kind } = spec;
				if (seen.has(controlId(modId, id))) continue;
				seen.add(controlId(modId, id));
				const chosen = saved?.modId === modId && saved.control === id;
				if (!chosen && accept && !accept(modId, spec)) continue;
				const steps: readonly Step[] = kind === "stepper" ? stepperSteps : [0];
				group(modId, name).children.push(
					...steps.map((step) => ({ label: itemLabel(label, step), value: `${controlId(modId, id)}|${step}` })),
				);
			}
		}
	}
	if (saved && !seen.has(controlId(saved.modId, saved.control))) {
		const look = cached(saved);
		const label = look ? itemLabel(look.label, saved.step) : settings.label || saved.control;
		group(saved.modId, look?.modName ?? saved.modId).children.push({ label: `${label} (offline)`, value: settings.control! });
	}
	return [...groups.values()];
}

export const PRESET_ROWS = 6;

type Row = 1 | 2 | 3 | 4 | 5 | 6;

export type PresetSettings = {
	name?: string;
	/** `any` or an instance id. */
	instance?: string;
} & {
	/** `<mod>|<control>|0` */
	[key in `control${Row}`]?: string;
} & {
	/** A row with no choice is "on". */
	[key in `want${Row}`]?: "on" | "off";
};

export interface PresetRow {
	modId: string;
	control: string;
	on: boolean;
}

/** The rows that name a control of a mod. For a control in two rows, the last one counts. */
export function presetRows(settings: PresetSettings): PresetRow[] {
	const rows = new Map<string, PresetRow>();
	for (let at = 1 as Row; at <= PRESET_ROWS; at++) {
		const key = parseSettings({ control: settings[`control${at}`] });
		// A toggle has no step, and the launcher has its own action.
		if (!key || key.step !== 0 || key.modId === LAUNCHER_MOD) continue;
		const id = controlId(key.modId, key.control);
		// Taken out first, so that the row has the place of the last one.
		rows.delete(id);
		rows.set(id, { modId: key.modId, control: key.control, on: settings[`want${at}`] !== "off" });
	}
	return [...rows.values()];
}

/** The value of "no control", which a user needs to empty a row again. */
const NO_ROW: Item = { label: "None", value: "none" };

/** The list of every row of a preset: the toggles of mods, and the saved ones that no instance has. */
export function toggleItems(
	instances: readonly InstanceControls[],
	settings: PresetSettings,
	cached: (key: ControlKey) => CachedIcon | undefined,
): (Item | ItemGroup)[] {
	const groups = controlItems(instances, {}, cached, (modId, spec) => modId !== LAUNCHER_MOD && spec.kind === "toggle");
	const live = new Set(
		instances.flatMap((instance) =>
			instance.groups.flatMap(({ modId, controls }) => controls.map(({ id }) => controlId(modId, id))),
		),
	);
	for (const { modId, control } of presetRows(settings)) {
		if (live.has(controlId(modId, control))) continue;
		// With no instance, the list is only the saved control, marked as offline.
		const [saved] = controlItems([], { control: `${controlId(modId, control)}|0` }, cached);
		const group = groups.find(({ label }) => label === saved!.label);
		if (group) group.children.push(...saved!.children);
		else groups.push(saved!);
	}
	return [NO_ROW, ...groups];
}

/** What has a value to show. A stepper is there once: the key presses neither way. */
export function statusItems(
	instances: readonly InstanceControls[],
	settings: ControlSettings,
	cached: (key: ControlKey) => CachedIcon | undefined,
): ItemGroup[] {
	const valued = (modId: string, spec: ControlSpec) => modId !== LAUNCHER_MOD && spec.kind !== "button";
	return controlItems(instances, settings, cached, valued, [0]);
}
