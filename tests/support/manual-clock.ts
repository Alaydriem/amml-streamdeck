import type { Schedule } from "../../src/hub-client";

/** Records every wait the client asks for, and runs one only when told. */
export class ManualClock {
	readonly waits: number[] = [];
	private pending: { ms: number; run: () => void }[] = [];

	readonly schedule: Schedule = (run, ms) => {
		const entry = { ms, run };
		this.waits.push(ms);
		this.pending.push(entry);
		return () => {
			this.pending = this.pending.filter((other) => other !== entry);
		};
	};

	get size(): number {
		return this.pending.length;
	}

	fire(): void {
		const next = this.pending.shift();
		if (!next) throw new Error("nothing is scheduled");
		next.run();
	}
}
