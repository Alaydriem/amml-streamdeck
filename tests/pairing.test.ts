import { describe, expect, it } from "vitest";
import { parsePairing } from "../src/pairing";

const text = (url: string, extra: object = {}) =>
	JSON.stringify({ url, secret: "abc", launcher: "C:\\Apps\\launcher.exe", ...extra });

describe("parsePairing", () => {
	it("reads the pairing text the launcher copies", () => {
		expect(parsePairing(`  ${text("ws://127.0.0.1:28250/controls")}\n`)).toEqual({
			url: "ws://127.0.0.1:28250/controls",
			secret: "abc",
			launcher: "C:\\Apps\\launcher.exe",
		});
	});

	it("a_bad_pairing_text_is_undefined", () => {
		const bad = [
			undefined,
			"",
			"not json",
			"null",
			"[]",
			JSON.stringify({ url: "ws://127.0.0.1:28250/controls" }),
			text("ws://127.0.0.1:28250/controls", { secret: "" }),
			text("ws://127.0.0.1:28250/controls", { secret: "a\r\nb" }),
			text("ws://127.0.0.1:28250/controls", { launcher: 5 }),
			text("wss://127.0.0.1:28250/controls"),
			text("http://127.0.0.1:28250/controls"),
			text("ws://192.168.1.10:28250/controls"),
			text("ws://127.0.0.1.example.com/controls"),
			text("ws://example.com@evil.test/controls"),
			text("ws://user:pw@127.0.0.1:28250/controls"),
		];
		for (const value of bad) expect(parsePairing(value), String(value)).toBeUndefined();
	});

	it("accepts the other loopback names", () => {
		expect(parsePairing(text("ws://localhost:1/controls"))).toBeDefined();
		expect(parsePairing(text("ws://[::1]:1/controls"))).toBeDefined();
	});
});
