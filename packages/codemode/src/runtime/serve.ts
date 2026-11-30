/**
 * The remote's side of `RemoteCodemodeSandbox` (see remote.ts): an `execute()` as a session, and a step of a run the
 * client drives. This side runs the VM, so it loads the djs module; the client never does.
 */

import { DEFAULT_INTERRUPT_BUDGET, fuelOfBudget } from "../limits.ts";
import { openRun, type RunEngine, savedRun } from "../run.ts";
import { type CodemodeWasmModule, engineModule } from "../wasm.ts";
import { errorMessage, failed } from "./execution.ts";
import { type SessionRequest, serveSession } from "./proxy-run.ts";
import {
	type CodemodeRemoteExchange,
	type CodemodeRemoteMessage,
	type CodemodeRemoteRequest,
	type CodemodeStepReply,
	type CodemodeStepRequest,
	REMOTE_PROTOCOL,
	VERSION_MISMATCH,
} from "./remote.ts";

export interface CodemodeServeOptions {
	/** The compiled djs module. Default: djs's own (`loadCodemodeWasm()`). */
	wasm?: CodemodeWasmModule | Promise<CodemodeWasmModule>;
	/**
	 * Upper bound for the CPU budget (`interruptBudget`) of one execution or step, and the budget of one that names none.
	 * Default 100000, about 2 s of computing.
	 */
	maxInterruptBudget?: number;
	/** Upper bound for a request's VM memory, and the limit when a request names none. */
	maxMemoryLimitBytes?: number;
}

/** Output buffered on the remote before it is sent without waiting for a call. */
const FLUSH_ITEMS = 1_000;
const FLUSH_CHARS = 1 << 20;

/**
 * Remote side of an `execute()` (see {@link CodemodeRemoteRequest}): runs the script's VM here as a session with the
 * client, through `exchange`. Resolves once the client stopped the session, which it does when the script ended.
 */
export async function serveCodemodeRemote(
	request: CodemodeRemoteRequest,
	exchange: CodemodeRemoteExchange,
	options: CodemodeServeOptions,
): Promise<void> {
	checkProtocol(request);
	const stopped = Promise.withResolvers<void>();
	let stopping = false;
	const stop = () => {
		stopping = true;
		stopped.resolve();
	};
	let buffered: CodemodeRemoteMessage[] = [];
	let bufferedChars = 0;
	let handle: (request: SessionRequest) => void = () => {};
	const send = (messages: CodemodeRemoteMessage[]) => {
		buffered = [];
		bufferedChars = 0;
		exchange(messages).then(
			(reply) => {
				if (reply?.type === "stop") stop();
				else if (reply !== null) handle(reply);
			},
			() => stop(),
		);
	};
	// A script that prints while it computes sends its output on, so that the client has it and a state stays small.
	const post = (message: CodemodeRemoteMessage) => {
		if (message.type !== "output") send([...buffered, message]);
		else {
			buffered.push(message);
			bufferedChars += message.item.type === "text" ? message.item.text.length : message.item.data.length;
			if (buffered.length >= FLUSH_ITEMS || bufferedChars >= FLUSH_CHARS) send(buffered);
		}
	};
	const engine = { ...(await engineOf(request, options)), interrupt: () => stopping };
	const run = openRun(engine, request.scope, request.start, (item) => post({ type: "output", item }));
	try {
		handle = serveSession(run, post);
		await stopped.promise;
	} finally {
		run.dispose();
	}
}

/**
 * Remote side of a step (see {@link CodemodeStepRequest}): starts or loads the run here, applies the settled results,
 * runs it until it waits again or ends, and saves it. Keeps nothing.
 */
export async function serveCodemodeStep(
	request: CodemodeStepRequest,
	options: CodemodeServeOptions,
): Promise<CodemodeStepReply> {
	checkProtocol(request);
	const run = openRun(await engineOf(request, options), request.scope, request.start);
	try {
		if (run.refused) {
			const { result } = run;
			return { kind: "refused", message: result !== undefined && !result.ok ? result.error.message : "refused" };
		}
		for (const { id, outcome, now } of request.settled) run.settle(id, outcome, now);
		await run.advance();
		if (run.result !== undefined) return { kind: "done", result: run.result, dropped: run.dropped };
		try {
			return { kind: "idle", save: await run.save() };
		} catch (error) {
			const message = `The script holds a value a saved run cannot keep, which a remote sandbox needs between steps: ${errorMessage(error)}`;
			return { kind: "done", result: failed({ kind: "sandbox", message }, run.output), dropped: run.calls };
		}
	} finally {
		run.dispose();
	}
}

/**
 * The engine of an execution or step here: the run's CPU budget, but no more than one execution or step may use here
 * (a timeout names the one that ran out), and the memory the request asks for, but no more than the remote allows.
 */
async function engineOf({ start, limits }: CodemodeRemoteRequest, options: CodemodeServeOptions): Promise<RunEngine> {
	const { maxInterruptBudget, maxMemoryLimitBytes } = options;
	const stepFuel = fuelOfBudget(maxInterruptBudget ?? DEFAULT_INTERRUPT_BUDGET);
	const used = start.kind === "resume" ? savedRun(start.saved).fuelUsed : 0;
	const budget = limits.fuel ?? Number.POSITIVE_INFINITY;
	const requested = limits.memoryLimitBytes;
	const memoryLimitBytes =
		requested === undefined
			? maxMemoryLimitBytes
			: Math.min(requested, maxMemoryLimitBytes ?? Number.POSITIVE_INFINITY);
	return {
		module: await engineModule(options.wasm),
		fuel: Math.min(budget, used + stepFuel),
		...(used + stepFuel < budget ? { budget: stepFuel } : {}),
		...(memoryLimitBytes === undefined ? {} : { memoryLimitBytes }),
	};
}

/** Refuses a request of another protocol version: a client deployed from another version than this remote. */
function checkProtocol(request: CodemodeRemoteRequest): void {
	// Trust boundary: the client's request, as the transport delivered it.
	if ((request as { protocol?: unknown }).protocol !== REMOTE_PROTOCOL) throw new Error(VERSION_MISMATCH);
}
