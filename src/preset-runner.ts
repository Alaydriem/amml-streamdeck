import type { PresetRow } from "./control-items";
import type { ControlStore } from "./control-store";
import type { HubClient, Schedule } from "./hub-client";

/** The time of one row, for the answer of the hub and the new state together. */
export const ROW_TIMEOUT = 2000;
export const MAX_WAITING = 8;

const timeout: Schedule = (run, ms) => {
	const timer = setTimeout(run, ms);
	return () => clearTimeout(timer);
};

/**
 * Runs presets one after the other. Two at the same time would read states that
 * are about to change, and press things back.
 */
export class PresetRunner {
	private readonly schedule: Schedule;
	/** The keys whose preset runs or waits. */
	private readonly held = new Set<string>();
	/** Ends when the last preset of the line has ended. */
	private last: Promise<void> = Promise.resolve();

	constructor(
		private readonly client: HubClient,
		private readonly store: ControlStore,
		options: { schedule?: Schedule } = {},
	) {
		this.schedule = options.schedule ?? timeout;
	}

	holds(keyId: string): boolean {
		return this.held.has(keyId);
	}

	/** Sets the rows in one game. Rejects at the end if a row failed, or at once if too many wait. */
	async run(keyId: string, game: string, rows: PresetRow[]): Promise<void> {
		if (this.held.has(keyId)) return;
		// One runs, and the others wait.
		if (this.held.size > MAX_WAITING) throw new Error("busy");
		this.held.add(keyId);
		const turn = this.last.then(() => this.apply(game, rows)).finally(() => this.held.delete(keyId));
		this.last = turn.catch(() => {});
		return turn;
	}

	private async apply(game: string, rows: PresetRow[]): Promise<void> {
		let failed = 0;
		for (const row of rows) {
			if (!(await this.set(game, row))) failed += 1;
		}
		if (failed > 0) throw new Error(`${failed} of ${rows.length} rows failed`);
	}

	/** Whether the control of the row ends as the row wants it. */
	private async set(game: string, row: PresetRow): Promise<boolean> {
		const control = this.store.toggle(game, row);
		if (!control) return false;
		if (control.on === row.on) return true;
		if (!control.available) return false;
		return new Promise((resolve) => {
			const done = (right: boolean) => {
				cancel();
				this.store.off("change", check);
				resolve(right);
			};
			const check = () => {
				const now = this.store.toggle(game, row);
				// Gone with its game or with the hub: no state comes anymore.
				if (!now) done(false);
				else if (now.on === row.on) done(true);
			};
			const cancel = this.schedule(() => done(false), ROW_TIMEOUT);
			this.store.on("change", check);
			// An answer after the row has ended settles nothing.
			this.client
				.press({ instance: game, modId: row.modId, control: row.control, step: 0 })
				.catch(() => done(false));
		});
	}
}
