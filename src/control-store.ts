import { EventEmitter } from "node:events";
import { LAUNCHER_MOD } from "./control-items";
import type { HubClient } from "./hub-client";
import { limited, MAX_PNG_CHARS, MAX_TEXT_CHARS, type CachedControl, type CachedIcon, type IconCache } from "./icon-cache";
import {
	ANY_INSTANCE,
	controlId,
	LAUNCH_DEFAULT,
	LAUNCH_PREFIX,
	type ControlGroup,
	type ControlKey,
	type ControlSpec,
	type ControlState,
	type InstanceControls,
} from "./messages";

/** One live control of one instance, with its look and its state. */
export interface ResolvedControl extends CachedIcon {
	instance: string;
	on: boolean;
	text?: string;
	available: boolean;
}

/** `many`: no instance is named and `count` of them, two or more, have the control. */
export type ControlMatch = { kind: "one"; control: ResolvedControl } | { kind: "none" } | { kind: "many"; count: number };

/** The one game that a set of controls goes to. `many`: `count` of them fit and none is chosen. */
export type GameMatch = { kind: "one"; id: string } | { kind: "none" } | { kind: "many"; count: number };

export const MAX_INSTANCES = 16;
export const MAX_GROUPS_PER_INSTANCE = 128;
export const MAX_CONTROLS_PER_GROUP = 128;

interface StoreEvents {
	/** The `controlId` of every control whose look, state or instances changed. */
	change: [ids: Set<string>];
}

function look(modId: string, modName: string, modIcon: string | undefined, spec: ControlSpec): CachedControl {
	const { id, ...rest } = spec;
	return { modId, modName, modIcon, control: id, ...rest };
}

/** The spec with the same limits as the cache has. */
function bareSpec(group: ControlGroup, spec: ControlSpec): ControlSpec {
	const { label, icon, iconOn, accent, target } = limited(look(group.modId, group.name, undefined, spec));
	return { ...spec, label, icon, iconOn, accent, target };
}

function bounded(instances: InstanceControls[]): InstanceControls[] {
	return instances.slice(0, MAX_INSTANCES).map(({ id, groups }) => ({
		id,
		groups: groups.slice(0, MAX_GROUPS_PER_INSTANCE).map((group) => ({
			...group,
			name: group.name.slice(0, MAX_TEXT_CHARS),
			controls: group.controls.slice(0, MAX_CONTROLS_PER_GROUP).map((spec) => bareSpec(group, spec)),
			icon: group.icon !== undefined && group.icon.length <= MAX_PNG_CHARS ? group.icon : undefined,
		})),
	}));
}

function stateLook(state: ControlState | undefined): string {
	return JSON.stringify([state?.on ?? false, state?.available ?? true, state?.text ?? null]);
}

/** The live copy of all controls on the hub. It is empty while the hub is away. */
export class ControlStore extends EventEmitter<StoreEvents> {
	private catalog: InstanceControls[] = [];
	/** Kept while that game does not run, so that it counts again when the game comes back. */
	private chosen: string | undefined;
	/** By instance id, then by `controlId`. Holds only controls of the catalog. */
	private readonly states = new Map<string, Map<string, ControlState>>();

	constructor(
		client: HubClient,
		private readonly cache: IconCache,
	) {
		super();
		client.on("catalog", (instances) => this.replace(instances));
		client.on("state", (instance, states) => this.update(instance, states));
		client.on("status", (status) => {
			if (status !== "connected") this.replace([]);
		});
	}

	instances(): readonly InstanceControls[] {
		return this.catalog;
	}

	/** The ids of the instances with at least one mod control, by name. */
	games(): string[] {
		return this.catalog
			.filter(({ groups }) => groups.some((group) => group.modId !== LAUNCHER_MOD && group.controls.length > 0))
			.map(({ id }) => id)
			.sort((a, b) => a.localeCompare(b));
	}

	/** The chosen game, only while it runs. */
	activeGame(): string | undefined {
		return this.chosen !== undefined && this.games().includes(this.chosen) ? this.chosen : undefined;
	}

	setActiveGame(id: string): void {
		const before = this.activeGame();
		this.chosen = id;
		if (this.activeGame() !== before) this.announce(new Set(this.signatures().keys()));
	}

	/** An "any" key follows the active game. A key of the launcher is not one of a game. */
	target(key: ControlKey): ControlKey {
		if (key.instance !== ANY_INSTANCE || key.modId === LAUNCHER_MOD) return key;
		const active = this.activeGame();
		return active === undefined ? key : { ...key, instance: active };
	}

	match(key: ControlKey): ControlMatch {
		const { instance } = this.target(key);
		let found: ResolvedControl | undefined;
		let count = 0;
		for (const { id, groups } of this.catalog) {
			if (instance !== ANY_INSTANCE && instance !== id) continue;
			const control = this.find(id, groups, key);
			if (!control) continue;
			found = control;
			count += 1;
		}
		if (count > 1) return { kind: "many", count };
		return found ? { kind: "one", control: found } : { kind: "none" };
	}

	resolve(key: ControlKey): ResolvedControl | undefined {
		const match = this.match(key);
		return match.kind === "one" ? match.control : undefined;
	}

	/** The toggle of exactly this instance. It never follows the active game. */
	toggle(instance: string, { modId, control }: { modId: string; control: string }): ResolvedControl | undefined {
		const entry = this.catalog.find(({ id }) => id === instance);
		const found = entry && this.find(instance, entry.groups, { instance, modId, control, step: 0 });
		return found?.kind === "toggle" ? found : undefined;
	}

	/** The named instance, else the active game, else the running game that has at least one of the controls. */
	gameFor(instance: string, controls: { modId: string; control: string }[]): GameMatch {
		if (instance !== ANY_INSTANCE) return { kind: "one", id: instance };
		const active = this.activeGame();
		if (active !== undefined) return { kind: "one", id: active };
		// A game with the id "any" cannot be named: the hub would read it as any game.
		const fit = this.games().filter((id) => id !== ANY_INSTANCE && controls.some((control) => this.toggle(id, control)));
		if (fit.length > 1) return { kind: "many", count: fit.length };
		return fit.length === 1 ? { kind: "one", id: fit[0]! } : { kind: "none" };
	}

	launcherOnHub(): boolean {
		return this.catalog.some(({ groups }) => groups.some((group) => group.modId === LAUNCHER_MOD));
	}

	/**
	 * The launch key of an instance whose game is on the hub while the launcher is not:
	 * a game has the folder name of its instance as its id there.
	 */
	running(key: ControlKey): ResolvedControl | undefined {
		if (key.modId !== LAUNCHER_MOD || this.launcherOnHub()) return undefined;
		const cached = this.cache.get(key);
		// The default control runs what the launcher last named for it.
		const control = key.control === LAUNCH_DEFAULT ? cached?.target : key.control;
		const name = control?.startsWith(LAUNCH_PREFIX) ? control.slice(LAUNCH_PREFIX.length) : "";
		if (!name || !this.catalog.some(({ id }) => id === name)) return undefined;
		const known: CachedIcon = cached ?? {
			modId: key.modId,
			modName: key.modId,
			control: key.control,
			step: key.step,
			label: name,
			kind: "toggle",
		};
		return { ...known, instance: name, on: true, text: "Running", available: true };
	}

	/** The last known look, also while the hub is away. */
	cached(key: ControlKey): CachedIcon | undefined {
		return this.cache.get(key);
	}

	private find(instance: string, groups: ControlGroup[], key: ControlKey): ResolvedControl | undefined {
		for (const group of groups) {
			if (group.modId !== key.modId) continue;
			const spec = group.controls.find((control) => control.id === key.control);
			if (!spec) continue;
			const state = this.states.get(instance)?.get(controlId(key.modId, key.control));
			return {
				...look(group.modId, group.name, group.icon, spec),
				instance,
				step: key.step,
				on: state?.on ?? false,
				text: state?.text,
				available: state?.available ?? true,
			};
		}
		return undefined;
	}

	private replace(instances: InstanceControls[]): void {
		const before = this.signatures();
		const active = this.activeGame();
		this.catalog = bounded(instances);
		const present = new Set(this.catalog.map((instance) => instance.id));
		for (const id of this.states.keys()) if (!present.has(id)) this.states.delete(id);
		const after = this.signatures();
		this.cache.put(
			this.catalog.flatMap(({ groups }) =>
				groups.flatMap((group) => group.controls.map((spec) => look(group.modId, group.name, group.icon, spec))),
			),
		);
		// Another active game changes what every "any" key shows, also for a control that stays the same.
		const moved = this.activeGame() !== active;
		const changed = new Set<string>();
		for (const id of new Set([...before.keys(), ...after.keys()])) {
			if (moved || before.get(id) !== after.get(id)) changed.add(id);
		}
		this.announce(changed);
	}

	/** For each control, everything the catalog says about it in every instance. */
	private signatures(): Map<string, string> {
		const signatures = new Map<string, string>();
		for (const { id: instance, groups } of this.catalog) {
			for (const group of groups) {
				for (const spec of group.controls) {
					const id = controlId(group.modId, spec.id);
					const entry = JSON.stringify([instance, group.name, group.icon, spec]);
					signatures.set(id, (signatures.get(id) ?? "") + entry);
				}
			}
		}
		// A game that comes or goes changes the launch keys, which the catalog then does not hold.
		for (const { id } of this.catalog) {
			for (const control of [`${LAUNCH_PREFIX}${id}`, LAUNCH_DEFAULT]) {
				const key: ControlKey = { instance: ANY_INSTANCE, modId: LAUNCHER_MOD, control, step: 0 };
				if (this.running(key)?.instance === id) signatures.set(controlId(LAUNCHER_MOD, control), `running ${id}`);
			}
		}
		return signatures;
	}

	private update(instance: string, states: ControlState[]): void {
		const known = this.catalog.find((entry) => entry.id === instance);
		if (!known) return;
		const ids = new Set(known.groups.flatMap((group) => group.controls.map((spec) => controlId(group.modId, spec.id))));
		const next = new Map<string, ControlState>();
		for (const state of states) {
			const id = controlId(state.modId, state.control);
			if (ids.has(id)) next.set(id, state);
		}
		const last = this.states.get(instance);
		this.states.set(instance, next);
		this.announce(new Set([...ids].filter((id) => stateLook(last?.get(id)) !== stateLook(next.get(id)))));
	}

	private announce(changed: Set<string>): void {
		if (changed.size > 0) this.emit("change", changed);
	}
}
