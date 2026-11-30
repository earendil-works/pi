/**
 * The host's side of a run whose VM is elsewhere ({@link ProxyRun}): in a worker thread, or on a remote.
 *
 * Most such runs are sessions: the host asks one request at a time (`advance` with the results settled since the last
 * step, or `save`), and the VM's side answers each with one message, sending the script's output as it comes. A
 * worker thread (`CodemodeSandbox`, over `postMessage`) and a remote's `execute()` (`RemoteCodemodeSandbox`, over its
 * exchange) carry the same messages; only their transports differ. A remote's saved runs go step by step instead
 * (`remote.ts`).
 */
import type { CodemodeHostCall, CodemodeSave, RunState, Settlement, VmRun } from "../run.ts";
import type { CodemodeError, CodemodeOutcome, CodemodeOutputItem, CodemodeResult } from "../types.ts";

/** What `SessionRun` and a remote's step-by-step run share: the getters over the last state, and settling. */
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
		if (this.state.kind === "done") return;
		// Not execution.ts's `failed()`: the worker's entry, which serves sessions from here, does not load the host.
		this.state = { kind: "done", result: { ok: false, error, output: [...this.items], calls: [] }, dropped: [] };
	}
}

/** What the host asks. It sends one only after the VM's side answered the previous one. */
export type SessionRequest = { type: "advance"; settled: Settlement[] } | { type: "save" };

/**
 * What the VM's side sends: the first state once the run started (`refused`: its snapshot did not load, and it ended),
 * each output item as the script makes it, the state after each `advance` (a result without its output, which came
 * item by item), and the answer to `save`.
 */
export type SessionMessage =
	| { type: "started"; state: RunState; refused: boolean }
	| { type: "output"; item: CodemodeOutputItem }
	| { type: "state"; state: RunState }
	| { type: "saved"; save: CodemodeSave }
	| { type: "unsaved"; message: string };

/** The host's end of a session's transport. */
export interface SessionPort {
	/** Sends a request to the VM's side. */
	post(request: SessionRequest): void;
	/** Ends the session: the VM's side stops, also in the middle of a step where it can. Called once. */
	close(): void;
}

/**
 * The VM's side of a session over `run`, which was opened to send its output as `output` messages: posts the run's
 * first state, and returns what answers the host's requests.
 */
export function serveSession(run: VmRun, post: (message: SessionMessage) => void): (request: SessionRequest) => void {
	post({ type: "started", state: stateOf(run), refused: run.refused });
	return (request) => {
		if (request.type === "save") {
			run.save().then(
				(save) => post({ type: "saved", save }),
				(error: unknown) =>
					post({ type: "unsaved", message: error instanceof Error ? error.message : String(error) }),
			);
			return;
		}
		for (const { id, outcome, now } of request.settled) run.settle(id, outcome, now);
		// Without a signal a step never rejects: an interrupted one ends the run, and the host, which has closed the
		// session, ignores its state.
		void run.advance().then(() => post({ type: "state", state: stateOf(run) }));
	};
}

/** The run's state for the host; the output went item by item, so the result carries none. */
function stateOf(run: VmRun): RunState {
	if (run.result === undefined) return { kind: "idle", calls: run.calls };
	return { kind: "done", result: { ...run.result, output: [] }, dropped: run.dropped };
}

/** Waits until `run` started; once `signal` aborts, it ends the run and rejects with the signal's reason. */
export async function startedSession(run: SessionRun, signal: AbortSignal | undefined): Promise<SessionRun> {
	const onAbort = () => run.dispose();
	signal?.addEventListener("abort", onAbort, { once: true });
	try {
		await run.started;
	} finally {
		signal?.removeEventListener("abort", onAbort);
	}
	signal?.throwIfAborted();
	return run;
}

/**
 * The host's end of a session: the VM's last state, the output so far, and the request in flight. The transport hands
 * it the VM's messages (`receive()`) and its failure (`fail()`). A run that ended closes the session.
 */
export class SessionRun extends ProxyRun {
	/** Resolves once the VM's side reported the run's first state, or failed. */
	readonly started: Promise<void>;
	private readonly port: SessionPort;
	/** The answer the VM's side owes: to the start, an `advance`, or a `save`. */
	private pending: ((reply: Reply) => void) | undefined;
	private closed = false;

	/** `output`: what the script printed before this session, which a resumed run starts with. */
	constructor(port: SessionPort, output: readonly CodemodeOutputItem[]) {
		super({ kind: "idle", calls: [] }, output);
		this.port = port;
		this.started = this.expect().then(() => undefined);
	}

	/** One step on the VM's side. An abort closes the session and ends the run; it rejects with the signal's reason. */
	async advance(signal?: AbortSignal): Promise<void> {
		if (this.state.kind !== "idle") return;
		signal?.throwIfAborted();
		const reply = this.expect();
		const onAbort = () => this.end({ kind: "aborted", message: "The step was aborted" });
		signal?.addEventListener("abort", onAbort, { once: true });
		try {
			this.post({ type: "advance", settled: this.takeSettled() });
			await reply;
		} finally {
			signal?.removeEventListener("abort", onAbort);
		}
		signal?.throwIfAborted();
	}

	async save(): Promise<CodemodeSave> {
		if (this.state.kind !== "idle") throw new Error("The script has ended");
		const pending = this.expect();
		this.post({ type: "save" });
		const reply = await pending;
		if (reply.kind === "saved") return reply.save;
		if (reply.kind === "unsaved") throw new Error(reply.message);
		const result = this.result;
		throw new Error(result !== undefined && !result.ok ? result.error.message : "The script has ended");
	}

	/** A message from the VM's side. */
	receive(message: SessionMessage): void {
		switch (message.type) {
			case "started":
				this.refused = message.refused;
				this.apply(message.state);
				this.answer({ kind: "state" });
				return;
			case "output":
				this.items.push(message.item);
				return;
			case "state":
				this.apply(message.state);
				this.answer({ kind: "state" });
				return;
			case "saved":
				this.answer({ kind: "saved", save: message.save });
				return;
			case "unsaved":
				this.answer({ kind: "unsaved", message: message.message });
		}
	}

	/** The transport failed: the run ends with a sandbox error, unless it has ended. */
	fail(message: string): void {
		if (!this.closed) this.end({ kind: "sandbox", message });
	}

	/** Ends the run with `error`, unless it has its outcome; the session closes. */
	protected end(error: CodemodeError): void {
		super.end(error);
		this.close();
		this.answer({ kind: "ended" });
	}

	private post(request: SessionRequest): void {
		if (!this.closed) this.port.post(request);
	}

	/**
	 * The VM side's next answer; at once when the run ended meanwhile. Throws while one is owed: the VM's side answers
	 * one request at a time, and a second would take the first one's answer.
	 */
	private expect(): Promise<Reply> {
		if (this.closed) return Promise.resolve({ kind: "ended" });
		if (this.pending !== undefined) {
			throw new Error("A step or save of this run is in flight: wait for it before the next");
		}
		return new Promise((resolve) => {
			this.pending = resolve;
		});
	}

	private answer(reply: Reply): void {
		const pending = this.pending;
		this.pending = undefined;
		pending?.(reply);
	}

	/** The new state; the output came item by item, so a result gets it here. */
	private apply(state: RunState): void {
		// The state of a step the host gave up on: the run has ended already.
		if (this.state.kind === "done") return;
		this.state = state.kind === "idle" ? state : { ...state, result: { ...state.result, output: this.items } };
		// Nothing more to do on the VM's side: free it now.
		if (state.kind === "done") this.close();
	}

	private close(): void {
		if (this.closed) return;
		this.closed = true;
		this.port.close();
	}
}

/** What a request got: the new state, the saved run, why it could not save, or the run ended first. */
type Reply =
	| { kind: "state" }
	| { kind: "saved"; save: CodemodeSave }
	| { kind: "unsaved"; message: string }
	| { kind: "ended" };
