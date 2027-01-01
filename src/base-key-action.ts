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
import type { JsonObject } from "@elgato/utils";
import type { ControlStore } from "./control-store";
import type { HubClient, Schedule } from "./hub-client";
import type { Spawn } from "./launcher-start";
import type { LauncherStarter } from "./launcher-starter";

export const MAX_KEYS = 256;

/** The shortest time between two draws of one key. */
const DRAW_INTERVAL = 100;
const DRAW_RETRY_WAIT = 500;

type Payload = Parameters<(typeof import("@elgato/streamdeck").default)["ui"]["sendToPropertyInspector"]>[0];

export interface ActionOptions {
	client: HubClient;
	store: ControlStore;
	/** The program of the pairing text. */
	launcherPath: () => string | undefined;
	/** Reaches the settings page of this key, if that page is the open one. */
	sendToPage: (payload: Payload, keyId: string) => Promise<void>;
	log?: (line: string) => void;
	spawn?: Spawn;
	schedule?: Schedule;
	now?: () => number;
	/** Shared by the actions that start the launcher. */
	starter?: LauncherStarter;
}

/**
 * The app has one open page, and an action is not always told that its own page is gone:
 * the SDK drops that event for a key that left the screen.
 */
export function sendToOpenPage(ui: {
	readonly action?: { readonly id: string } | undefined;
	sendToPropertyInspector(payload: Payload): Promise<void>;
}): ActionOptions["sendToPage"] {
	return async (payload, keyId) => {
		if (ui.action?.id === keyId) await ui.sendToPropertyInspector(payload);
	};
}

interface VisibleKey<S extends JsonObject> {
	action: KeyAction<S>;
	settings: S;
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

/** What every action does: draw its keys, and fill its settings page. */
export abstract class BaseKeyAction<S extends JsonObject> extends SingletonAction<S> {
	private readonly keys = new Map<string, VisibleKey<S>>();
	/** The key whose settings page is open. */
	private page: string | undefined;
	/** What the page has of the status line and of each list. */
	private readonly sent = new Map<string, string>();
	private readonly log: (line: string) => void;
	protected readonly schedule: Schedule;
	private readonly now: () => number;

	constructor(protected readonly options: ActionOptions) {
		super();
		this.log = options.log ?? (() => {});
		this.schedule = options.schedule ?? timeout;
		// Not the wall clock: it can be set back, and a draw would then wait for hours.
		this.now = options.now ?? (() => performance.now());
		options.store.on("change", (ids) => this.changed(ids));
		options.client.on("status", () => this.fillStatus());
		options.client.on("attempt", () => this.fillStatus());
	}

	/** The SVG of a key. */
	protected abstract picture(settings: S): string;

	/** Whether a key must be drawn again after a change of these controls. */
	protected abstract watches(settings: S, ids: Set<string>): boolean;

	/** A throw shows the warning sign on the key. */
	protected abstract press(settings: S, keyId: string): Promise<void>;

	/** The lists of the settings page, by the event that asks for each. */
	protected abstract lists(settings: S): Record<string, () => unknown[]>;

	/** Settings to save when a key appears. */
	protected initial(_settings: S): S | undefined {
		return undefined;
	}

	/** Settings to save after a change of the user. */
	protected kept(_settings: S): S | undefined {
		return undefined;
	}

	override onWillAppear(ev: WillAppearEvent<S>): void {
		if (!ev.action.isKey()) return;
		const { id } = ev.action;
		this.forget(id);
		if (this.keys.size >= MAX_KEYS) return;
		const key: VisibleKey<S> = { action: ev.action, settings: ev.payload.settings, drawnAt: -Infinity };
		this.keys.set(id, key);
		this.save(key, this.initial(key.settings));
		this.draw(id);
	}

	override onWillDisappear(ev: WillDisappearEvent<S>): void {
		this.forget(ev.action.id);
	}

	override onDidReceiveSettings(ev: DidReceiveSettingsEvent<S>): void {
		const key = this.keys.get(ev.action.id);
		if (!key) return;
		key.settings = ev.payload.settings;
		this.save(key, this.kept(key.settings));
		this.draw(ev.action.id);
		if (this.page === ev.action.id) this.fill();
	}

	override async onKeyDown(ev: KeyDownEvent<S>): Promise<void> {
		try {
			await this.press(ev.payload.settings, ev.action.id);
		} catch (error) {
			this.log(`press failed: ${(error as Error).message}`);
			await ev.action.showAlert();
		}
	}

	override onPropertyInspectorDidAppear(ev: PropertyInspectorDidAppearEvent<S>): void {
		this.page = ev.action.id;
	}

	override onPropertyInspectorDidDisappear(ev: PropertyInspectorDidDisappearEvent<S>): void {
		if (this.page === ev.action.id) this.page = undefined;
	}

	override onSendToPlugin(ev: SendToPluginEvent<Payload, S>): void {
		const event = (ev.payload as { event?: unknown } | null)?.event;
		if (typeof event !== "string") return;
		if (event !== "getStatus" && !Object.hasOwn(this.lists(this.pageSettings(ev.action.id)), event)) return;
		this.page = ev.action.id;
		this.sent.delete(event);
		if (event === "getStatus") this.fillStatus();
		else this.fill(event);
	}

	/** A new pairing text can change the status line without a change of the socket. */
	pairingChanged(): void {
		this.fillStatus();
	}

	private save(key: VisibleKey<S>, settings: S | undefined): void {
		if (!settings) return;
		key.settings = settings;
		key.action.setSettings(settings).catch((error) => this.log(`settings not saved: ${String(error)}`));
	}

	private changed(ids: Set<string>): void {
		for (const [id, { settings }] of this.keys) {
			if (this.watches(settings, ids)) this.draw(id);
		}
		if (this.page !== undefined) this.fill();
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

	private drawFailed(id: string, key: VisibleKey<S>, image: string, error: unknown): void {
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
			.sendToPage({ event: "getStatus", text }, this.page)
			.catch((error) => this.log(`page not filled: ${String(error)}`));
	}

	/** The settings of a key, or none for a key that is not drawn. */
	private pageSettings(id: string | undefined): S {
		return this.keys.get(id ?? "")?.settings ?? ({} as S);
	}

	/** Sends one list of the page, or all of them. */
	private fill(only?: string): void {
		const page = this.page;
		if (page === undefined) return;
		for (const [event, list] of Object.entries(this.lists(this.pageSettings(page)))) {
			if (only !== undefined && event !== only) continue;
			const items = list();
			// A page that gets a list draws it again, which would disturb an open list.
			const text = JSON.stringify(items);
			if (this.sent.get(event) === text) continue;
			this.sent.set(event, text);
			this.options
				.sendToPage({ event, items } as unknown as Payload, page)
				.catch((error) => this.log(`page not filled: ${String(error)}`));
		}
	}
}
