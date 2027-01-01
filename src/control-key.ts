/** What the actions whose key stands for one control have in common. */

import type { ResolvedControl } from "./control-store";
import type { CachedIcon } from "./icon-cache";
import { controlId, type ControlKey } from "./messages";

/**
 * What a key shows when `count` instances have its control. They run, so the key
 * is not offline, but it cannot tell which one to show.
 */
export function crowdedControl(key: ControlKey, cached: CachedIcon | undefined, count: number): ResolvedControl | undefined {
	return cached && { ...cached, instance: key.instance, on: false, available: false, text: `${count} running` };
}

/** Whether a change of these controls changes the key. A key with no control never does. */
export function watchesControl(key: ControlKey | undefined, ids: Set<string>): boolean {
	return key !== undefined && ids.has(controlId(key.modId, key.control));
}
