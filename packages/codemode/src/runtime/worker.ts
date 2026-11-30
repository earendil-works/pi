/**
 * Worker thread entry: holds the djs VM of one `CodemodeSandbox` run. It begins or loads the run from `workerData`,
 * then steps it and saves it as the host asks (`worker-protocol.ts`). Output goes to the host item by item, so the
 * host has it also when it terminates the worker in the middle of a step. The host stops a step through the shared
 * interrupt flag, which the VM polls.
 *
 * Importing this module starts the worker. Hosts that bundle their code (for example a Bun compiled executable) add a
 * file that imports `@earendil-works/pi-codemode/worker` as a separate entrypoint and pass its URL or embedded-module
 * string specifier as `workerUrl`.
 */
import { parentPort, workerData } from "node:worker_threads";
import { openRun, type RunState, type VmRun } from "../run.ts";
import type { HostToWorkerMessage, WorkerData, WorkerToHostMessage } from "./worker-protocol.ts";

if (parentPort) serve(workerData as WorkerData, (message) => parentPort!.postMessage(message));

function serve(data: WorkerData, post: (message: WorkerToHostMessage) => void): void {
	const interrupt = new Int32Array(data.interrupt);
	const engine = { module: data.wasm, interrupt: () => Atomics.load(interrupt, 0) !== 0, ...data.limits };
	const run = openRun(engine, data.scope, data.start, (item) => post({ type: "output", item }));
	parentPort!.on("message", (message: HostToWorkerMessage) => {
		if (message.type === "save") {
			run.save().then(
				(save) => post({ type: "saved", save }),
				(error: unknown) =>
					post({ type: "unsaved", message: error instanceof Error ? error.message : String(error) }),
			);
			return;
		}
		for (const { id, outcome, now } of message.settled) run.settle(id, outcome, now);
		// Without a signal a step never rejects: an interrupted one ends the run, and the host, which has terminated
		// this worker, ignores its state.
		void run.advance().then(() => post({ type: "state", state: stateOf(run) }));
	});
	post({ type: "started", state: stateOf(run), refused: run.refused });
}

/** The run's state for the host; the output went item by item, so the result carries none. */
function stateOf(run: VmRun): RunState {
	if (run.result === undefined) return { kind: "idle", calls: run.calls };
	return { kind: "done", result: { ...run.result, output: [] }, dropped: run.dropped };
}
