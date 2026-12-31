import { EventEmitter } from "node:events";
import { describe, expect, it } from "vitest";
import { startLauncher, type Spawn } from "../src/launcher-start";

const EXE = "C:\\Program Files\\AMML\\amml-launcher-app.exe";

function recorder(failure?: Error) {
	const calls: unknown[][] = [];
	const spawn: Spawn = (path, args, options) => {
		calls.push([path, args, options]);
		const child = Object.assign(new EventEmitter(), { unref: () => {} });
		queueMicrotask(() => (failure ? child.emit("error", failure) : child.emit("spawn")));
		return child;
	};
	return { calls, spawn };
}

const DETACHED = { detached: true, shell: false, stdio: "ignore" };

describe("startLauncher", () => {
	it("passes the instance name as one argument, without a shell", async () => {
		const { calls, spawn } = recorder();
		await startLauncher(EXE, "launch:My World", spawn);
		await startLauncher(EXE, "launch_default", spawn);
		expect(calls).toEqual([
			[EXE, ["--launch", "My World"], DETACHED],
			[EXE, ["--launch-default"], DETACHED],
		]);
	});

	it("refuses a path that is not a full path to an .exe, and an unknown control", async () => {
		const { calls, spawn } = recorder();
		for (const path of [undefined, "amml.exe", "\\amml.exe", "C:amml.exe", "\\\\server\\share\\amml.exe", "C:\\amml.bat", "C:\\amml.exe.lnk"]) {
			await expect(startLauncher(path, "launch_default", spawn)).rejects.toThrow();
		}
		await expect(startLauncher(EXE, "launch:", spawn)).rejects.toThrow();
		await expect(startLauncher(EXE, "record", spawn)).rejects.toThrow();
		expect(calls).toEqual([]);
	});

	it("starts only a program with the name of the launcher", async () => {
		const { calls, spawn } = recorder();
		for (const path of ["C:\\Windows\\System32\\cmd.exe", "C:\\AMML\\x-amml-launcher-app.exe", "C:\\amml-launcher-app.exe\\evil.exe"]) {
			await expect(startLauncher(path, "launch_default", spawn)).rejects.toThrow();
		}
		expect(calls).toEqual([]);
		const alias = "C:/Users/me/AppData/Local/Microsoft/WindowsApps/AMML-Launcher-App.exe";
		await startLauncher(alias, "launch_default", spawn);
		expect(calls).toEqual([[alias, ["--launch-default"], DETACHED]]);
	});

	it("fails when the program does not start", async () => {
		const { spawn } = recorder(new Error("ENOENT"));
		await expect(startLauncher(EXE, "launch_default", spawn)).rejects.toThrow("ENOENT");
	});
});
