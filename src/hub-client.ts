import { EventEmitter } from "node:events";
import WebSocket from "ws";
import { ANY_INSTANCE, parseHubMessage, type ControlKey, type ControlState, type InstanceControls } from "./messages";
import type { Pairing } from "./pairing";

/** `rejected`: the hub refused the secret. `outdated`: the hub has no `/controls`. */
export type HubStatus = "connected" | "offline" | "rejected" | "outdated";

/** Runs `run` after `ms` and returns the way to cancel it. */
export type Schedule = (run: () => void, ms: number) => () => void;

export const MAX_PENDING_PRESSES = 32;

const RECONNECT_WAITS = [1000, 2000, 5000];
/** The hub can hold an old secret for a short time, and the user can turn the secret back. */
const REFUSED_WAIT = 30_000;
const PRESS_TIMEOUT = 5000;
const HANDSHAKE_TIMEOUT = 5000;
const PING_INTERVAL = 10_000;
const MAX_FRAME_BYTES = 16 * 1024 * 1024;

interface HubEvents {
	catalog: [instances: InstanceControls[]];
	state: [instance: string, states: ControlState[]];
	status: [status: HubStatus];
	/** A connect started or ended. The status can stay the same over both. */
	attempt: [];
}

interface PendingPress {
	settle(failure?: string): void;
}

export interface HubClientOptions {
	schedule?: Schedule;
	/** Times the pings. */
	heartbeat?: Schedule;
	log?: (line: string) => void;
}

const timeout: Schedule = (run, ms) => {
	const timer = setTimeout(run, ms);
	return () => clearTimeout(timer);
};

/** One connection to the hub that comes back by itself. */
export class HubClient extends EventEmitter<HubEvents> {
	private readonly schedule: Schedule;
	private readonly heartbeat: Schedule;
	private readonly log: (line: string) => void;
	private readonly pending = new Map<number, PendingPress>();
	private pairing: Pairing | undefined;
	private socket: WebSocket | undefined;
	private cancelRetry: (() => void) | undefined;
	private current: HubStatus = "offline";
	private failures = 0;
	private lastPress = 0;

	constructor(options: HubClientOptions = {}) {
		super();
		this.schedule = options.schedule ?? timeout;
		this.heartbeat = options.heartbeat ?? timeout;
		this.log = options.log ?? (() => {});
	}

	get status(): HubStatus {
		return this.current;
	}

	get connecting(): boolean {
		return this.socket?.readyState === WebSocket.CONNECTING;
	}

	setPairing(pairing: Pairing | undefined): void {
		const same = pairing?.url === this.pairing?.url && pairing?.secret === this.pairing?.secret;
		this.pairing = pairing;
		if (same) {
			// The user can give the same text again, to try it at once.
			if (pairing && this.current === "rejected" && !this.socket) {
				this.cancelRetry?.();
				this.cancelRetry = undefined;
				this.connect(pairing);
			}
			return;
		}
		this.drop();
		this.failures = 0;
		if (pairing) this.connect(pairing);
	}

	press(key: ControlKey): Promise<void> {
		const socket = this.socket;
		if (socket?.readyState !== WebSocket.OPEN) return Promise.reject(new Error("offline"));
		if (this.pending.size >= MAX_PENDING_PRESSES) return Promise.reject(new Error("busy"));
		const press = ++this.lastPress;
		return new Promise((resolve, reject) => {
			const settle = (failure?: string) => {
				this.pending.delete(press);
				cancel();
				if (failure === undefined) resolve();
				else reject(new Error(failure));
			};
			const cancel = this.schedule(() => settle("timeout"), PRESS_TIMEOUT);
			this.pending.set(press, { settle });
			socket.send(
				JSON.stringify({
					type: "press",
					press,
					instance: key.instance === ANY_INSTANCE ? null : key.instance,
					mod_id: key.modId,
					control: key.control,
					step: key.step,
				}),
			);
		});
	}

	private connect(pairing: Pairing): void {
		const socket = new WebSocket(pairing.url, {
			headers: { Authorization: `Bearer ${pairing.secret}` },
			handshakeTimeout: HANDSHAKE_TIMEOUT,
			maxPayload: MAX_FRAME_BYTES,
		});
		this.socket = socket;
		let refusal: number | undefined;
		let cancelPing: (() => void) | undefined;
		let answered = true;
		const ping = () => {
			cancelPing = this.heartbeat(() => {
				// A hub that hangs keeps the socket open, so only the missing pong shows it.
				if (!answered) {
					socket.terminate();
					return;
				}
				answered = false;
				socket.ping();
				ping();
			}, PING_INTERVAL);
		};
		socket.on("pong", () => (answered = true));
		socket.on("open", () => {
			if (socket !== this.socket) return;
			ping();
			this.failures = 0;
			this.setStatus("connected");
		});
		socket.on("message", (data) => {
			if (socket === this.socket) this.receive(String(data));
		});
		socket.on("unexpected-response", (_request, response) => {
			refusal = response.statusCode;
			socket.terminate();
		});
		socket.on("error", (error) => this.log(`hub socket: ${error.message}`));
		socket.on("close", () => {
			cancelPing?.();
			if (socket !== this.socket) return;
			this.socket = undefined;
			this.failPending();
			this.setStatus(refusal === 403 ? "rejected" : refusal === 404 ? "outdated" : "offline");
			this.emit("attempt");
			this.retry(pairing, refusal === 403);
		});
		this.emit("attempt");
	}

	private retry(pairing: Pairing, refused: boolean): void {
		const wait = refused ? REFUSED_WAIT : RECONNECT_WAITS[Math.min(this.failures, RECONNECT_WAITS.length - 1)];
		this.failures = refused ? 0 : this.failures + 1;
		this.cancelRetry = this.schedule(() => {
			this.cancelRetry = undefined;
			this.connect(pairing);
		}, wait);
	}

	private drop(): void {
		this.cancelRetry?.();
		this.cancelRetry = undefined;
		const socket = this.socket;
		this.socket = undefined;
		socket?.terminate();
		this.failPending();
		this.setStatus("offline");
	}

	private receive(text: string): void {
		const message = parseHubMessage(text);
		switch (message?.type) {
			case "catalog":
				this.emit("catalog", message.instances);
				break;
			case "state":
				this.emit("state", message.instance, message.states);
				break;
			case "accepted":
				this.pending.get(message.press)?.settle();
				break;
			case "refused":
				this.pending.get(message.press)?.settle(message.reason);
				break;
			default:
				this.log("hub frame ignored: not a valid message");
		}
	}

	private failPending(): void {
		for (const press of [...this.pending.values()]) press.settle("closed");
	}

	private setStatus(status: HubStatus): void {
		if (status === this.current) return;
		this.current = status;
		this.emit("status", status);
	}
}
