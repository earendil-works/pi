// The messages between a `CodemodeSandbox` run and the worker thread that holds its VM.
import type { CodemodeSave, CodemodeScope, RunLimits, RunStart, RunState, Settlement } from "../run.ts";
import type { CodemodeOutputItem } from "../types.ts";
import type { CodemodeWasmModule } from "../wasm.ts";

/** What the worker starts with: the compiled module, the limits, and the run to start, with what it reaches. */
export interface WorkerData {
	wasm: CodemodeWasmModule;
	/**
	 * One Int32: the host sets it to stop the run before it terminates the worker, also inside a long built-in call.
	 * The VM polls it; it is how the host stops a step.
	 */
	interrupt: SharedArrayBuffer;
	limits: RunLimits;
	scope: CodemodeScope;
	start: RunStart;
}

/** Requests to the worker. The host sends one only after the worker answered the previous one. */
export type HostToWorkerMessage = { type: "advance"; settled: Settlement[] } | { type: "save" };

/**
 * What the worker sends: the first state once the run started (`refused`: its snapshot did not load, and it ended),
 * each output item as the script makes it, the state after each `advance` (a result without its output, which came
 * item by item), and the answer to `save`.
 */
export type WorkerToHostMessage =
	| { type: "started"; state: RunState; refused: boolean }
	| { type: "output"; item: CodemodeOutputItem }
	| { type: "state"; state: RunState }
	| { type: "saved"; save: CodemodeSave }
	| { type: "unsaved"; message: string };
