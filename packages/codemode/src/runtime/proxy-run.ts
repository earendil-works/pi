// The host's side of a run whose VM is elsewhere, a worker thread or a remote: the VM's last state, the output so far,
// and the results settled since the last step, which the next step takes along.
import type { CodemodeHostCall, CodemodeSave, RunState, Settlement, VmRun } from "../run.ts";
import type { CodemodeError, CodemodeOutcome, CodemodeOutputItem, CodemodeResult } from "../types.ts";
import { failed } from "./execution.ts";

/** What `WorkerRun` and `RemoteRun` share: the getters over the last state, and settling. */
export abstract class ProxyRun implements VmRun {
	refused = false;
	protected state: RunState;
	protected items: CodemodeOutputItem[];
	private settled: Settlement[] = [];

	constructor(state: RunState, output: readonly CodemodeOutputItem[]) {
		this.state = state;
		this.items = [...output];
	}

	get calls(): readonly CodemodeHostCall[] {
		return this.state.kind === "idle" ? this.state.calls : [];
	}

	get result(): CodemodeResult | undefined {
		return this.state.kind === "done" ? this.state.result : undefined;
	}

	get output(): readonly CodemodeOutputItem[] {
		return this.items;
	}

	get dropped(): readonly CodemodeHostCall[] {
		return this.state.kind === "done" ? this.state.dropped : [];
	}

	settle(id: number, outcome: CodemodeOutcome, now?: number): void {
		if (this.state.kind === "idle") this.settled.push({ id, outcome, ...(now === undefined ? {} : { now }) });
	}

	abstract advance(signal?: AbortSignal): Promise<void>;

	abstract save(): Promise<CodemodeSave>;

	/** Ends the run if it has not ended. */
	dispose(): void {
		this.end({ kind: "aborted", message: "The run was disposed" });
	}

	/** Whether the run has its outcome; a step in flight checks it again when it returns (a `dispose()` meanwhile). */
	protected get ended(): boolean {
		return this.state.kind === "done";
	}

	/** The results settled since the last step, which the next one applies. */
	protected takeSettled(): Settlement[] {
		const settled = this.settled;
		this.settled = [];
		return settled;
	}

	/** The run ends with `error`, unless it has its outcome. */
	protected end(error: CodemodeError): void {
		if (this.state.kind !== "done") this.state = { kind: "done", result: failed(error, this.items), dropped: [] };
	}
}
