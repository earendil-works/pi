/**
 * One run of a script, driven by the host: a djs host-driven run, where everything the script can reach outside the
 * language is a host function named by a stable identity. No code of pi's runs in the VM, so none is in a snapshot.
 *
 * - Async host functions are the calls the host answers: `tools.<identifier>` for tools, a global's own name
 *   (`searchTools`, `models.classify`), and `<specifier>#<tool>` for what scripts import. The VM never calls them:
 *   they show up in `calls`, and the host settles them by id.
 * - Sync host functions are the output and the store: `text`, `image`, `exit`, `store`, `load`, `console.*`
 *   (`ScriptIo`): their checks and messages live on the host.
 *
 * `save()` writes an idle run as {@link CodemodeSaved}: a djs snapshot (the run's objects and suspended functions as
 * records, host functions named by identity, the script's text; djs compiles it again on load and refuses a snapshot
 * whose waiting functions now compile differently) plus the output, the store writes and the open calls so far.
 * `openRun()` continues it in a new VM, any time later, given the same scope. Hosts that do not persist runs never
 * call `save()`.
 */
import {
	type Delivery,
	type OpenCall,
	type Run,
	RunExit,
	Sandbox,
	SandboxError,
	type SandboxOptions,
} from "@earendil-works/djs/core";
import { ScriptIo } from "./host-io.ts";
import { toCodemodeIdentifier } from "./identifier.ts";
import { FUEL_PER_SECOND } from "./limits.ts";
import { missingMemberMessage, scriptError } from "./script-values.ts";
import type {
	CodemodeCall,
	CodemodeError,
	CodemodeOutcome,
	CodemodeOutputItem,
	CodemodeResult,
	CodemodeStoreWrites,
} from "./types.ts";
import type { CodemodeWasmModule } from "./wasm.ts";

/**
 * What a script can reach, in the shapes of the sandbox's options without the functions (a `CodemodeTool` or
 * `CodemodeModule` fits once its `execute` is left out). A resumed run gets the scope it started with.
 */
export interface CodemodeScope {
	/**
	 * `tools.<identifier>` (`toCodemodeIdentifier(name)`; the first tool of an identifier wins), also `tools["<name>"]`;
	 * listed in `ALL_TOOLS` with its description.
	 */
	tools?: readonly { name: string; description?: string }[];
	/** Globals the host answers: `name` or `ns.member`. `spread`: the call's argument is the argument list. */
	globals?: readonly { name: string; spread?: boolean }[];
	/**
	 * Tools scripts import: `import { search } from "<specifier>"` binds the tool under its identifier, as on `tools`;
	 * its calls carry the `module`.
	 */
	modules?: readonly { specifier: string; tools: readonly { name: string }[] }[];
	/** What `load()` sees before the script's own writes. */
	store?: Readonly<Record<string, unknown>>;
	/**
	 * Ends the error for a read of a tool that does not exist; a host with a way to find tools names it here.
	 * Default: "ALL_TOOLS lists every tool."
	 */
	missingToolHint?: string;
}

/** A call the script made that the host answers (`CodemodeDrivenRun.settle`). */
export interface CodemodeHostCall {
	/**
	 * The VM's call id: settle with it; stable across save and resume. Ids rise in the order the script made its calls but
	 * skip numbers, since the VM numbers its output and store calls too; `start()` hands out its own, 1, 2, ...
	 */
	id: number;
	/** `tool`: a tool, from `tools` or a module; `global`: a global of the scope. */
	target: "tool" | "global";
	/** The tool's name (as in the scope, not its identifier), or the global's. */
	name: string;
	/** For a tool the script imported: the module's specifier. Tools on `tools` and globals have none. */
	module?: string;
	/** What the script passed, after a JSON round trip: the tool's argument, or for a spread global the argument list. */
	args: unknown;
}

/** The record of a tool call for `result.calls`, cancelled until it ends. */
export function toolRecord(call: CodemodeHostCall): CodemodeCall {
	return {
		name: call.name,
		...(call.module === undefined ? {} : { module: call.module }),
		status: "cancelled",
		durationMs: 0,
	};
}

declare const SAVED: unique symbol;

/** A saved run: JSON to store as it is and give back to `resume()`. Its contents are not part of the API. */
export type CodemodeSaved = { readonly [SAVED]: true };

declare const RECORDED: unique symbol;

/** What the VM recorded of a call, as JSON: keep it as it is. */
export type CodemodeRecordedCall = { readonly [RECORDED]: true };

/**
 * A result a saved run applied. When a newer djs refuses a snapshot (a waiting function compiles differently there),
 * the run is begun again from its script with every delivery up to that save, in order: no call is made again, and
 * the run ends with an error if the script takes another path. A host that keeps a call's result elsewhere may store
 * a delivery without its `outcome` and rebuild it.
 */
export interface CodemodeDelivery {
	/** The call, as `CodemodeHostCall` names it. */
	id: number;
	target: "tool" | "global";
	name: string;
	module?: string;
	/** The answer the host gave. */
	outcome: CodemodeOutcome;
	/** The run's clock from this result on. */
	now: number;
	call: CodemodeRecordedCall;
}

/** What `save()` writes: the run, and the results it applied since the previous save (or its begin or resume). */
export interface CodemodeSave {
	saved: CodemodeSaved;
	/** Keep these with every earlier save's, in order: `resume()` needs them all when the snapshot is refused. */
	deliveries: CodemodeDelivery[];
}

/** One run of a script, driven by the host: `CodemodeSandboxBase.begin()` and `resume()` make it. */
export interface CodemodeDrivenRun {
	/** The calls the run waits for, oldest first. */
	readonly calls: readonly CodemodeHostCall[];
	/** The outcome, once the script ended. Its `calls` is empty: the host records calls. */
	readonly result: CodemodeResult | undefined;
	/** The output so far. */
	readonly output: readonly CodemodeOutputItem[];
	/** Once the script ended: the calls still open then, which the run no longer waits for. The host cancels them. */
	readonly dropped: readonly CodemodeHostCall[];
	/** Answer call `id` (a value reaches the script after a JSON round trip); applied at the next `advance()`. */
	settle(id: number, outcome: CodemodeOutcome): void;
	/**
	 * Run until the script waits again or ends: the first step, or the results settled since. `signal` aborts the
	 * step, and it rejects with the signal's reason; whether the run can go on afterwards depends on the sandbox.
	 */
	advance(signal?: AbortSignal): Promise<void>;
	/**
	 * The idle run, persisted, with the results applied since the last save. Rejects when djs cannot snapshot the run
	 * (a WeakRef, say): then keep the previous one.
	 */
	save(): Promise<CodemodeSave>;
	dispose(): void;
}

/** What makes a saved run deterministic from its start: its clock's start and its random seed. */
export interface RunOrigin {
	/** The run's clock at its start, in ms since the epoch; it moves only when a result is applied. */
	startedAt: number;
	/** Seeds `Math.random()`; a 32-bit unsigned integer. */
	seed: number;
}

/** What a run starts from: a new run of `code` (with an `origin`, one that can be saved), or a saved run. */
export type RunStart =
	| { kind: "begin"; code: string; origin?: RunOrigin }
	/** `rerun`: every delivery up to `saved`, in order, to begin the script again from instead of the snapshot. */
	| { kind: "resume"; saved: CodemodeSaved; rerun?: readonly CodemodeDelivery[] };

/** The VM limits of a run, as the options give them; unset is the location's default. */
export interface RunLimits {
	/** Heap cap of the VM. Past it the script fails with `InternalError: out of memory`. Default: none (4 GiB). */
	memoryLimitBytes?: number;
	/** Fuel the run may use across its steps and saves before it fails with `kind: "timeout"`. Default: no limit. */
	fuel?: number;
}

/** A result the host settled, which the run's next step applies; `now` as `VmRun.settle` takes it. */
export interface Settlement {
	id: number;
	outcome: CodemodeOutcome;
	now?: number;
}

/** A run's outcome, and the calls still open when it ended. */
export interface RunEnded {
	kind: "done";
	result: CodemodeResult;
	dropped: readonly CodemodeHostCall[];
}

/** Where a run is after a step: waiting on calls, or ended. */
export type RunState = { kind: "idle"; calls: readonly CodemodeHostCall[] } | RunEnded;

/** A run as a sandbox opens it, wherever its VM is. */
export interface VmRun extends CodemodeDrivenRun {
	/** The saved run did not load and no deliveries came with it: the run ended with a sandbox error that says so. */
	readonly refused: boolean;
	/** `now`: for `start()`, the clock the script sees from this result on (default: the host's clock). */
	settle(id: number, outcome: CodemodeOutcome, now?: number): void;
}

/** The format of a `SavedRun`: a version that changes the format reads or refuses runs saved in an older one. */
const SAVED_FORMAT = 1;

/** What a `CodemodeSaved` holds. */
export interface SavedRun {
	/** The format, {@link SAVED_FORMAT}. */
	v: number;
	/** The run as a djs snapshot, base64; it carries the script, the fuel used and the clock. */
	snapshot: string;
	output: CodemodeOutputItem[];
	writes: CodemodeStoreWrites;
	/** The calls the run waits on: a remote run resumes on them without a step. */
	calls: CodemodeHostCall[];
	/** The fuel the run had used (the snapshot carries it too): what a host capping each step needs before a load. */
	fuelUsed: number;
	/** The script and its origin: a run whose snapshot a newer djs refuses is begun again from them. */
	code: string;
	origin: RunOrigin;
}

/** What a `CodemodeRecordedCall` holds: the host function and the arguments as the VM passed them. */
interface RecordedCall {
	fn: string;
	/** JSON values; `missing` lists the arguments that were `undefined`. */
	args: unknown[];
	missing?: number[];
}

/** The contents of a saved run. Casts: a `CodemodeSaved` is always one this module wrote, stored as JSON. */
export function savedRun(saved: CodemodeSaved): SavedRun {
	// Trust boundary: a host's stored JSON, perhaps saved by another version.
	const { v } = saved as unknown as { v?: unknown };
	if (v !== SAVED_FORMAT) {
		throw new Error(
			`The run was saved by another pi-codemode version (format ${String(v)}, this version reads ${SAVED_FORMAT}): run the script again`,
		);
	}
	return saved as unknown as SavedRun;
}

/** A saved run as the opaque value hosts keep. */
export function asSaved(run: SavedRun): CodemodeSaved {
	return run as unknown as CodemodeSaved;
}

/** The VM and limits of a run. */
export interface RunEngine extends RunLimits {
	/** The compiled djs module. */
	module: CodemodeWasmModule;
	/**
	 * The CPU budget a timeout names, as fuel, when it is not `fuel`: a remote step whose own cap ran out names that
	 * cap, not the run's budget.
	 */
	budget?: number;
	/**
	 * Polled while the VM computes, also inside a long built-in call: true stops the run (a worker's host sets a shared
	 * flag before it terminates the worker).
	 */
	interrupt?: () => boolean;
}

/**
 * Starts a run here: a new run (JavaScript or TypeScript, an async function body), or a saved one, which `scope`
 * must give every identity of. `observe` sees each output item the run adds. With an `origin` a new run is
 * deterministic from its start and can be saved; without, it reads the host's clock and entropy.
 */
export function openRun(
	engine: RunEngine,
	scope: CodemodeScope,
	start: RunStart,
	observe?: (item: CodemodeOutputItem) => void,
): VmRun {
	return new DjsRun(engine, scope, start, observe);
}

/** A fresh origin for a run that may be saved. */
export function newOrigin(): RunOrigin {
	return { startedAt: Date.now(), seed: crypto.getRandomValues(new Uint32Array(1))[0]! };
}

/** How long a step computes before it lets the event loop run. */
export const YIELD_MS = 10;

const FILENAME = "codemode.js";

const DEFAULT_MISSING_TOOL_HINT = "ALL_TOOLS lists every tool.";

const STALL_MESSAGE =
	"The script is waiting on a promise that can never settle: no tool call is pending, and timers do not exist here.";

/** A run in progress, or its outcome. */
type State = { kind: "running"; run: Run } | RunEnded;

/**
 * What a host function's call reaches (a tool by its name and, if imported, its module; or a global), and whether it
 * gets the argument list.
 */
interface Reached {
	reaches: Pick<CodemodeHostCall, "target" | "name" | "module">;
	spread: boolean;
}

class DjsRun implements VmRun {
	readonly refused: boolean = false;
	private state: State;
	private readonly sandbox: Sandbox;
	private readonly io: ScriptIo;
	private readonly engine: RunEngine;
	/** What each host function's call reaches, by identity. */
	private readonly reached: ReadonlyMap<string, Reached>;
	/** What the run is begun from again; only runs that can be saved have one. */
	private readonly origin: { code: string; origin: RunOrigin } | undefined;
	/** Set by `dispose()`: a step that is yielding meanwhile stops before it touches the freed VM. */
	private disposed = false;

	constructor(engine: RunEngine, scope: CodemodeScope, start: RunStart, observe?: (item: CodemodeOutputItem) => void) {
		this.engine = engine;
		const saved = start.kind === "resume" ? savedRun(start.saved) : undefined;
		if (saved !== undefined) this.origin = { code: saved.code, origin: saved.origin };
		else if (start.kind === "begin" && start.origin !== undefined) {
			this.origin = { code: start.code, origin: start.origin };
		}
		// A re-run makes its output and store writes again as the script runs: they start empty then.
		const restored = start.kind === "resume" && start.rerun === undefined ? saved : undefined;
		this.io = new ScriptIo(
			scope.store ?? {},
			restored?.output ?? [],
			restored?.writes ?? { set: {}, delete: [] },
			observe,
		);
		const interrupt = () => this.disposed || engine.interrupt?.() === true;
		const { options, reached } = sandboxOptions(engine, scope, this.io, this.origin?.origin, interrupt);
		this.sandbox = new Sandbox(options);
		this.reached = reached;
		let run: Run;
		try {
			if (start.kind === "begin") {
				// The first step runs in `advance()`, bounded like every other.
				run = this.sandbox.begin(start.code, {}, { filename: FILENAME, start: false });
			} else if (start.rerun !== undefined) {
				const { code } = savedRun(start.saved);
				try {
					run = this.sandbox.begin(code, {}, { filename: FILENAME, deliveries: start.rerun.map(liveDelivery) });
				} catch (error) {
					throw new SandboxError(
						"misuse",
						`The saved run does not load in this version, and running the script again from its results failed: ${errorMessage(error)}`,
					);
				}
				// The re-run recorded what it replayed: the host has those already.
				run.takeDeliveries();
			} else {
				try {
					run = this.sandbox.loadSnapshot(fromBase64(savedRun(start.saved).snapshot));
				} catch (error) {
					this.refused = true;
					const message = `The saved run does not load in this version of djs (${errorMessage(error)}), and no results were given to run the script again from.`;
					this.state = { kind: "done", result: this.failed({ kind: "sandbox", message }), dropped: [] };
					return;
				}
			}
		} catch (error) {
			this.state = { kind: "done", result: this.failed(startError(error)), dropped: [] };
			return;
		}
		this.state = { kind: "running", run };
		this.check(run);
	}

	get result(): CodemodeResult | undefined {
		return this.state.kind === "done" ? this.state.result : undefined;
	}

	get calls(): CodemodeHostCall[] {
		return this.state.kind === "running" ? this.state.run.calls.map((call) => this.hostCall(call)) : [];
	}

	get output(): readonly CodemodeOutputItem[] {
		return this.io.output;
	}

	get dropped(): readonly CodemodeHostCall[] {
		return this.state.kind === "done" ? this.state.dropped : [];
	}

	settle(id: number, outcome: CodemodeOutcome, now?: number): void {
		if (this.state.kind !== "running") return;
		this.state.run.settle(id, { ...settlement(outcome), ...(now === undefined ? {} : { now }) });
	}

	async advance(signal?: AbortSignal): Promise<void> {
		if (this.state.kind !== "running") return;
		const { run } = this.state;
		let failure: SandboxError | undefined;
		try {
			// djs checks `signal` before each fuel slice: the VM runs on this thread, so it can only abort between them.
			await run.advance({ yieldMs: YIELD_MS, ...(signal === undefined ? {} : { signal }) });
		} catch (error) {
			if (signal?.aborted) throw signal.reason;
			failure = error as SandboxError;
		}
		// Disposed while the step yielded: the run has ended already.
		if (this.disposed) return;
		if (failure === undefined) this.check(run);
		else this.end(run, stepError(failure, this.engine));
	}

	async save(): Promise<CodemodeSave> {
		if (this.state.kind !== "running") throw new Error("The script has ended");
		if (this.origin === undefined) throw new Error("Only runs begin() or resume() made can be saved");
		const { run } = this.state;
		// The snapshot first: when it throws, the deliveries stay for the next save.
		const snapshot = toBase64(run.snapshot());
		const saved: SavedRun = {
			v: SAVED_FORMAT,
			snapshot,
			output: [...this.io.output],
			writes: this.io.storeWrites(),
			// Hosts store a saved run as strict JSON, which has no `undefined`: a call without an argument has no `args`
			// (cast: a missing `args` reads as the `undefined` it stands for).
			calls: this.calls.map(({ args, ...call }) =>
				args === undefined ? call : { ...call, args },
			) as CodemodeHostCall[],
			fuelUsed: run.fuelUsed,
			code: this.origin.code,
			origin: this.origin.origin,
		};
		return {
			saved: asSaved(saved),
			deliveries: run
				.takeDeliveries()
				.map((delivery) => jsonDelivery(delivery, this.reachedBy(delivery.fn).reaches)),
		};
	}

	/** Ends the run if it has not ended, and frees its VM. */
	dispose(): void {
		this.disposed = true;
		if (this.state.kind === "running") {
			this.state = {
				kind: "done",
				result: this.failed({ kind: "aborted", message: "The run was disposed" }),
				dropped: [],
			};
		}
		this.sandbox.dispose();
	}

	/** After a step: the script's outcome, once it has one. */
	private check(run: Run): void {
		// Past the output limits `text()` ended the run: it fails.
		if (this.io.failure !== undefined) {
			this.end(run, { kind: "script", name: this.io.failure.name, message: this.io.failure.message });
		} else if (run.state === "done") this.end(run, undefined, run.value);
		else if (run.state === "threw") this.end(run, scriptError(run.error!));
	}

	private end(run: Run, error: CodemodeError | undefined, value?: unknown): void {
		const result: CodemodeResult =
			error === undefined
				? { ok: true, value, output: this.io.output, calls: [], storeWrites: this.io.storeWrites() }
				: this.failed(error);
		this.state = { kind: "done", result, dropped: run.dropped.map((call) => this.hostCall(call)) };
	}

	private failed(error: CodemodeError): CodemodeResult {
		return { ok: false, error, output: this.io.output, calls: [] };
	}

	/** The call by what it reaches: a tool by its name, a module's export by its tool, a global with its arguments. */
	private hostCall(call: OpenCall): CodemodeHostCall {
		const { reaches, spread } = this.reachedBy(call.fn);
		// A spread global gets the argument list as JSON makes it: `undefined` elements become null.
		return { id: call.id, ...reaches, args: spread ? JSON.parse(JSON.stringify(call.args)) : call.args[0] };
	}

	private reachedBy(identity: string): Reached {
		// djs reports calls of the async functions `sandboxOptions` registered only, each of which `reached` names.
		return this.reached.get(identity)!;
	}
}

/**
 * What djs applies for an outcome: a value after a JSON round trip, as arguments cross, or one JSON cannot hold as a
 * rejection; an error with the outcome's properties, but never its `name`, `message`, or `stack`.
 */
function settlement(outcome: CodemodeOutcome): { ok: boolean; value: unknown } {
	if (!outcome.ok) {
		const error = new Error(outcome.message);
		for (const [key, value] of Object.entries(outcome.properties ?? {})) {
			if (key !== "name" && key !== "message" && key !== "stack") Object.assign(error, { [key]: value });
		}
		return { ok: false, value: error };
	}
	try {
		return { ok: true, value: outcome.value === undefined ? undefined : JSON.parse(JSON.stringify(outcome.value)) };
	} catch (error) {
		return { ok: false, value: new Error(error instanceof Error ? error.message : String(error)) };
	}
}

/**
 * The djs sandbox of one run: pi's capabilities as host functions by identity, and the limits; and what each async
 * host function's call reaches, by identity (`tools.<identifier>`, a global's name, `<specifier>#<tool>`).
 */
function sandboxOptions(
	engine: RunEngine,
	scope: CodemodeScope,
	io: ScriptIo,
	origin: RunOrigin | undefined,
	interrupt: () => boolean,
): { options: SandboxOptions; reached: ReadonlyMap<string, Reached> } {
	const reached = new Map<string, Reached>();
	// Each module's exports: identifier to identity, the first tool of an identifier winning.
	const exports = new Map<string, Record<string, string>>();
	for (const module of scope.modules ?? []) {
		const named: Record<string, string> = {};
		for (const tool of module.tools) {
			const identity = `${module.specifier}#${tool.name}`;
			named[toCodemodeIdentifier(tool.name)] ??= identity;
			const reaches = { target: "tool", name: tool.name, module: module.specifier } as const;
			reached.set(identity, { reaches, spread: false });
		}
		exports.set(module.specifier, named);
	}
	const listed: { name: string; description: string }[] = [];
	// `tools["my-tool"]` next to `tools.my_tool`.
	const aliases: Record<string, string[]> = {};
	for (const tool of scope.tools ?? []) {
		const jsName = toCodemodeIdentifier(tool.name);
		const identity = `tools.${jsName}`;
		if (reached.has(identity)) continue;
		reached.set(identity, { reaches: { target: "tool", name: tool.name }, spread: false });
		listed.push({ name: jsName, description: tool.description ?? "" });
		if (tool.name !== jsName) aliases[identity] = [tool.name];
	}
	// Each namespace's members, for the message of a read of one that does not exist.
	const members = new Map<string, string[]>([["tools", listed.map((tool) => tool.name)]]);
	for (const global of scope.globals ?? []) {
		reached.set(global.name, { reaches: { target: "global", name: global.name }, spread: global.spread === true });
		const dot = global.name.indexOf(".");
		if (dot === -1) continue;
		const namespace = global.name.slice(0, dot);
		members.set(namespace, [...(members.get(namespace) ?? []), global.name.slice(dot + 1)]);
	}
	// The host settles every call itself: the functions are never called.
	const host = () => {};
	const log = (...args: unknown[]) => io.console(args);
	const options: SandboxOptions = {
		module: engine.module,
		...(engine.memoryLimitBytes === undefined ? {} : { memoryLimit: engine.memoryLimitBytes }),
		...(engine.fuel === undefined ? {} : { maxFuel: engine.fuel }),
		interrupt,
		frozenBuiltins: true,
		typescript: true,
		console: { log, info: log, warn: log, error: log, debug: log },
		// A rejection nobody handles is not the script's failure (its result is what counts): such reasons are dropped.
		unhandledRejections: "ignore",
		// A run that can be saved is deterministic from its start: the clock moves only with results, Math.random is
		// seeded. What a re-run needs; other runs read the host's clock and entropy.
		...(origin === undefined ? {} : { deterministic: { startedAt: origin.startedAt, seed: origin.seed } }),
		// Local time is UTC in every run: djs's local zone is one fixed offset (no DST), so the host's would make dates
		// across a DST change an hour off; and a script's result should not depend on where its host runs.
		timeZoneOffset: 0,
		// djs's default binding makes them globals: `text` and the other functions, `tools`, and each namespace.
		functions: {
			text: (value: unknown) => io.text(value),
			image: (value: unknown) => io.image(value),
			// Ends the run: the script cannot catch it, and no more of its code runs.
			exit: () => {
				throw new RunExit();
			},
			store: (key: unknown, value: unknown) => io.store(key, value),
			load: (key: unknown) => io.load(key),
		},
		asyncFunctions: Object.fromEntries([...reached.keys()].map((identity) => [identity, host])),
		aliases,
		// A read of a member that does not exist names the close matches, instead of a later "not a function".
		missingMember: (namespace, member) => {
			const names = members.get(namespace);
			if (names === undefined) return undefined;
			return missingMemberMessage(
				namespace,
				member,
				names,
				namespace === "tools" ? (scope.missingToolHint ?? DEFAULT_MISSING_TOOL_HINT) : undefined,
			);
		},
		// Host data: a snapshot names it, never writes it. Without tools, `tools` is an empty object: `"x" in tools` works.
		values: listed.length > 0 ? { ALL_TOOLS: listed } : { ALL_TOOLS: listed, tools: {} },
		// `import { x } from "<specifier>"`: djs asks for a module once, and binds its exports by identity.
		modules: (specifier) => {
			const named = exports.get(specifier);
			return named === undefined ? undefined : { exports: named };
		},
		// Tools' arguments and the run's value cross as JSON; the output and store functions get plain values, so that
		// `text(NaN)` prints NaN and `store()` reports what JSON cannot hold.
		jsonBoundary: { except: ["text", "image", "store"] },
	};
	return { options, reached };
}

/** Why a run could not start: a compile error of the script (an unknown module too), or a snapshot that does not load. */
function startError(error: unknown): CodemodeError {
	if (!(error instanceof SandboxError) || error.kind !== "syntax") {
		return { kind: "sandbox", message: error instanceof Error ? error.message : String(error) };
	}
	// djs: `SyntaxError: unexpected token in expression: ';'` at its line and column; pi's stack points at `codemode.js`.
	const message = error.message.replace(/^SyntaxError: /, "");
	return {
		kind: "script",
		name: "SyntaxError",
		message,
		...(error.line === undefined
			? {}
			: { stack: `SyntaxError: ${message}\n    at ${FILENAME}:${error.line}:${error.column ?? 1}` }),
	};
}

/** A step that failed outside the script's control: out of fuel, out of memory, stalled, or a trap. */
function stepError(error: SandboxError, options: RunEngine): CodemodeError {
	switch (error.kind) {
		// With no timers or I/O in the VM, nothing can ever resume a script that waits without an open call.
		case "stalled":
			return { kind: "script", name: "Error", message: STALL_MESSAGE };
		case "fuel": {
			const fuel = options.budget ?? options.fuel ?? Number.POSITIVE_INFINITY;
			const seconds = Number((fuel / FUEL_PER_SECOND).toPrecision(2));
			return {
				kind: "timeout",
				message: `The script used its CPU budget (about ${seconds} s of computation). Make it compute less, or split the work into several scripts.`,
			};
		}
		case "memory":
			return { kind: "script", name: "InternalError", message: "out of memory" };
		default:
			return { kind: "sandbox", message: error.message };
	}
}

/** A delivery the run recorded, as JSON: the call it answered, its outcome as the host gave it, and the call as recorded. */
function jsonDelivery(delivery: Delivery, reaches: Reached["reaches"]): CodemodeDelivery {
	const missing: number[] = [];
	const args = delivery.args.map((arg, index) => {
		if (arg !== undefined) return arg;
		missing.push(index);
		return null;
	});
	const recorded: RecordedCall = { fn: delivery.fn, args, ...(missing.length === 0 ? {} : { missing }) };
	const { value } = delivery;
	let outcome: CodemodeOutcome;
	if (delivery.ok) outcome = value === undefined ? { ok: true, value: undefined } : { ok: true, value };
	else if (value instanceof Error) {
		const properties: Record<string, unknown> = {};
		for (const [key, item] of Object.entries(value)) properties[key] = item;
		outcome = { ok: false, message: value.message, properties };
	} else outcome = { ok: false, message: String(value) };
	return {
		id: delivery.id,
		...reaches,
		outcome,
		now: delivery.now,
		// Opaque to hosts: they store it as it is.
		call: recorded as unknown as CodemodeRecordedCall,
	};
}

/** The delivery djs re-runs: the call as recorded and the outcome as the run had it. */
function liveDelivery(delivery: CodemodeDelivery): Delivery {
	// A `CodemodeRecordedCall` is always one `jsonDelivery` wrote, stored as JSON.
	const recorded = delivery.call as unknown as RecordedCall;
	const args = [...recorded.args];
	for (const index of recorded.missing ?? []) args[index] = undefined;
	const { ok, value } = settlement(delivery.outcome);
	return { id: delivery.id, fn: recorded.fn, args, ok, value, now: delivery.now };
}

function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Base64 without Buffer, so this also runs on Workers and in browsers. */
function toBase64(bytes: Uint8Array): string {
	let binary = "";
	for (let at = 0; at < bytes.length; at += 0x8000) {
		binary += String.fromCharCode(...bytes.subarray(at, at + 0x8000));
	}
	return btoa(binary);
}

function fromBase64(text: string): Uint8Array {
	const binary = atob(text);
	const bytes = new Uint8Array(binary.length);
	for (let at = 0; at < binary.length; at++) bytes[at] = binary.charCodeAt(at);
	return bytes;
}
