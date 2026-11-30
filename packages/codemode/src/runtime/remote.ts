/**
 * Runs the VM in another isolate, reached over an RPC boundary such as a Cloudflare Durable Object stub, while tools
 * keep running in the caller.
 *
 * Problem: on Cloudflare the clock does not move while code runs, so a VM on the calling thread cannot yield on time
 * and blocks that thread while the script computes. In a Durable Object that serves an agent session, a CPU-heavy
 * script would stall every other request to the session (including the user's abort) for seconds. Measured on
 * Cloudflare (October 2026), a script that computed for 10 seconds delayed the session's other requests by 10 seconds
 * when it ran in the session object or in a Dynamic Worker, but by about 50 ms when it ran in a Durable Object of a
 * separately deployed Worker.
 *
 * Solution: the caller keeps the host role (`RemoteCodemodeSandbox`: tools, call records, deadline, abort) and the
 * remote only runs the VM (`serveCodemodeRemote` and `serveCodemodeStep`, behind `CodemodeSandboxDurableObject` in
 * `@earendil-works/pi-codemode/cloudflare`; any other transport, a Web Worker's messages say, works the same).
 *
 * `execute()` takes one RPC, `remote.execute(request, exchange)`: the remote runs the VM for the whole script and calls
 * back through `exchange` with each call the script makes, and with its output, which rides along with the next call
 * or goes on its own once 1,000 items or 1 MiB piled up. Each exchange carries at most one call, so concurrent calls are
 * concurrent RPCs. When the client finishes first (deadline, abort, `close()`), it answers every pending and later
 * exchange with `{ type: "stop" }`, and the remote stops the VM there; a script that computes without calling a tool
 * runs until its CPU budget is used up.
 *
 * Runs the host drives (`begin()`, `resume()`) take one stateless RPC per step instead, `remote.step()`, so that nothing
 * stays alive on the remote while tools run or the script is parked (a Durable Object is billed for wall-clock time
 * while active). A step carries the script (its code, or its saved run), the results settled since the last step, and
 * the CPU budget; the remote starts or loads the run, applies the results, runs it until it waits again or ends, saves
 * it, and replies with the saved run (which lists its calls), or the outcome. `save()` returns the last step's saved run
 * without an RPC, and `resume()` starts idle on the calls its saved run lists, also without one. A step whose snapshot
 * the remote's djs refuses (it was redeployed with a newer one, also in the middle of a run) is sent again with the
 * run's deliveries: the host's (`resume()`'s `rerun`) and those of the steps since.
 *
 * A failed RPC ends the execution or run with `kind: "sandbox"`.
 */
import { engineModule, interruptBudgetMs } from "../deprecated.ts";
import { DEFAULT_INLINE_CPU_BUDGET_MS, fuelOfMs } from "../limits.ts";
import {
	type CodemodeDelivery,
	type CodemodeDrivenRun,
	type CodemodeHostCall,
	type CodemodeSave,
	type CodemodeScope,
	newOrigin,
	openRun,
	type RunEnded,
	type RunLimits,
	type RunStart,
	type Settlement,
	savedRun,
	type VmRun,
} from "../run.ts";
import type {
	CodemodeError,
	CodemodeOutcome,
	CodemodeOutputItem,
	CodemodeResult,
	CodemodeSandboxBaseOptions,
} from "../types.ts";
import type { CodemodeWasmModule } from "../wasm.ts";
import { CodemodeSandboxBase, drive, errorMessage, failed, type OpenOptions, type VmHost } from "./execution.ts";
import { ProxyRun } from "./proxy-run.ts";

/** One `execute()` on the remote: the script and what it reaches, and the CPU budget. Pass it through unchanged. */
export interface CodemodeRemoteRequest {
	job: { code: string; scope: CodemodeScope; memoryLimitBytes: number | undefined };
	/** The CPU budget, as fuel; the remote lowers it to its own bound. */
	fuel?: number;
}

/**
 * What the remote sends the client: output, a call, a call the script dropped, or the outcome (`done`, without the
 * output, which came before it). Pass it through unchanged.
 */
export type CodemodeRemoteMessage =
	| { type: "output"; items: CodemodeOutputItem[] }
	| { type: "call"; call: CodemodeHostCall }
	| { type: "dropped"; call: CodemodeHostCall }
	| { type: "done"; result: CodemodeResult };

/**
 * The client's answer to an exchange: the outcome of the call the exchange carried, `null` when it carried none, or
 * `stop` once the client no longer wants the execution. Pass it through unchanged.
 */
export type CodemodeRemoteReply = { type: "result"; id: number; outcome: CodemodeOutcome } | { type: "stop" } | null;

/** The client's side of an execution on the remote, which the remote calls with its messages. */
export type CodemodeRemoteExchange = (messages: CodemodeRemoteMessage[]) => Promise<CodemodeRemoteReply>;

/**
 * One step of a run the client drives, from `RemoteCodemodeSandbox` to `serveCodemodeStep()`. Opaque: pass it through
 * unchanged; its contents are not part of the API. It holds what the remote starts or loads, the results settled
 * since the last step, and the limits (the run's CPU budget across its steps; the remote lowers what one step may use).
 */
export interface CodemodeStepRequest {
	start: RunStart;
	scope: CodemodeScope;
	settled: Settlement[];
	limits: RunLimits;
}

/**
 * What a step leaves, from `serveCodemodeStep()` back to `RemoteCodemodeSandbox`. Opaque: pass it through unchanged;
 * its contents are not part of the API. It holds the run saved and waiting on calls, with the results it applied in
 * the step; or its outcome; or `refused`, when the remote's djs does not load the snapshot and no deliveries came with
 * it.
 */
export type CodemodeStepReply = { kind: "idle"; save: CodemodeSave } | RunEnded | { kind: "refused"; message: string };

/**
 * The remote end, usually a Durable Object stub for `CodemodeSandboxDurableObject`. Anything with these methods works,
 * for example an object that posts them to a Web Worker that calls `serveCodemodeRemote()` and `serveCodemodeStep()`.
 */
export interface CodemodeRemote {
	/** One `execute()`, with the client answering the script's calls through `exchange`. */
	execute(request: CodemodeRemoteRequest, exchange: CodemodeRemoteExchange): Promise<void>;
	/** One step of a run the client drives (`begin()`, `resume()`); those runs need it. */
	step?(request: CodemodeStepRequest): Promise<CodemodeStepReply>;
}

export interface RemoteCodemodeSandboxOptions extends CodemodeSandboxBaseOptions {
	/**
	 * Returns the remote, called once per execution and once per step. For a Durable Object, pick the instance here,
	 * for example `() => env.CODEMODE_SANDBOX.getByName(sessionId)`.
	 */
	remote: () => CodemodeRemote;
}

export interface CodemodeServeOptions {
	wasm: CodemodeWasmModule | Promise<CodemodeWasmModule>;
	/**
	 * Upper bound for the CPU budget of one execution or step, in ms of computing, and the budget of one that names
	 * none. Default 2000.
	 */
	maxCpuBudgetMs?: number;
	/** @deprecated Use `maxCpuBudgetMs`. The bound in QuickJS's interrupt polls: 100000 of them are 2000 ms. */
	maxInterruptBudget?: number;
	/** Upper bound for a request's VM memory, and the limit when a request names none. */
	maxMemoryLimitBytes?: number;
}

/**
 * Runs each script's VM on a remote, usually a Cloudflare Durable Object deployed with `CodemodeSandboxDurableObject`,
 * while tools run here. Same API and results as the other sandboxes. Differences: a script that computes without
 * calling a tool is limited by the remote's CPU budget rather than `timeoutMs`; after a deadline or abort the remote VM
 * computes on until it next calls a tool or uses up that budget; and a run the host drives is saved after each step,
 * so one that holds a value a snapshot cannot write (a `WeakRef`) fails there.
 */
export class RemoteCodemodeSandbox extends CodemodeSandboxBase {
	private readonly remote: () => CodemodeRemote;

	constructor(options: RemoteCodemodeSandboxOptions) {
		super(options);
		this.remote = options.remote;
	}

	/** A run whose steps run on the remote; it starts with no RPC, idle on the calls a saved run lists. */
	protected async open(scope: CodemodeScope, start: RunStart, { deliveries }: OpenOptions): Promise<VmRun> {
		const step: Stepper = (from, settled) => {
			const remote = this.remote();
			if (remote.step === undefined) throw new Error("The remote does not run steps: deploy this version on it");
			return remote.step({ start: from, scope, settled, limits: this.limits });
		};
		// Each step saves the run: one begun here needs an origin.
		const first = start.kind === "begin" ? { ...start, origin: start.origin ?? newOrigin() } : start;
		return new RemoteRun(step, first, deliveries);
	}

	protected async engineName(): Promise<string> {
		return "djs (remote)";
	}

	/** Runs the script's VM on the remote `remote()` picks for the whole execution, answering its calls here. */
	protected runScript(code: string, scope: CodemodeScope, host: VmHost): Promise<CodemodeResult> {
		return new Promise<CodemodeResult>((resolve) => {
			const output: CodemodeOutputItem[] = [];
			let settled = false;
			const waiting = new Set<(reply: CodemodeRemoteReply) => void>();
			const finish = (result: CodemodeResult) => {
				if (settled) return;
				settled = true;
				for (const reply of waiting) reply({ type: "stop" });
				waiting.clear();
				resolve(result);
			};
			host.signal.addEventListener("abort", () => finish(failed(host.signal.reason as CodemodeError, output)), {
				once: true,
			});
			const exchange: CodemodeRemoteExchange = (messages) =>
				new Promise<CodemodeRemoteReply>((reply) => {
					// Trust boundary: the remote's messages, as the transport delivered them.
					if (settled || !Array.isArray(messages)) {
						reply({ type: "stop" });
						return;
					}
					let call: CodemodeHostCall | undefined;
					for (const message of messages) {
						if (message.type === "output") output.push(...message.items);
						else if (message.type === "call") call = message.call;
						else if (message.type === "dropped") host.dropped(message.call);
						else if (message.type === "done") finish({ ...message.result, output });
					}
					if (call === undefined || settled) {
						reply(settled ? { type: "stop" } : null);
						return;
					}
					const id = call.id;
					waiting.add(reply);
					void host.call(call).then((outcome) => {
						if (waiting.delete(reply)) reply({ type: "result", id, outcome });
					});
				});
			const { memoryLimitBytes, fuel } = this.limits;
			const job = { code, scope, memoryLimitBytes };
			// Left out without a budget: a JSON transport would turn Infinity into null.
			const request: CodemodeRemoteRequest = fuel === undefined ? { job } : { job, fuel };
			Promise.resolve()
				.then(() => this.remote().execute(request, exchange))
				.then(
					() =>
						finish(
							failed({ kind: "sandbox", message: "Remote sandbox returned before the script settled" }, output),
						),
					(error: unknown) =>
						finish(failed({ kind: "sandbox", message: `Remote sandbox failed: ${errorMessage(error)}` }, output)),
				);
		});
	}
}

/** Output buffered on the remote before it is sent without waiting for a call. */
const FLUSH_ITEMS = 1_000;
const FLUSH_CHARS = 1 << 20;

/**
 * Remote side of an `execute()` (see {@link CodemodeRemoteRequest}): runs the script's VM here and forwards its calls
 * and output through `exchange`. Resolves once the VM has stopped and the outcome is delivered, or the client asked to
 * stop. Never rejects.
 */
export async function serveCodemodeRemote(
	request: CodemodeRemoteRequest,
	exchange: CodemodeRemoteExchange,
	options: CodemodeServeOptions,
): Promise<void> {
	const maxFuel = maxFuelOf(options);
	const memoryLimitBytes = capped(request.job.memoryLimitBytes, options.maxMemoryLimitBytes);
	const stop = new AbortController();
	const stopped = (reply: CodemodeRemoteReply) => {
		if (reply?.type === "stop") stop.abort({ kind: "aborted", message: "The client stopped the execution" });
	};
	let buffered: CodemodeOutputItem[] = [];
	let bufferedChars = 0;
	const dropped: CodemodeRemoteMessage[] = [];
	const unsent = (): CodemodeRemoteMessage[] => {
		const items = buffered;
		buffered = [];
		bufferedChars = 0;
		return [...(items.length === 0 ? [] : [{ type: "output", items } as const]), ...dropped.splice(0)];
	};
	// A script that prints while it computes sends its output on, so that the client has it and `done` stays small.
	const observe = (item: CodemodeOutputItem) => {
		buffered.push(item);
		bufferedChars += item.type === "text" ? item.text.length : item.data.length;
		if (buffered.length >= FLUSH_ITEMS || bufferedChars >= FLUSH_CHARS) {
			exchange(unsent()).then(stopped, () => stopped({ type: "stop" }));
		}
	};
	let vm: CodemodeDrivenRun | undefined;
	let result: CodemodeResult;
	try {
		const engine = {
			module: await engineModule(options.wasm),
			fuel: Math.min(request.fuel ?? maxFuel, maxFuel),
			...(memoryLimitBytes === undefined ? {} : { memoryLimitBytes }),
		};
		vm = openRun(engine, request.job.scope, { kind: "begin", code: request.job.code }, observe);
		const host: VmHost = {
			signal: stop.signal,
			call: async (call) => {
				const reply = await exchange([...unsent(), { type: "call", call }]).catch(
					() => ({ type: "stop" }) as const,
				);
				if (reply?.type === "result") return reply.outcome;
				stopped({ type: "stop" });
				return { ok: false, message: "The client stopped the execution" };
			},
			dropped: (call) => void dropped.push({ type: "dropped", call }),
		};
		result = await drive(vm, host);
	} catch (error) {
		result = failed({ kind: "sandbox", message: errorMessage(error) }, []);
	} finally {
		vm?.dispose();
	}
	if (!stop.signal.aborted) {
		await exchange([...unsent(), { type: "done", result: { ...result, output: [] } }]).catch(() => null);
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
	const { start, scope, limits } = request;
	const used = start.kind === "resume" ? savedRun(start.saved).fuelUsed : 0;
	const budget = limits.fuel ?? Number.POSITIVE_INFINITY;
	const stepFuel = maxFuelOf(options);
	const memoryLimitBytes = capped(limits.memoryLimitBytes, options.maxMemoryLimitBytes);
	const engine = {
		module: await engineModule(options.wasm),
		// The run's budget, but no more than one step may use here; a timeout names the one that ran out.
		fuel: Math.min(budget, used + stepFuel),
		...(used + stepFuel < budget ? { budget: stepFuel } : {}),
		...(memoryLimitBytes === undefined ? {} : { memoryLimitBytes }),
	};
	const run = openRun(engine, scope, start);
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

/** The fuel one execution or step may use on the remote. */
function maxFuelOf(options: CodemodeServeOptions): number {
	const { maxCpuBudgetMs, maxInterruptBudget } = options;
	const ms =
		maxCpuBudgetMs ??
		(maxInterruptBudget === undefined
			? DEFAULT_INLINE_CPU_BUDGET_MS
			: interruptBudgetMs(maxInterruptBudget, "maxInterruptBudget", "maxCpuBudgetMs"));
	return fuelOfMs(ms);
}

/** A requested limit, lowered to the remote's. */
function capped(requested: number | undefined, max: number | undefined): number | undefined {
	return requested === undefined ? max : max === undefined ? requested : Math.min(requested, max);
}

/** Runs one step on the remote: from `start`, with `settled` applied. */
type Stepper = (start: RunStart, settled: Settlement[]) => Promise<CodemodeStepReply>;

/** A run the client drives whose steps run on a remote: its state is the last step's saved run. */
class RemoteRun extends ProxyRun {
	/** What the next step starts from: the script, or the last step's saved run. */
	private start: RunStart;
	private readonly step: Stepper;
	/** Deliveries of the steps since the last `save()`. */
	private unsaved: CodemodeDelivery[] = [];
	/** Deliveries of every step of this run. */
	private readonly since: CodemodeDelivery[] = [];
	/** Every delivery of the run so far, for a step whose snapshot is refused; none when a resume's host gave none. */
	private readonly rerun: (() => Promise<CodemodeDelivery[]>) | undefined;

	constructor(step: Stepper, start: RunStart, deliveries: (() => Promise<readonly CodemodeDelivery[]>) | undefined) {
		const saved = start.kind === "resume" ? savedRun(start.saved) : undefined;
		super({ kind: "idle", calls: saved?.calls ?? [] }, saved?.output ?? []);
		this.step = step;
		this.start = start;
		// The host's deliveries hold every save up to the latest: only the steps not saved yet come on top.
		if (start.kind === "begin") this.rerun = async () => [...this.since];
		else if (deliveries !== undefined) this.rerun = async () => [...(await deliveries()), ...this.unsaved];
	}

	/** One step on the remote. A step in flight cannot be stopped: its CPU budget bounds it; `signal` stops the next. */
	async advance(signal?: AbortSignal): Promise<void> {
		if (this.ended) return;
		signal?.throwIfAborted();
		const { start } = this;
		const settled = this.takeSettled();
		try {
			let reply = await this.step(start, settled);
			if (reply.kind === "refused" && start.kind === "resume" && this.rerun !== undefined) {
				reply = await this.step({ ...start, rerun: await this.rerun() }, settled);
			}
			// Disposed while the step ran: the run has ended already.
			if (this.ended) return;
			switch (reply.kind) {
				case "refused":
					this.end({ kind: "sandbox", message: reply.message });
					break;
				case "idle": {
					const { saved, deliveries } = reply.save;
					this.unsaved.push(...deliveries);
					this.since.push(...deliveries);
					this.start = { kind: "resume", saved };
					this.state = { kind: "idle", calls: savedRun(saved).calls };
					this.items = savedRun(saved).output;
					break;
				}
				case "done":
					this.state = reply;
					this.items = reply.result.output;
			}
		} catch (error) {
			this.end({ kind: "sandbox", message: `Remote sandbox failed: ${errorMessage(error)}` });
		}
		signal?.throwIfAborted();
	}

	async save(): Promise<CodemodeSave> {
		if (this.state.kind !== "idle" || this.start.kind !== "resume") {
			throw new Error("The script has not started or has ended");
		}
		const deliveries = this.unsaved;
		this.unsaved = [];
		return { saved: this.start.saved, deliveries };
	}
}
