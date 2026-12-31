import type { AddressInfo } from "node:net";
import { WebSocketServer, type WebSocket } from "ws";

export const SECRET = "test-secret";

/** A real socket server that stands in for the hub. */
export class FakeHub {
	readonly received: unknown[] = [];
	connections = 0;
	attempts = 0;
	private server: WebSocketServer | undefined;
	private greeting: unknown[] = [];

	port = 0;

	/** Set to 403 or 503 to refuse the upgrade. */
	refuseWith: number | undefined;

	/** Set before `start` for a hub that no longer answers a ping. */
	silent = false;

	async start(greeting: unknown[] = [], port = 0): Promise<void> {
		this.greeting = greeting;
		const server = new WebSocketServer({
			host: "127.0.0.1",
			port,
			autoPong: !this.silent,
			verifyClient: (info, accept) => {
				this.attempts += 1;
				const authorized = info.req.headers.authorization === `Bearer ${SECRET}`;
				const status = this.refuseWith ?? (authorized ? undefined : 403);
				accept(status === undefined, status);
			},
		});
		server.on("connection", (socket: WebSocket) => {
			this.connections += 1;
			socket.on("message", (data) => this.received.push(JSON.parse(String(data))));
			for (const message of this.greeting) socket.send(JSON.stringify(message));
		});
		await new Promise<void>((resolve) => server.once("listening", resolve));
		this.server = server;
		this.port = (server.address() as AddressInfo).port;
	}

	send(message: unknown): void {
		const text = typeof message === "string" ? message : JSON.stringify(message);
		for (const socket of this.server?.clients ?? []) socket.send(text);
	}

	async stop(): Promise<void> {
		const server = this.server;
		if (!server) return;
		this.server = undefined;
		for (const socket of server.clients) socket.terminate();
		await new Promise<void>((resolve) => server.close(() => resolve()));
	}

	pairing(): { url: string; secret: string; launcher: string } {
		return { url: `ws://127.0.0.1:${this.port}/controls`, secret: SECRET, launcher: "C:\\launcher.exe" };
	}
}
