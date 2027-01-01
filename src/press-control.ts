import type { ActionOptions } from "./base-key-action";
import { LAUNCHER_MOD } from "./control-items";
import type { LauncherStarter } from "./launcher-starter";
import type { ControlKey } from "./messages";

/** The press of one control of a mod or of the launcher. */
export async function pressControl(options: ActionOptions & { starter: LauncherStarter }, key: ControlKey): Promise<void> {
	const { store, client, starter } = options;
	if (key.modId === LAUNCHER_MOD && !store.launcherOnHub()) {
		// As the launcher does for an instance that runs: nothing.
		if (store.running(key)) return;
		await starter.start(key.control);
		return;
	}
	const match = store.match(key);
	if (match.kind !== "one") throw new Error(match.kind === "many" ? "ambiguous" : "not_found");
	if (!match.control.available) throw new Error("unavailable");
	await client.press(store.target(key));
}
