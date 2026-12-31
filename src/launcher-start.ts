import { spawn as nodeSpawn } from "node:child_process";
import { win32 } from "node:path";
import { LAUNCH_DEFAULT, LAUNCH_PREFIX } from "./messages";

export interface Child {
	once(event: "spawn", listener: () => void): unknown;
	once(event: "error", listener: (error: Error) => void): unknown;
	unref(): void;
}

export type Spawn = (path: string, args: string[], options: { detached: true; shell: false; stdio: "ignore" }) => Child;

/** A path with a drive, so the program does not depend on a folder or a share. */
const PROGRAM = /^[a-z]:[\\/].*\.exe$/i;

/** The launcher's own program name, which is also its MSIX alias. */
const LAUNCHER_NAME = "amml-launcher-app.exe";

function launcherArgs(control: string): string[] | undefined {
	if (control === LAUNCH_DEFAULT) return ["--launch-default"];
	const name = control.startsWith(LAUNCH_PREFIX) ? control.slice(LAUNCH_PREFIX.length) : "";
	return name ? ["--launch", name] : undefined;
}

/** Starts the launcher program for one of its controls, and leaves it to run alone. */
export function startLauncher(path: string | undefined, control: string, spawn: Spawn = nodeSpawn): Promise<void> {
	const args = launcherArgs(control);
	if (!args) return Promise.reject(new Error(`no launcher control: ${control}`));
	if (path === undefined || !PROGRAM.test(path)) return Promise.reject(new Error("the launcher path is not a full path to an .exe"));
	if (win32.basename(path).toLowerCase() !== LAUNCHER_NAME) return Promise.reject(new Error("the launcher path does not name the launcher"));
	return new Promise((resolve, reject) => {
		const child = spawn(path, args, { detached: true, shell: false, stdio: "ignore" });
		child.once("error", reject);
		child.once("spawn", () => resolve());
		child.unref();
	});
}
