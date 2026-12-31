export interface Pairing {
	url: string;
	secret: string;
	/** Full path of the launcher program. */
	launcher: string;
}

const LOOPBACK = new Set(["127.0.0.1", "localhost", "[::1]"]);

/** The secret goes into an HTTP header, so it must be visible ASCII. */
const SECRET = /^[\x21-\x7e]+$/;

function isLoopbackSocket(text: string): boolean {
	try {
		const url = new URL(text);
		return url.protocol === "ws:" && LOOPBACK.has(url.hostname) && !url.username && !url.password && !text.includes("#");
	} catch {
		return false;
	}
}

/** Reads the pairing text of the launcher. The secret is only ever sent to this machine. */
export function parsePairing(text: unknown): Pairing | undefined {
	if (typeof text !== "string") return undefined;
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch {
		return undefined;
	}
	if (typeof value !== "object" || value === null) return undefined;
	const { url, secret, launcher } = value as Record<string, unknown>;
	if (typeof url !== "string" || !isLoopbackSocket(url)) return undefined;
	if (typeof secret !== "string" || !SECRET.test(secret)) return undefined;
	if (typeof launcher !== "string" || launcher === "") return undefined;
	return { url, secret, launcher };
}
