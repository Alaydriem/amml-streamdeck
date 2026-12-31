import {
	SingletonAction,
	type DidReceiveSettingsEvent,
	type KeyAction,
	type KeyDownEvent,
	type PropertyInspectorDidAppearEvent,
	type PropertyInspectorDidDisappearEvent,
	type SendToPluginEvent,
	type WillAppearEvent,
	type WillDisappearEvent,
} from "@elgato/streamdeck";
import { controlItems, instanceItems, itemLabel, LAUNCHER_MOD, parseSettings, type ControlSettings } from "./control-items";
import type { ControlStore } from "./control-store";
import type { HubClient, Schedule } from "./hub-client";
import { drawKey } from "./key-image";
import { startLauncher, type Spawn } from "./launcher-start";
import { controlId, type ControlKey } from "./messages";

export type { ControlSettings };

export const ACTION_UUID = "com.alaydriem.amml.streamdeck.control";
export const MAX_KEYS = 256;

/** The shortest time between two draws of one key. */
const DRAW_INTERVAL = 100;
const DRAW_RETRY_WAIT = 500;
/** In this time, a second press does not start the program again. */
const START_GUARD = 10_000;

const LISTS = ["getInstances", "getControls"] as const;
type List = (typeof LISTS)[number];

type Payload = Parameters<(typeof import("@elgato/streamdeck").default)["ui"]["sendToPropertyInspector"]>[0];

export interface ControlActionOptions {
	client: HubClient;
	store: ControlStore;
	/** The program of the pairing text. */
	launcherPath: () => string | undefined;
	/** Reaches the settings page that is open. */
	sendToPage: (payload: Payload) => Promise<void>;
	log?: (line: string) => void;
	spawn?: Spawn;
	schedule?: Schedule;
	now?: () => number;
}

interface VisibleKey {
	action: KeyAction<ControlSettings>;
	settings: ControlSettings;
	image?: string;
	drawnAt: number;
	/** Set while a later draw waits. */
	cancel?: () => void;
	/** The picture that failed and had its own second try. */
	failed?: string;
	cancelRetry?: () => void;
}

const timeout: Schedule = (run, ms) => {
	const timer = setTimeout(run, ms);
	return () => clearTimeout(timer);
};

/** How the app takes a drawn SVG. */
function dataUrl(svg: string): string {
	return `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
}

/** The one action: a key shows one control of a mod or of the launcher, and presses it. */
export class ControlAction extends SingletonAction<ControlSettings> {
	override readonly manifestId = ACTION_UUID;

	private readonly keys = new Map<string, VisibleKey>();
	/** The key whose settings page is open. */
	private page: string | undefined;
	/** What the page has of each list. */
	private readonly sent = new Map<List | "getStatus", string>();
	/** When the program was last started, by launcher control. */
	private readonly starts = new Map<string, number>();
	private readonly log: (line: string) => void;
	private readonly schedule: Schedule;
	private readonly now: () => number;

	constructor(private readonly options: ControlActionOptions) {
		super();
		this.log = options.log ?? (() => {});
		this.schedule = options.schedule ?? timeout;
		// Not the wall clock: it can be set back, and a draw would then wait for hours.
		this.now = options.now ?? (() => performance.now());
		options.store.on("change", (ids) => this.changed(ids));
		options.client.on("status", () => this.fillStatus());
		options.client.on("attempt", () => this.fillStatus());
	}

	override onWillAppear(ev: WillAppearEvent<ControlSettings>): void {
		if (!ev.action.isKey()) return;
		const { id } = ev.action;
		this.forget(id);
		if (this.keys.size >= MAX_KEYS) return;
		this.keys.set(id, { action: ev.action, settings: ev.payload.settings, drawnAt: -Infinity });
		this.draw(id);
	}

	override onWillDisappear(ev: WillDisappearEvent<ControlSettings>): void {
		this.forget(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<ControlSettings>): void {
		const key = this.keys.get(ev.action.id);
		if (!key) return;
		key.settings = ev.payload.settings;
		this.keepLabel(key);
		this.draw(ev.action.id);
		if (this.page === ev.action.id) this.fill(LISTS);
	}

	override async onKeyDown(ev: KeyDownEvent<ControlSettings>): Promise<void> {
		try {
			await this.press(ev.payload.settings);
		} catch (error) {
			this.log(`press failed: ${(error as Error).message}`);
			await ev.action.showAlert();
		}
	}

	override onPropertyInspectorDidAppear(ev: PropertyInspectorDidAppearEvent<ControlSettings>): void {
		this.page = ev.action.id;
	}

	override onPropertyInspectorDidDisappear(ev: PropertyInspectorDidDisappearEvent<ControlSettings>): void {
		if (this.page === ev.action.id) this.page = undefined;
	}

	override onSendToPlugin(ev: SendToPluginEvent<Payload, ControlSettings>): void {
		const event = (ev.payload as { event?: unknown } | null)?.event;
		if (event === "getStatus") {
			this.page = ev.action.id;
			this.sent.delete(event);
			this.fillStatus();
			return;
		}
		const list = LISTS.find((name) => name === event);
		if (!list) return;
		this.page = ev.action.id;
		this.sent.delete(list);
		this.fill([list]);
	}

	/** A new pairing text can change the status line without a change of the socket. */
	pairingChanged(): void {
		this.fillStatus();
	}

	private async press(settings: ControlSettings): Promise<void> {
		const key = parseSettings(settings);
		if (!key) throw new Error("no control is chosen");
		if (key.modId === LAUNCHER_MOD && !this.options.store.launcherOnHub()) {
			// As the launcher does for an instance that runs: nothing.
			if (this.options.store.running(key)) return;
			await this.start(key.control);
			return;
		}
		const match = this.options.store.match(key);
		if (match.kind !== "one") throw new Error(match.kind === "many" ? "ambiguous" : "not_found");
		if (!match.control.available) throw new Error("unavailable");
		await this.options.client.press(key);
	}

	private async start(control: string): Promise<void> {
		const now = this.now();
		for (const [started, at] of this.starts) if (now - at >= START_GUARD) this.starts.delete(started);
		if (this.starts.has(control)) return;
		if (this.starts.size >= MAX_KEYS) throw new Error("busy");
		this.starts.set(control, now);
		try {
			await startLauncher(this.options.launcherPath(), control, this.options.spawn);
		} catch (error) {
			this.starts.delete(control);
			throw error;
		}
	}

	private changed(ids: Set<string>): void {
		for (const [id, { settings }] of this.keys) {
			const key = parseSettings(settings);
			if (key && ids.has(controlId(key.modId, key.control))) this.draw(id);
		}
		if (this.page !== undefined) this.fill(LISTS);
	}

	/** The page only writes the choice. The label is kept for when no look is known. */
	private keepLabel(key: VisibleKey): void {
		const chosen = parseSettings(key.settings);
		const look = chosen && this.look(chosen);
		if (!chosen || !look) return;
		const label = itemLabel(look.label, chosen.step);
		if (label === key.settings.label) return;
		key.settings = { ...key.settings, label };
		key.action.setSettings(key.settings).catch((error) => this.log(`settings not saved: ${String(error)}`));
	}

	private look(key: ControlKey) {
		return this.options.store.resolve(key) ?? this.options.store.cached(key);
	}

	private picture(settings: ControlSettings): string {
		const key = parseSettings(settings);
		if (!key) return drawKey(undefined);
		const { store } = this.options;
		const cached = store.cached(key);
		const showName = settings.showName !== false;
		const running = store.running(key);
		if (running) return drawKey(running, cached, showName);
		const match = store.match(key);
		if (match.kind !== "many") return drawKey(match.kind === "one" ? match.control : undefined, cached, showName);
		// The instances run, so the key is not offline. It cannot tell which one to show.
		const text = `${match.count} running`;
		return drawKey(cached && { ...cached, instance: key.instance, on: false, available: false, text }, cached, showName);
	}

	private draw(id: string): void {
		const key = this.keys.get(id);
		// A draw that waits takes the picture of its own time.
		if (!key || key.cancel) return;
		const image = this.picture(key.settings);
		if (image === key.image) return;
		const wait = key.drawnAt + DRAW_INTERVAL - this.now();
		if (wait > 0) {
			key.cancel = this.schedule(() => {
				key.cancel = undefined;
				this.draw(id);
			}, wait);
			return;
		}
		key.image = image;
		key.drawnAt = this.now();
		key.action.setImage(dataUrl(image)).then(
			() => (key.failed = undefined),
			(error) => this.drawFailed(id, key, image, error),
		);
	}

	private drawFailed(id: string, key: VisibleKey, image: string, error: unknown): void {
		this.log(`key not drawn: ${String(error)}`);
		if (this.keys.get(id) !== key || key.image !== image) return;
		key.image = undefined;
		if (key.failed === image) return;
		key.failed = image;
		key.cancelRetry?.();
		key.cancelRetry = this.schedule(() => {
			key.cancelRetry = undefined;
			this.draw(id);
		}, DRAW_RETRY_WAIT);
	}

	private forget(id: string): void {
		const key = this.keys.get(id);
		key?.cancel?.();
		key?.cancelRetry?.();
		this.keys.delete(id);
	}

	private statusLine(): string {
		// There is a launcher path exactly when there is a valid pairing text.
		if (this.options.launcherPath() === undefined) return "Not paired. Paste the pairing text.";
		const { status, connecting } = this.options.client;
		if (status === "connected") return "Connected";
		// The last answer of the hub stays on the page while the plugin tries again.
		if (status === "rejected") return "Refused. Copy the pairing text again.";
		if (status === "outdated") return "The AMML hub is too old. Update the launcher and Mod Manager, then restart the game.";
		if (connecting) return "Connecting...";
		return "No connection. Check that the launcher runs and that Stream Deck access is on.";
	}

	private fillStatus(): void {
		if (this.page === undefined) return;
		const text = this.statusLine();
		if (this.sent.get("getStatus") === text) return;
		this.sent.set("getStatus", text);
		this.options
			.sendToPage({ event: "getStatus", text })
			.catch((error) => this.log(`page not filled: ${String(error)}`));
	}

	private fill(lists: readonly List[]): void {
		const settings = this.keys.get(this.page ?? "")?.settings ?? {};
		const { store } = this.options;
		for (const event of lists) {
			const items =
				event === "getInstances"
					? instanceItems(store.instances(), settings)
					: controlItems(store.instances(), settings, (key) => store.cached(key));
			// A page that gets a list draws it again, which would disturb an open list.
			const text = JSON.stringify(items);
			if (this.sent.get(event) === text) continue;
			this.sent.set(event, text);
			this.options
				.sendToPage({ event, items } as unknown as Payload)
				.catch((error) => this.log(`page not filled: ${String(error)}`));
		}
	}
}
