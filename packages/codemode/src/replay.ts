/**
 * `start()`: a run the host replays. The script runs deterministically from its start (a virtual clock, seeded
 * randomness), the host answers its calls with numbered results, and the VM applies them strictly in that order. A host
 * that journals the results runs the script again after a restart and hands it the same results: it makes the same
 * calls with the same arguments. The fingerprint (`onStarted`) names the engine build and the limits, so a host can
 * refuse to replay a run recorded on another one.
 */
import { Sandbox } from "@earendil-works/djs/core";
import type { CodemodeHostCall, VmRun } from "./run.ts";
import type { CodemodeCall, CodemodeError, CodemodeOutcome, CodemodeResult } from "./types.ts";
import type { CodemodeWasmModule } from "./wasm.ts";

/** A tool as a `start()` run's script sees it: `tools.<name>` and its `ALL_TOOLS` entry. */
export interface CodemodeDeclaredTool {
	name: string;
	/** The identifier the script uses, `tools.<jsName>`: only `toCodemodeIdentifier(name)`, the default, is supported. */
	jsName?: string;
	description?: string;
}

/** A global as a `start()` run's script sees it; the same names as `globals` allow. */
export interface CodemodeDeclaredGlobal {
	name: string;
	spread?: boolean;
}

/**
 * In a `start()` run: the result the VM was processing when the script finished, 0 for its first run, and the calls
 * issued by then.
 */
export interface CodemodeDuring {
	seq: number;
	issued: number;
}

/** What a `start()` run reaches and how its host follows it. */
export interface CodemodeRunOptions {
	/** The VM clock's start, in ms since the epoch: `Date.now()` until the first result arrives. */
	startedAt: number;
	/** Seeds `Math.random()` and the VM's other randomness. A 32-bit unsigned integer. */
	seed: number;
	tools?: CodemodeDeclaredTool[];
	globals?: CodemodeDeclaredGlobal[];
	/** Tools the script imports from a module path (`import { x } from "<specifier>"`); their calls carry the `module`. */
	modules?: readonly { specifier: string; tools: readonly { name: string }[] }[];
	store?: Readonly<Record<string, unknown>>;
	/** Ends the error for a read of a tool that does not exist. Default: the sandbox's `missingToolHint`. */
	missingToolHint?: string;
	signal?: AbortSignal;
	/** Deadline of this run in ms. Default: none (not the sandbox's default). */
	timeoutMs?: number;
	/** The engine's fingerprint, before the script's calls. */
	onStarted?(fingerprint: string): void;
	/**
	 * The script made a call. Answer it with `CodemodeRun.deliver()`, now or later. Its `id` counts the run's calls, 1, 2,
	 * ... in the order the script made them.
	 */
	onCall(call: CodemodeHostCall): void;
	/**
	 * The VM processed result `seq` (`0`: the script's first run, before any result) and waits again, having issued
	 * `issued` calls in total.
	 */
	onIdle?(seq: number, issued: number): void;
}

/** A running `start()` execution. */
export interface CodemodeRun {
	readonly result: Promise<CodemodeResult>;
	/** Whether the run has its outcome; calls can no longer be answered then. */
	readonly finished: boolean;
	/**
	 * Once the run has its outcome: the calls the script made in its last step without awaiting them, numbered on from
	 * the calls `onCall` got. They were never handed out and never run.
	 */
	readonly dropped: readonly CodemodeHostCall[];
	/**
	 * Answer call `id` as result number `seq`. Results are numbered 1, 2, ... without gaps, and the VM applies them
	 * strictly in that order: after a gap it waits for the missing number. While it processes this one, its clock reads
	 * `now`, or the previous value if `now` is earlier. Throws for a call that is not waiting for an answer, a `seq` used
	 * before, or a `now` that is not finite.
	 */
	deliver(seq: number, now: number, id: number, outcome: CodemodeOutcome): void;
}

const buildHashes = new WeakMap<CodemodeWasmModule, string>();

/** `djs <build hash>` of a module, for `start()`'s fingerprint: worked out once per module. */
export function engineBuild(module: CodemodeWasmModule): string {
	let hash = buildHashes.get(module);
	if (hash === undefined) {
		// The hash is the instance's: a sandbox, at once disposed, is the only way to it.
		const sandbox = new Sandbox({ module });
		hash = sandbox.buildHash;
		sandbox.dispose();
		buildHashes.set(module, hash);
	}
	return `djs ${hash}`;
}

/**
 * `start()`: drives a run that can be saved, hands its calls to `onCall`, and applies `deliver()`'s results one at a
 * time in `seq` order, each at its clock. `fingerprint` gives what `onStarted` reports. The deadline and the abort
 * signal end it; so does `stop`.
 */
export function startRun(
	open: (signal: AbortSignal) => Promise<VmRun>,
	fingerprint: () => Promise<string>,
	options: CodemodeRunOptions,
	stop: AbortController,
): CodemodeRun {
	return new StartedRun(open, fingerprint, options, stop);
}

class StartedRun implements CodemodeRun {
	readonly result: Promise<CodemodeResult>;
	private done = false;
	private readonly options: CodemodeRunOptions;
	private readonly fingerprint: () => Promise<string>;
	private readonly stop: AbortController;
	/** Delivered results not applied yet, by `seq`. */
	private readonly ahead = new Map<number, { now: number; id: number; outcome: CodemodeOutcome }>();
	/** Calls that wait for a result no delivery gave yet. */
	private readonly waiting = new Set<number>();
	private readonly used = new Set<number>();
	/** The tool calls for `result.calls`, by call id, with when each started. */
	private readonly records = new Map<number, { record: CodemodeCall; startedAt: number }>();
	/** Calls handed to `onCall`: the last one's id. */
	private issued = 0;
	/**
	 * The VM's id of each call that waits, by the run's id. The VM numbers its sync host calls too, so its ids skip
	 * numbers; the run numbers only the calls it hands out, so `issued` is a count, as hosts journal it.
	 */
	private readonly vmIds = new Map<number, number>();
	/** The VM id of the last call handed out: the VM's ids rise with every call. */
	private lastVmId = 0;
	private wake: (() => void) | undefined;
	dropped: readonly CodemodeHostCall[] = [];

	constructor(
		open: (signal: AbortSignal) => Promise<VmRun>,
		fingerprint: () => Promise<string>,
		options: CodemodeRunOptions,
		stop: AbortController,
	) {
		this.options = options;
		this.fingerprint = fingerprint;
		this.stop = stop;
		const { signal, timeoutMs } = options;
		const onAbort = () => {
			const reason: unknown = signal?.reason;
			this.end({ kind: "aborted", message: reason instanceof Error ? reason.message : "Execution aborted" });
		};
		if (signal?.aborted) onAbort();
		else signal?.addEventListener("abort", onAbort, { once: true });
		const timer =
			timeoutMs === undefined || !Number.isFinite(timeoutMs)
				? undefined
				: setTimeout(
						() => this.end({ kind: "timeout", message: `Execution timed out after ${timeoutMs} ms` }),
						timeoutMs,
					);
		stop.signal.addEventListener("abort", () => this.wake?.(), { once: true });
		this.result = this.drive(open).finally(() => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
		});
	}

	get finished(): boolean {
		return this.done;
	}

	deliver(seq: number, now: number, id: number, outcome: CodemodeOutcome): void {
		if (this.done) return;
		if (!Number.isFinite(now)) throw new Error(`The clock value of result ${seq} is not a finite number`);
		if (!Number.isInteger(seq) || seq < 1 || this.used.has(seq)) {
			throw new Error(`Result number ${seq} is not a positive integer used once`);
		}
		if (!this.waiting.has(id)) throw new Error(`Call ${id} is not waiting for a result`);
		// Trust boundary: what the caller hands over. A value JSON cannot hold leaves the call waiting for another answer.
		if (!outcome.ok && outcome.properties !== undefined) {
			const { properties } = outcome;
			if (typeof properties !== "object" || properties === null || Array.isArray(properties)) {
				throw new Error(`The properties of result ${seq} are not an object`);
			}
			JSON.stringify(properties);
		}
		if (outcome.ok) JSON.stringify(outcome.value);
		this.used.add(seq);
		this.waiting.delete(id);
		const pending = this.records.get(id);
		if (pending !== undefined) {
			pending.record.status = outcome.ok ? "ok" : "error";
			pending.record.durationMs = performance.now() - pending.startedAt;
		}
		this.ahead.set(seq, { now, id, outcome });
		this.wake?.();
	}

	/** The first error wins: the run ends with it. */
	private end(error: CodemodeError): void {
		if (!this.stop.signal.aborted) this.stop.abort(error);
	}

	private async drive(open: (signal: AbortSignal) => Promise<VmRun>): Promise<CodemodeResult> {
		const { signal } = this.stop;
		let vm: VmRun | undefined;
		try {
			vm = await open(signal);
			await vm.advance(signal);
			// Before any call.
			if (this.options.onStarted !== undefined) this.options.onStarted(await this.fingerprint());
			let seq = 0;
			while (vm.result === undefined) {
				for (const made of vm.calls) {
					if (made.id <= this.lastVmId) continue;
					this.lastVmId = made.id;
					const call = { ...made, id: ++this.issued };
					this.vmIds.set(call.id, made.id);
					this.waiting.add(call.id);
					if (call.target === "tool") {
						const record: CodemodeCall = { name: call.name, status: "cancelled", durationMs: 0 };
						this.records.set(call.id, { record, startedAt: performance.now() });
					}
					this.options.onCall(call);
				}
				this.options.onIdle?.(seq, this.issued);
				let next = this.ahead.get(seq + 1);
				while (next === undefined) {
					signal.throwIfAborted();
					await new Promise<void>((resolve) => {
						this.wake = resolve;
					});
					this.wake = undefined;
					next = this.ahead.get(seq + 1);
				}
				signal.throwIfAborted();
				seq++;
				this.ahead.delete(seq);
				vm.settle(this.vmIds.get(next.id)!, next.outcome, next.now);
				this.vmIds.delete(next.id);
				await vm.advance(signal);
			}
			this.done = true;
			const result = { ...vm.result, calls: this.calls(vm.dropped) };
			// A sandbox failure is not the script's ending.
			if (!result.ok && result.error.kind !== "script") return result;
			// Calls the script made in its last step were never handed out, but count as issued.
			let issued = this.issued;
			this.dropped = vm.dropped.filter((call) => call.id > this.lastVmId).map((call) => ({ ...call, id: ++issued }));
			return { ...result, during: { seq, issued } };
		} catch (error) {
			this.done = true;
			const output = [...(vm?.output ?? [])];
			const failure: CodemodeError = signal.aborted
				? (signal.reason as CodemodeError)
				: { kind: "sandbox", message: error instanceof Error ? error.message : String(error) };
			return { ok: false, error: failure, output, calls: this.calls([]) };
		} finally {
			this.done = true;
			vm?.dispose();
		}
	}

	/** The tool calls in call order, those still running cancelled, and the calls the script made last and dropped. */
	private calls(dropped: readonly CodemodeHostCall[]): CodemodeCall[] {
		const now = performance.now();
		const calls: CodemodeCall[] = [];
		for (const { record, startedAt } of this.records.values()) {
			if (record.status === "cancelled") record.durationMs = now - startedAt;
			calls.push(record);
		}
		for (const call of dropped) {
			if (call.target === "tool" && call.id > this.lastVmId) {
				calls.push({ name: call.name, status: "cancelled", durationMs: 0 });
			}
		}
		return calls;
	}
}
