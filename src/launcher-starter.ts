import { startLauncher, type Spawn } from "./launcher-start";

/** In this time, a second press does not start the program again. */
const START_GUARD = 10_000;
const MAX_STARTS = 256;

/** Starts the launcher program. Share one, so that two keys cannot start the same thing twice. */
export class LauncherStarter {
	/** When the program was last started, by launcher control. */
	private readonly starts = new Map<string, number>();
	private readonly now: () => number;

	constructor(private readonly options: { launcherPath: () => string | undefined; spawn?: Spawn; now?: () => number }) {
		// Not the wall clock: it can be set back, and the guard would then hold for hours.
		this.now = options.now ?? (() => performance.now());
	}

	async start(control: string): Promise<void> {
		const now = this.now();
		for (const [started, at] of this.starts) if (now - at >= START_GUARD) this.starts.delete(started);
		if (this.starts.has(control)) return;
		if (this.starts.size >= MAX_STARTS) throw new Error("busy");
		this.starts.set(control, now);
		try {
			await startLauncher(this.options.launcherPath(), control, this.options.spawn);
		} catch (error) {
			this.starts.delete(control);
			throw error;
		}
	}
}
