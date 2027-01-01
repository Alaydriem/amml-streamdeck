import type { SingletonAction } from "@elgato/streamdeck";
import type { JsonObject } from "@elgato/utils";
import { EventEmitter } from "node:events";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, vi } from "vitest";
import type { ActionOptions } from "../../src/base-key-action";
import { ControlStore } from "../../src/control-store";
import { HubClient } from "../../src/hub-client";
import { IconCache } from "../../src/icon-cache";
import type { Spawn } from "../../src/launcher-start";
import { FakeHub } from "./fake-hub";
import { ManualClock } from "./manual-clock";

const EXE = "C:\\AMML\\amml-launcher-app.exe";
const DATA_URL = "data:image/svg+xml;base64,";

export class FakeKey {
	/** What was given to `setImage`. */
	readonly sent: string[] = [];
	/** The drawn SVG of each. */
	readonly images: string[] = [];
	/** How many of the next draws fail. */
	failures = 0;
	readonly saved: JsonObject[] = [];
	alerts = 0;

	constructor(readonly id: string) {}

	isKey(): boolean {
		return true;
	}

	async setImage(image: string): Promise<void> {
		if (this.failures > 0) {
			this.failures -= 1;
			throw new Error("no device");
		}
		this.sent.push(image);
		this.images.push(Buffer.from(image.slice(DATA_URL.length), "base64").toString("utf8"));
	}

	async setSettings(settings: JsonObject): Promise<void> {
		this.saved.push(settings);
	}

	async showAlert(): Promise<void> {
		this.alerts += 1;
	}
}

const event = (key: FakeKey, settings: JsonObject) => ({ action: key, payload: { settings } }) as never;

/** A connected store against the fake hub, and what an action needs around it. */
export class ActionBench {
	readonly hub = new FakeHub();
	readonly client = new HubClient({ schedule: new ManualClock().schedule });
	readonly store: ControlStore;
	readonly timer = new ManualClock();
	time = 1000;
	/** The path and the arguments of each start. */
	readonly spawned: unknown[][] = [];
	/** What was sent to the settings page. */
	pages: any[] = [];
	launcherPath: string | undefined = EXE;
	readonly options: ActionOptions;
	private readonly dir = mkdtempSync(join(tmpdir(), "amml-sd-"));
	private changes = 0;

	private constructor() {
		this.store = new ControlStore(this.client, new IconCache(join(this.dir, "icons.json")));
		this.store.on("change", () => (this.changes += 1));
		const spawn: Spawn = (path, args) => {
			this.spawned.push([path, args]);
			const child = Object.assign(new EventEmitter(), { unref: () => {} });
			queueMicrotask(() => child.emit("spawn"));
			return child;
		};
		this.options = {
			client: this.client,
			store: this.store,
			launcherPath: () => this.launcherPath,
			sendToPage: async (payload) => void this.pages.push(payload),
			spawn,
			schedule: this.timer.schedule,
			now: () => this.time,
		};
	}

	static async start(): Promise<ActionBench> {
		const bench = new ActionBench();
		await bench.hub.start();
		bench.client.setPairing(bench.hub.pairing());
		await until(() => expect(bench.client.status).toBe("connected"));
		await until(() => expect(bench.hub.connections).toBe(1));
		return bench;
	}

	/** Sends one message of the hub, and waits for the change that it makes in the store. */
	async send(message: unknown): Promise<void> {
		const before = this.changes;
		this.hub.send(message);
		await until(() => expect(this.changes).toBeGreaterThan(before));
	}

	presses(): { press: number; instance: string | null; control: string; step: number }[] {
		return this.hub.received as ReturnType<ActionBench["presses"]>;
	}

	appear<S extends JsonObject>(action: SingletonAction<S>, id: string, settings: S): FakeKey {
		const key = new FakeKey(id);
		action.onWillAppear?.(event(key, settings));
		return key;
	}

	async press<S extends JsonObject>(action: SingletonAction<S>, key: FakeKey, settings: S): Promise<void> {
		await action.onKeyDown?.(event(key, settings));
	}

	async stop(): Promise<void> {
		this.client.setPairing(undefined);
		await this.hub.stop();
		rmSync(this.dir, { recursive: true, force: true });
	}
}

function until(check: () => void): Promise<void> {
	return vi.waitFor(check, { timeout: 4000, interval: 5 });
}
