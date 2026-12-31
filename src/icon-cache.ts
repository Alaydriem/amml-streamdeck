import { mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { dirname } from "node:path";
import { CONTROL_KINDS, controlId, type ControlKey, type ControlKind, type Step } from "./messages";

/** The last look of one control, to draw its key when the hub does not have it. */
export interface CachedControl {
	modId: string;
	modName: string;
	control: string;
	label: string;
	kind: ControlKind;
	icon?: string;
	iconOn?: string;
	accent?: string;
	/** The control of the same group that a press acts on. */
	target?: string;
	/** A PNG in base64. */
	modIcon?: string;
}

export type CachedIcon = CachedControl & { step: Step };

export const MAX_CACHED_CONTROLS = 512;

export const MAX_SVG_CHARS = 16 * 1024;
/** Mod Manager accepts a PNG file of 256 KiB, which is about 342 Ki characters of base64. */
export const MAX_PNG_CHARS = 352 * 1024;
export const MAX_TEXT_CHARS = 128;

interface CacheFile {
	/** Held once for each mod, because every control of a mod shares them. */
	mods: Record<string, { name: string; icon?: string }>;
	controls: Omit<CachedControl, "modName" | "modIcon">[];
}

function within(value: string | undefined, max: number): string | undefined {
	return value !== undefined && value.length <= max ? value : undefined;
}

/** The look with long names cut and too large icons left out. */
export function limited(control: CachedControl): CachedControl {
	return {
		...control,
		modName: control.modName.slice(0, MAX_TEXT_CHARS),
		label: control.label.slice(0, MAX_TEXT_CHARS),
		icon: within(control.icon, MAX_SVG_CHARS),
		iconOn: within(control.iconOn, MAX_SVG_CHARS),
		accent: within(control.accent, MAX_TEXT_CHARS),
		target: within(control.target, MAX_TEXT_CHARS),
		modIcon: within(control.modIcon, MAX_PNG_CHARS),
	};
}

/** A small file of looks. The control seen longest ago leaves first. */
export class IconCache {
	/** In insertion order: the first entry is the one seen longest ago. */
	private readonly entries = new Map<string, CachedControl>();
	private saved = "";

	constructor(
		private readonly path: string,
		private readonly log: (line: string) => void = () => {},
	) {
		this.load();
	}

	get(key: ControlKey): CachedIcon | undefined {
		const entry = this.entries.get(controlId(key.modId, key.control));
		return entry && { ...entry, step: key.step };
	}

	put(controls: CachedControl[]): void {
		for (const control of controls) this.keep(control);
		this.save();
	}

	private keep(control: CachedControl): void {
		const id = controlId(control.modId, control.control);
		this.entries.delete(id);
		this.entries.set(id, limited(control));
		if (this.entries.size > MAX_CACHED_CONTROLS) this.entries.delete(this.entries.keys().next().value!);
	}

	private load(): void {
		try {
			const text = readFileSync(this.path, "utf8");
			const file = JSON.parse(text) as CacheFile;
			for (const entry of file.controls) {
				const { modId, control, label, kind } = entry;
				if (typeof modId !== "string" || typeof control !== "string" || typeof label !== "string") continue;
				if (!CONTROL_KINDS.includes(kind)) continue;
				const mod = file.mods[modId];
				this.keep({ ...entry, modName: String(mod?.name ?? modId), modIcon: mod?.icon });
			}
			this.saved = text;
		} catch (error) {
			if ((error as NodeJS.ErrnoException).code !== "ENOENT") this.log(`icon cache not read: ${String(error)}`);
		}
	}

	private save(): void {
		const file: CacheFile = { mods: {}, controls: [] };
		for (const { modName, modIcon, ...control } of this.entries.values()) {
			file.mods[control.modId] = { name: modName, icon: modIcon };
			file.controls.push(control);
		}
		const text = JSON.stringify(file);
		if (text === this.saved) return;
		try {
			mkdirSync(dirname(this.path), { recursive: true });
			writeFileSync(`${this.path}.tmp`, text);
			renameSync(`${this.path}.tmp`, this.path);
			this.saved = text;
		} catch (error) {
			this.log(`icon cache not written: ${String(error)}`);
		}
	}
}
