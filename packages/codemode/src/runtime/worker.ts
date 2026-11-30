/**
 * Worker thread entry: holds the djs VM of one `CodemodeSandbox` run. It begins or loads the run from `workerData`,
 * then serves it as a session (`proxy-run.ts`): steps it and saves it as the host asks. Output goes to the host item by
 * item, so the host has it also when it terminates the worker in the middle of a step. The host stops a step through
 * the shared interrupt flag, which the VM polls.
 *
 * Importing this module starts the worker. Hosts that bundle their code (for example a Bun compiled executable) add a
 * file that imports `@earendil-works/pi-codemode/worker` as a separate entrypoint and pass its URL or embedded-module
 * string specifier as `workerUrl`.
 */
import { parentPort, workerData } from "node:worker_threads";
import { type CodemodeScope, openRun, type RunLimits, type RunStart } from "../run.ts";
import type { CodemodeWasmModule } from "../wasm.ts";
import { type SessionMessage, serveSession } from "./proxy-run.ts";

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

const port = parentPort;
if (port) {
	const data = workerData as WorkerData;
	const post = (message: SessionMessage) => port.postMessage(message);
	const interrupt = new Int32Array(data.interrupt);
	const engine = { module: data.wasm, interrupt: () => Atomics.load(interrupt, 0) !== 0, ...data.limits };
	port.on(
		"message",
		serveSession(
			openRun(engine, data.scope, data.start, (item) => post({ type: "output", item })),
			post,
		),
	);
}
