import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import type { Spawn } from "../src/launcher-start";
import { LauncherStarter } from "../src/launcher-starter";

const EXE = "C:\\AMML\\amml-launcher-app.exe";

function starter() {
	const fake = { time: 1000, fails: false, spawned: [] as unknown[][] };
	const spawn: Spawn = (path, args) => {
		fake.spawned.push([path, args]);
		const child = Object.assign(new EventEmitter(), { unref: () => {} });
		queueMicrotask(() => (fake.fails ? child.emit("error", new Error("ENOENT")) : child.emit("spawn")));
		return child;
	};
	const launcher = new LauncherStarter({ launcherPath: () => EXE, spawn, now: () => fake.time });
	return { fake, launcher };
}

describe("LauncherStarter", () => {
	it("two_users_of_one_starter_start_an_instance_once", async () => {
		const { fake, launcher } = starter();
		await launcher.start("launch:a");
		fake.time += 9999;
		await launcher.start("launch:a");
		expect(fake.spawned).toEqual([[EXE, ["--launch", "a"]]]);
		fake.time += 1;
		await launcher.start("launch:a");
		expect(fake.spawned.length).toBe(2);
	});

	it("a_failed_start_does_not_hold_the_next_one", async () => {
		const { fake, launcher } = starter();
		fake.fails = true;
		await expect(launcher.start("launch:a")).rejects.toThrow("ENOENT");
		fake.fails = false;
		await launcher.start("launch:a");
		expect(fake.spawned.length).toBe(2);
	});
});
