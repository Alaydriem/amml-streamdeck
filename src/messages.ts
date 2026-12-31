/** The hub's `/controls` frames, and the names that point at one control. */

export const ANY_INSTANCE = "any";

/** The launcher's controls: one for each instance, `launch:<name>`, and one for the default instance. */
export const LAUNCH_PREFIX = "launch:";
export const LAUNCH_DEFAULT = "launch_default";

export const CONTROL_KINDS = ["button", "toggle", "choice", "stepper"] as const;

export type ControlKind = (typeof CONTROL_KINDS)[number];

export type Step = -1 | 0 | 1;

export interface ControlKey {
	/** An instance id, or `ANY_INSTANCE`. */
	instance: string;
	modId: string;
	control: string;
	step: Step;
}

export interface ControlSpec {
	id: string;
	label: string;
	kind: ControlKind;
	icon?: string;
	iconOn?: string;
	accent?: string;
	/** The control of the same group that a press acts on. */
	target?: string;
}

export interface ControlGroup {
	modId: string;
	name: string;
	/** A PNG in base64. */
	icon?: string;
	controls: ControlSpec[];
}

export interface InstanceControls {
	id: string;
	groups: ControlGroup[];
}

export interface ControlState {
	modId: string;
	control: string;
	on: boolean;
	text?: string;
	available: boolean;
}

export type HubMessage =
	| { type: "catalog"; instances: InstanceControls[] }
	| { type: "state"; instance: string; states: ControlState[] }
	| { type: "accepted"; press: number }
	| { type: "refused"; press: number; reason: string };

export function controlId(modId: string, control: string): string {
	return `${modId}|${control}`;
}

type Fields = Record<string, unknown>;

function fields(value: unknown): Fields | undefined {
	return typeof value === "object" && value !== null && !Array.isArray(value) ? (value as Fields) : undefined;
}

function optional(value: unknown): string | undefined {
	return typeof value === "string" ? value : undefined;
}

function list<T>(value: unknown, read: (entry: Fields) => T | undefined): T[] | undefined {
	if (!Array.isArray(value)) return undefined;
	return value.flatMap((entry) => {
		const object = fields(entry);
		const item = object && read(object);
		return item === undefined ? [] : [item];
	});
}

function spec(entry: Fields): ControlSpec | undefined {
	const { id, label, kind } = entry;
	if (typeof id !== "string" || typeof label !== "string" || !CONTROL_KINDS.includes(kind as ControlKind)) return undefined;
	return {
		id,
		label,
		kind: kind as ControlKind,
		icon: optional(entry.icon),
		iconOn: optional(entry.icon_on),
		accent: optional(entry.accent),
		target: optional(entry.target),
	};
}

function group(entry: Fields): ControlGroup | undefined {
	const controls = list(entry.controls, spec);
	if (typeof entry.mod_id !== "string" || !controls) return undefined;
	return { modId: entry.mod_id, name: optional(entry.name) ?? entry.mod_id, icon: optional(entry.icon_png), controls };
}

function instance(entry: Fields): InstanceControls | undefined {
	const groups = list(entry.groups, group);
	return typeof entry.id === "string" && groups ? { id: entry.id, groups } : undefined;
}

function state(entry: Fields): ControlState | undefined {
	if (typeof entry.mod_id !== "string" || typeof entry.control !== "string") return undefined;
	return {
		modId: entry.mod_id,
		control: entry.control,
		on: entry.on === true,
		text: optional(entry.text),
		available: entry.available !== false,
	};
}

/** Reads one frame. A frame that is not a valid message gives undefined. */
export function parseHubMessage(text: string): HubMessage | undefined {
	let message: Fields | undefined;
	try {
		message = fields(JSON.parse(text));
	} catch {
		return undefined;
	}
	switch (message?.type) {
		case "catalog": {
			const instances = list(message.instances, instance);
			return instances && { type: "catalog", instances };
		}
		case "state": {
			const states = list(message.states, state);
			return typeof message.instance === "string" && states
				? { type: "state", instance: message.instance, states }
				: undefined;
		}
		case "accepted":
			return typeof message.press === "number" ? { type: "accepted", press: message.press } : undefined;
		case "refused":
			return typeof message.press === "number" && typeof message.reason === "string"
				? { type: "refused", press: message.press, reason: message.reason }
				: undefined;
		default:
			return undefined;
	}
}
