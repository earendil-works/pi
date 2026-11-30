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
 * remote only runs the VM (`serveCodemodeRemote` and `serveCodemodeStep` in serve.ts, behind
 * `CodemodeSandboxDurableObject` in `@earendil-works/pi-codemode/cloudflare`; any other transport, a Web Worker's
 * messages say, works the same). This file is the client: it never loads the djs module.
 *
 * `execute()` takes one RPC, `remote.execute(request, exchange)`, which holds a session (`proxy-run.ts`, the protocol of
 * a worker thread too) for the whole script: the remote sends the run's state through `exchange`, and the reply is
 * the client's next request (a step with the results settled meanwhile, or `{ type: "stop" }`). Output rides along
 * with the next state, or goes on its own once 1,000 items or 1 MiB piled up. When the client finishes first
 * (deadline, abort, `close()`), it answers the pending and every later exchange with `stop`, and the remote stops the
 * VM there; a script that computes runs until its CPU budget is used up.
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
import {
	type CodemodeDelivery,
	type CodemodeSave,
	type CodemodeScope,
	type RunEnded,
	type RunLimits,
	type RunStart,
	type Settlement,
	savedRun,
	type VmRun,
} from "../run.ts";
import type { CodemodeSandboxBaseOptions } from "../types.ts";
import { CodemodeSandboxBase, errorMessage, type OpenOptions } from "./execution.ts";
import { ProxyRun, type SessionMessage, type SessionRequest, SessionRun, startedSession } from "./proxy-run.ts";

/**
 * The version of the requests and messages between a client and its remote. Each side refuses another, so a client and
 * a remote deployed from different versions fail with {@link VERSION_MISMATCH} instead of a garbled run.
 */
export const REMOTE_PROTOCOL = 1;

/** Why a client or a remote refused the other's request, messages, or reply. */
export const VERSION_MISMATCH =
	"The client and the remote run different pi-codemode versions: deploy both from the same version";

/**
 * One `execute()` on the remote, or the start of a step: the script or saved run, what it reaches, and its limits (the
 * remote lowers them to its own). Opaque: pass it through unchanged; its contents are not part of the API.
 */
export interface CodemodeRemoteRequest {
	protocol: number;
	start: RunStart;
	scope: CodemodeScope;
	limits: RunLimits;
}

/** What the remote sends the client in an `execute()`: the run's state and output. Opaque: pass it through unchanged. */
export type CodemodeRemoteMessage = SessionMessage;

/**
 * The client's answer to an exchange: its next request, `null` for output alone, or `stop` once the client no longer
 * wants the execution. Opaque except for `stop`: pass it through unchanged.
 */
export type CodemodeRemoteReply = SessionRequest | { type: "stop" } | null;

/** The client's side of an execution on the remote, which the remote calls with its messages. */
export type CodemodeRemoteExchange = (messages: CodemodeRemoteMessage[]) => Promise<CodemodeRemoteReply>;

/**
 * One step of a run the client drives, from `RemoteCodemodeSandbox` to `serveCodemodeStep()`. Opaque: pass it through
 * unchanged; its contents are not part of the API. It holds what the remote starts or loads, the results settled
 * since the last step, and the limits (the run's CPU budget across its steps; the remote lowers what one step may use).
 */
export interface CodemodeStepRequest extends CodemodeRemoteRequest {
	settled: Settlement[];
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

/**
 * Runs each script's VM on a remote, usually a Cloudflare Durable Object deployed with `CodemodeSandboxDurableObject`,
 * while tools run here. Same API and results as the other sandboxes. Differences: a script that computes without
 * calling a tool is limited by the remote's CPU budget rather than `timeoutMs`; after a deadline or abort the remote VM
 * computes on until it next calls a tool or uses up that budget; and a run the host may save (`begin()`, `resume()`)
 * is saved after each step, so one that holds a value a snapshot cannot write (a `WeakRef`) fails there.
 */
export class RemoteCodemodeSandbox extends CodemodeSandboxBase {
	/** The remote caps every run at its own CPU budget. */
	protected readonly defaultFuel = "remote";
	private readonly remote: () => CodemodeRemote;

	constructor(options: RemoteCodemodeSandboxOptions) {
		super(options);
		this.remote = options.remote;
	}

	/**
	 * A run on the remote: one that lives until it ends (`execute()`, `start()`) in one session for the whole script; one
	 * the host may save (`begin()`, `resume()`) step by step, saved after each, starting with no RPC, idle on the calls a
	 * saved run lists.
	 */
	protected async open(
		scope: CodemodeScope,
		start: RunStart,
		{ lifetime, signal, deliveries }: OpenOptions,
	): Promise<VmRun> {
		const request = { protocol: REMOTE_PROTOCOL, start, scope, limits: this.limits };
		if (lifetime === "session") return this.session(request, signal);
		const step: Stepper = async (from, settled) => {
			const remote = this.remote();
			if (remote.step === undefined) throw new Error(VERSION_MISMATCH);
			const reply = await remote.step({ ...request, start: from, settled });
			// Trust boundary: the remote's reply, as the transport delivered it.
			if (!STEP_REPLIES.has((reply as { kind?: unknown } | null)?.kind)) throw new Error(VERSION_MISMATCH);
			return reply;
		};
		return new RemoteRun(step, start, deliveries);
	}

	protected async engineName(): Promise<string> {
		return "djs (remote)";
	}

	/** A run in a session on the remote `remote()` picks, held by one `execute()` RPC. */
	private session(request: CodemodeRemoteRequest, signal: AbortSignal | undefined): Promise<VmRun> {
		/** The reply the remote waits for: to its last message that was not output alone. */
		let waiting: ((reply: CodemodeRemoteReply) => void) | undefined;
		let closed = false;
		const reply = (answer: CodemodeRemoteReply) => {
			const pending = waiting;
			waiting = undefined;
			pending?.(answer);
		};
		const run = new SessionRun(
			{
				post: reply,
				close: () => {
					closed = true;
					reply({ type: "stop" });
				},
			},
			[],
		);
		const exchange: CodemodeRemoteExchange = (messages) =>
			new Promise<CodemodeRemoteReply>((resolve) => {
				// Trust boundary: the remote's messages, as the transport delivered them.
				if (closed || !Array.isArray(messages)) {
					resolve({ type: "stop" });
					return;
				}
				if (!messages.every((message) => SESSION_MESSAGES.has((message as { type?: unknown } | null)?.type))) {
					run.fail(VERSION_MISMATCH);
					resolve({ type: "stop" });
					return;
				}
				if (messages.some((message) => message.type !== "output")) waiting = resolve;
				else resolve(null);
				for (const message of messages) run.receive(message);
			});
		Promise.resolve()
			.then(() => this.remote().execute(request, exchange))
			.then(
				() => run.fail("Remote sandbox returned before the script settled"),
				(error: unknown) => run.fail(`Remote sandbox failed: ${errorMessage(error)}`),
			);
		return startedSession(run, signal);
	}
}

/** The message types of this protocol's sessions: a remote of another version sends others. */
const SESSION_MESSAGES: ReadonlySet<unknown> = new Set(["started", "output", "state", "saved", "unsaved"]);

/** The reply kinds of this protocol's steps. */
const STEP_REPLIES: ReadonlySet<unknown> = new Set(["idle", "done", "refused"]);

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
