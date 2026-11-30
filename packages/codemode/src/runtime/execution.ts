/**
 * What every sandbox shares: its tools, modules, and globals, `execute()` with its deadline, abort signal, and call records, and
 * the runs a host drives itself (`begin()`, `resume()`, and a saved run begun again when its snapshot is refused). A
 * subclass only says where a VM runs, in `open()`: in a worker thread (`CodemodeSandbox`), on the calling thread
 * (`InlineCodemodeSandbox`), or step by step in another isolate (`RemoteCodemodeSandbox`); and which engine that is,
 * for the deprecated `start()`'s fingerprint (`engineName()`).
 *
 * One execution:
 * 1. The deadline and the abort listener are armed; either aborts the execution's stop signal with the error it ends
 *    with (`timeout` or `aborted`).
 * 2. The VM is opened and driven: each call the script makes runs its tool or global here, and tool calls are recorded.
 * 3. When the script ends or the stop signal fires, calls still running are aborted through their tool's signal and
 *    recorded as `cancelled`: a result does not wait for calls the script does not await. Calls it made in its last
 *    step without awaiting them are never run, and recorded as `cancelled` too.
 */

import { type CodemodeRun, type CodemodeRunOptions, deprecated, interruptBudgetMs, startRun } from "../deprecated.ts";
import { toCodemodeIdentifier } from "../identifier.ts";
import { fuelOfMs } from "../limits.ts";
import {
	BUILTIN_GLOBALS,
	type CodemodeDelivery,
	type CodemodeDrivenRun,
	type CodemodeHostCall,
	type CodemodeSave,
	type CodemodeSaved,
	type CodemodeScope,
	newOrigin,
	type RunLimits,
	type RunStart,
	type VmRun,
	YIELD_MS,
} from "../run.ts";
import type {
	CodemodeCall,
	CodemodeError,
	CodemodeExecuteOptions,
	CodemodeModule,
	CodemodeOutcome,
	CodemodeOutputItem,
	CodemodeResult,
	CodemodeSandboxBaseOptions,
	CodemodeTool,
} from "../types.ts";

/**
 * How `open()` starts a run: `signal` stops it while it starts (it starts none then, and rejects); `deliveries` gives
 * every delivery of a resumed run's saves, for a location that learns of a refused snapshot only at a later step.
 */
export interface OpenOptions {
	signal?: AbortSignal;
	deliveries?: () => Promise<readonly CodemodeDelivery[]>;
}

const DEFAULT_TIMEOUT_MS = 300_000;

/**
 * The behavior every sandbox shares. The script sees `tools.<name>(args)` for every tool, `ALL_TOOLS`, the output
 * helpers `text`, `image`, `exit`, and `console.*`, `store`/`load`, the configured globals, and the tools of the
 * configured modules as imports; nothing else (no timers, `fetch`, `process`, `require`). Each execution and run gets
 * its own VM; `close()` aborts executions in flight.
 */
export abstract class CodemodeSandboxBase {
	/** The VM limits the options ask for, also for `begin()` and `resume()`; each sandbox has its own default fuel. */
	protected readonly limits: RunLimits;
	private readonly toolsByName = new Map<string, CodemodeTool>();
	private readonly globalsByName: ReadonlyMap<string, CodemodeTool>;
	/** Each module's tools by name, by specifier. */
	private readonly modulesBySpecifier: ReadonlyMap<string, ReadonlyMap<string, CodemodeTool>>;
	/** The modules as a script's scope binds them: each tool under its identifier, the first of a name winning. */
	private readonly scopeModules: NonNullable<CodemodeScope["modules"]>;
	private readonly missingToolHint: string | undefined;
	private readonly timeoutMs: number;
	private readonly running = new Set<Execution>();
	/** `start()` runs in flight: `close()` aborts them. */
	private readonly started = new Set<AbortController>();
	/** Runs `begin()` and `resume()` made that are not disposed yet: `close()` disposes them. */
	private readonly runs = new Set<TrackedRun>();
	private closed = false;

	constructor(options: CodemodeSandboxBaseOptions) {
		this.timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
		const { cpuBudgetMs, interruptBudget, memoryLimitBytes } = options;
		const ms =
			cpuBudgetMs ??
			(interruptBudget === undefined
				? undefined
				: interruptBudgetMs(interruptBudget, "interruptBudget", "cpuBudgetMs"));
		this.limits = {
			...(memoryLimitBytes === undefined ? {} : { memoryLimitBytes }),
			...(ms === undefined ? {} : { fuel: fuelOfMs(ms) }),
		};
		this.missingToolHint = options.missingToolHint;
		for (const tool of options.tools ?? []) this.addTool(tool);
		const globals = options.globals ?? [];
		checkGlobals(globals);
		this.globalsByName = new Map(globals.map((global) => [global.name, global]));
		const modules = options.modules ?? [];
		checkModules(modules, globals);
		this.modulesBySpecifier = new Map(
			modules.map((module) => [module.specifier, new Map(module.tools.map((tool) => [tool.name, tool]))]),
		);
		this.scopeModules = modules.map((module) => ({
			specifier: module.specifier,
			exports: byIdentifier(module.tools).map(({ name, jsName }) => ({ name: jsName, tool: name })),
		}));
	}

	/**
	 * Runs `code`, an async function body (JavaScript or TypeScript): `return` and top-level `await` work. Never
	 * rejects for script failures; those come back as `{ ok: false }`. The script can use `store(key, value)` and
	 * `load(key)` on `options.store`.
	 */
	execute(code: string, options: CodemodeExecuteOptions = {}): Promise<CodemodeResult> {
		if (this.closed) return Promise.reject(new Error("Sandbox is closed"));
		const scope: CodemodeScope = {
			tools: byIdentifier(this.toolsByName.values()),
			...(this.scopeModules.length === 0 ? {} : { modules: this.scopeModules }),
			globals: [...this.globalsByName.values()].map((global) => ({
				name: global.name,
				spread: global.spread === true,
			})),
			store: options.store ?? {},
			...(this.missingToolHint === undefined ? {} : { missingToolHint: this.missingToolHint }),
		};
		// As they are now: a tool registered or removed meanwhile does not change a running script's.
		const execution = new Execution(
			new Map(this.toolsByName),
			this.modulesBySpecifier,
			this.globalsByName,
			options.timeoutMs ?? this.timeoutMs,
			options.signal,
		);
		this.running.add(execution);
		return execution.run((host) => this.runScript(code, scope, host)).finally(() => this.running.delete(execution));
	}

	/**
	 * A new run of `code` (an async function body, JavaScript or TypeScript) that reaches what `scope` declares, not
	 * the sandbox's tools and globals: its calls go to the caller, which answers them with `run.settle()`. `advance()`
	 * runs it to its first idle point. It is deterministic from its start, so that it can be saved.
	 */
	async begin(code: string, scope: CodemodeScope): Promise<CodemodeDrivenRun> {
		if (this.closed) throw new Error("Sandbox is closed");
		return this.track(await this.open(scope, { kind: "begin", code, origin: newOrigin() }, {}));
	}

	/**
	 * Continues a run `run.save()` wrote, in a new VM. `scope` must give everything the run reaches. When this djs
	 * refuses the snapshot (a waiting function compiles differently here), `rerun` gives every delivery of the saves up
	 * to this one, in order, and the script is begun again from them; without it, the run ends with a sandbox error.
	 */
	async resume(
		scope: CodemodeScope,
		saved: CodemodeSaved,
		rerun?: () => Promise<readonly CodemodeDelivery[]>,
	): Promise<CodemodeDrivenRun> {
		if (this.closed) throw new Error("Sandbox is closed");
		const run = await this.open(scope, { kind: "resume", saved }, rerun === undefined ? {} : { deliveries: rerun });
		if (!run.refused || rerun === undefined) return this.track(run);
		run.dispose();
		return this.track(await this.open(scope, { kind: "resume", saved, rerun: await rerun() }, {}));
	}

	/**
	 * Aborts executions in flight (they resolve with `kind: "aborted"`), disposes the runs `begin()` and `resume()`
	 * made, and rejects new ones.
	 */
	async close(): Promise<void> {
		this.closed = true;
		for (const stop of this.started)
			stop.abort({ kind: "aborted", message: "Sandbox closed" } satisfies CodemodeError);
		for (const run of this.runs) run.dispose();
		await Promise.all([...this.running].map((execution) => execution.abort("Sandbox closed")));
	}

	/**
	 * Runs `code` deterministically, with the caller answering its calls in `seq` order: the same script, start time,
	 * seed, tools, globals, and store, answered with the same results, makes the same calls. Never rejects for script
	 * failures; abort through `options.signal`.
	 * @deprecated Use `begin()` and `resume()`: a run the host drives and saves, instead of one it replays.
	 */
	start(code: string, options: CodemodeRunOptions): CodemodeRun {
		if (this.closed) throw new Error("Sandbox is closed");
		if (!Number.isFinite(options.startedAt) || options.startedAt < 0) {
			throw new Error("startedAt must be a non-negative number of milliseconds since the epoch");
		}
		if (!Number.isInteger(options.seed) || options.seed < 0 || options.seed > 0xffffffff) {
			throw new Error("seed must be a 32-bit unsigned integer");
		}
		const declared = options.tools ?? [];
		if (new Set(declared.map((tool) => tool.name)).size !== declared.length) {
			throw new Error("Tool names must be unique");
		}
		const tools = declared.map((tool) => ({
			name: tool.name,
			jsName: tool.jsName ?? toCodemodeIdentifier(tool.name),
			description: tool.description ?? "",
		}));
		if (new Set(tools.map((tool) => tool.jsName)).size !== tools.length) {
			throw new Error("Tool script names must be unique");
		}
		const globals = options.globals ?? [];
		checkGlobals(globals);
		const scope: CodemodeScope = {
			tools,
			globals: globals.map((global) => ({ name: global.name, spread: global.spread === true })),
			store: options.store ?? {},
			...(this.missingToolHint === undefined ? {} : { missingToolHint: this.missingToolHint }),
		};
		const origin = { startedAt: options.startedAt, seed: options.seed };
		const stop = new AbortController();
		this.started.add(stop);
		const limits = `heap ${this.limits.memoryLimitBytes ?? "none"}, fuel ${this.limits.fuel ?? "default"}`;
		const run = startRun(
			(signal) => this.open(scope, { kind: "begin", code, origin }, { signal }),
			async () => `${await this.engineName()}, ${limits}`,
			options,
			stop,
		);
		void run.result.finally(() => this.started.delete(stop));
		return run;
	}

	/** @deprecated Pass `tools` to the constructor. Throws if a tool with the same name is already registered. */
	registerTool(tool: CodemodeTool): void {
		deprecated("registerTool()", "the `tools` option");
		this.addTool(tool);
	}

	/** @deprecated Pass `tools` to the constructor. Removes a tool; whether it was registered. */
	unregisterTool(name: string): boolean {
		deprecated("unregisterTool()", "the `tools` option");
		return this.toolsByName.delete(name);
	}

	/** @deprecated The tools given to the constructor. */
	get tools(): CodemodeTool[] {
		return [...this.toolsByName.values()];
	}

	/** @deprecated The globals given to the constructor. */
	get globals(): CodemodeTool[] {
		return [...this.globalsByName.values()];
	}

	/** Starts a run of `start` that reaches `scope` where this sandbox runs VMs. */
	protected abstract open(scope: CodemodeScope, start: RunStart, options: OpenOptions): Promise<VmRun>;

	/** The engine `start()`'s fingerprint names: `djs <build hash>`, or what stands for it where the VM is remote. */
	protected abstract engineName(): Promise<string>;

	/** Runs one `execute()`'s script to its outcome (its `calls` are left empty): a run opened here, driven. */
	protected async runScript(code: string, scope: CodemodeScope, host: VmHost): Promise<CodemodeResult> {
		let vm: CodemodeDrivenRun;
		try {
			vm = await this.open(scope, { kind: "begin", code }, { signal: host.signal });
		} catch (error) {
			// Ended before its VM started (deadline, abort, close()): none starts.
			if (host.signal.aborted) return failed(host.signal.reason as CodemodeError, []);
			return failed({ kind: "sandbox", message: `Failed to start the VM: ${errorMessage(error)}` }, []);
		}
		try {
			return await drive(vm, host);
		} finally {
			vm.dispose();
		}
	}

	private addTool(tool: CodemodeTool): void {
		if (this.toolsByName.has(tool.name)) throw new Error(`Tool "${tool.name}" is already registered`);
		this.toolsByName.set(tool.name, tool);
	}

	/** A run handed to the host, which `close()` disposes; one that opened while the sandbox closed goes at once. */
	private track(run: VmRun): CodemodeDrivenRun {
		if (this.closed) {
			run.dispose();
			throw new Error("Sandbox is closed");
		}
		const tracked = new TrackedRun(run, this.runs);
		this.runs.add(tracked);
		return tracked;
	}
}

/** A run `begin()` or `resume()` made: its `dispose()` also forgets it, so a long-lived sandbox does not keep it. */
class TrackedRun implements CodemodeDrivenRun {
	private readonly run: VmRun;
	private readonly runs: Set<TrackedRun>;

	constructor(run: VmRun, runs: Set<TrackedRun>) {
		this.run = run;
		this.runs = runs;
	}

	get calls(): readonly CodemodeHostCall[] {
		return this.run.calls;
	}

	get result(): CodemodeResult | undefined {
		return this.run.result;
	}

	get output(): readonly CodemodeOutputItem[] {
		return this.run.output;
	}

	get dropped(): readonly CodemodeHostCall[] {
		return this.run.dropped;
	}

	settle(id: number, outcome: CodemodeOutcome): void {
		this.run.settle(id, outcome);
	}

	advance(signal?: AbortSignal): Promise<void> {
		return this.run.advance(signal);
	}

	save(): Promise<CodemodeSave> {
		return this.run.save();
	}

	dispose(): void {
		this.runs.delete(this);
		this.run.dispose();
	}
}

/** What `execute()` asks of the host while it runs a script: the stop signal, running calls, recording dropped ones. */
export interface VmHost {
	/** Aborted when the execution is over; its reason is the {@link CodemodeError} to end with. */
	readonly signal: AbortSignal;
	/** Runs one call of the script. Never rejects: a failed call is an `ok: false` outcome. */
	call(call: CodemodeHostCall): Promise<CodemodeOutcome>;
	/** A call the script made but no longer awaited when it ended, never run: recorded as cancelled. */
	dropped(call: CodemodeHostCall): void;
}

/**
 * Drives a run to its end: hands each new call to `host.call`, applies the outcomes in the order they arrive, and
 * stops with `host.signal`. Between steps it lets the event loop run every {@link YIELD_MS}: a step yields only while
 * it computes, and a script that loops over a tool answering at once (`for (;;) await tools.tick()`) would otherwise
 * chain steps in microtasks and starve the host's timers, its deadline included.
 */
export async function drive(vm: CodemodeDrivenRun, host: VmHost): Promise<CodemodeResult> {
	const { signal } = host;
	let yielded = performance.now();
	const asked = new Set<number>();
	const ready = new Map<number, CodemodeOutcome>();
	let wake: (() => void) | undefined;
	const onStop = () => wake?.();
	signal.addEventListener("abort", onStop);
	try {
		await vm.advance(signal);
		while (vm.result === undefined) {
			for (const call of vm.calls) {
				if (asked.has(call.id)) continue;
				asked.add(call.id);
				void host.call(call).then((outcome) => {
					ready.set(call.id, outcome);
					wake?.();
				});
			}
			if (ready.size === 0 && !signal.aborted) {
				await new Promise<void>((resolve) => {
					wake = resolve;
				});
			}
			wake = undefined;
			signal.throwIfAborted();
			for (const [id, outcome] of ready) vm.settle(id, outcome);
			ready.clear();
			if (performance.now() - yielded >= YIELD_MS) {
				await nextMacrotask();
				yielded = performance.now();
				signal.throwIfAborted();
			}
			await vm.advance(signal);
		}
		for (const call of vm.dropped) if (!asked.has(call.id)) host.dropped(call);
		return vm.result;
	} catch (error) {
		if (signal.aborted) return failed(signal.reason as CodemodeError, vm.output);
		return failed({ kind: "sandbox", message: errorMessage(error) }, vm.output);
	} finally {
		signal.removeEventListener("abort", onStop);
	}
}

/** A macrotask: `setImmediate` where there is one (Node, Bun), else a zero timeout, which Node would clamp to 1 ms. */
function nextMacrotask(): Promise<void> {
	// Feature detection: Workers and browsers have no `setImmediate`.
	if (typeof setImmediate === "function") return new Promise((resolve) => setImmediate(resolve));
	return new Promise((resolve) => setTimeout(resolve, 0));
}

/** A failed result with the output so far. */
export function failed(error: CodemodeError, output: readonly CodemodeOutputItem[]): CodemodeResult {
	return { ok: false, error, output: [...output], calls: [] };
}

/** The message of a thrown value. */
export function errorMessage(error: unknown): string {
	return error instanceof Error ? error.message : String(error);
}

/** Tools under the identifiers scripts use; the first tool wins when two names normalize to the same identifier. */
function byIdentifier(tools: Iterable<CodemodeTool>): CodemodeScope["tools"][number][] {
	const named: CodemodeScope["tools"][number][] = [];
	const jsNames = new Set<string>();
	for (const tool of tools) {
		const jsName = toCodemodeIdentifier(tool.name);
		if (jsNames.has(jsName)) continue;
		jsNames.add(jsName);
		named.push({ name: tool.name, jsName, description: tool.description ?? "" });
	}
	return named;
}

const IDENTIFIER = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
const RESERVED_GLOBALS: ReadonlySet<string> = new Set([...BUILTIN_GLOBALS, "globalThis"]);

/** Checks global names: identifiers or `namespace.member`, not shadowing a built-in global or each other. */
function checkGlobals(globals: readonly { name: string }[]): void {
	const names = new Set<string>();
	const namespaces = new Set<string>();
	for (const global of globals) {
		const parts = global.name.split(".");
		if (parts.length > 2 || !parts.every((part) => IDENTIFIER.test(part)) || RESERVED_GLOBALS.has(parts[0]!)) {
			throw new Error(`Invalid global name "${global.name}"`);
		}
		if (names.has(global.name)) throw new Error(`Global "${global.name}" is given twice`);
		if (parts.length === 2) namespaces.add(parts[0]!);
		names.add(global.name);
	}
	for (const name of namespaces) {
		if (names.has(name)) throw new Error(`Global "${name}" conflicts with the namespace "${name}"`);
	}
}

/**
 * Checks modules: specifiers not empty and unique, tool names unique within a module. A specifier may not be a
 * built-in global or a global's namespace: djs gives a namespace import of such a specifier the namespace instead.
 */
function checkModules(modules: readonly CodemodeModule[], globals: readonly { name: string }[]): void {
	const namespaces = new Set(
		globals.filter((global) => global.name.includes(".")).map((global) => global.name.split(".")[0]!),
	);
	const specifiers = new Set<string>();
	for (const { specifier, tools } of modules) {
		if (specifier === "" || RESERVED_GLOBALS.has(specifier) || namespaces.has(specifier)) {
			throw new Error(`Invalid module specifier "${specifier}"`);
		}
		if (specifiers.has(specifier)) throw new Error(`Module "${specifier}" is given twice`);
		specifiers.add(specifier);
		const names = new Set<string>();
		for (const tool of tools) {
			if (names.has(tool.name)) throw new Error(`Tool "${tool.name}" is given twice in module "${specifier}"`);
			names.add(tool.name);
		}
	}
}

/** The record of a tool call for `result.calls`, cancelled until it ends. */
function toolRecord(call: CodemodeHostCall): CodemodeCall {
	return {
		name: call.name,
		...(call.module === undefined ? {} : { module: call.module }),
		status: "cancelled",
		durationMs: 0,
	};
}

interface PendingCall {
	record: CodemodeCall | undefined;
	startedAt: number;
	controller: AbortController;
}

/** One `execute()`: its deadline, its abort, and the script's calls, run here while it drives the VM. */
class Execution {
	private readonly tools: ReadonlyMap<string, CodemodeTool>;
	private readonly modules: ReadonlyMap<string, ReadonlyMap<string, CodemodeTool>>;
	private readonly globals: ReadonlyMap<string, CodemodeTool>;
	private readonly stop = new AbortController();
	private readonly signal: AbortSignal | undefined;
	private readonly timer: ReturnType<typeof setTimeout> | undefined;
	private readonly calls: CodemodeCall[] = [];
	private readonly pending = new Map<number, PendingCall>();
	private result: Promise<CodemodeResult> | undefined;

	constructor(
		tools: ReadonlyMap<string, CodemodeTool>,
		modules: ReadonlyMap<string, ReadonlyMap<string, CodemodeTool>>,
		globals: ReadonlyMap<string, CodemodeTool>,
		timeoutMs: number,
		signal: AbortSignal | undefined,
	) {
		this.tools = tools;
		this.modules = modules;
		this.globals = globals;
		this.signal = signal;
		if (Number.isFinite(timeoutMs)) {
			this.timer = setTimeout(
				() => this.end({ kind: "timeout", message: `Execution timed out after ${timeoutMs} ms` }),
				timeoutMs,
			);
		}
		if (signal?.aborted) this.onAbort();
		else signal?.addEventListener("abort", this.onAbort, { once: true });
	}

	/** Runs the script with this execution as its host. Never rejects. */
	run(runScript: (host: VmHost) => Promise<CodemodeResult>): Promise<CodemodeResult> {
		const { signal } = this.stop;
		const host: VmHost = {
			signal,
			call: (call) => this.call(call),
			dropped: (call) => {
				if (call.target === "tool") this.calls.push(toolRecord(call));
			},
		};
		const outcome = signal.aborted
			? Promise.resolve(failed(signal.reason as CodemodeError, []))
			: runScript(host).catch((error: unknown) => failed({ kind: "sandbox", message: errorMessage(error) }, []));
		this.result = outcome.then((result) => this.finish(result));
		return this.result;
	}

	/** Ends the execution with `aborted`; resolves with its result. */
	abort(message: string): Promise<CodemodeResult> {
		this.end({ kind: "aborted", message });
		return this.result!;
	}

	private readonly onAbort = (): void => {
		const reason: unknown = this.signal?.reason;
		this.end({ kind: "aborted", message: reason instanceof Error ? reason.message : "Execution aborted" });
	};

	/** The first error wins. */
	private end(error: CodemodeError): void {
		if (!this.stop.signal.aborted) this.stop.abort(error);
	}

	private async call(call: CodemodeHostCall): Promise<CodemodeOutcome> {
		// An imported tool is its module's, whatever `tools` or other modules have under its name.
		const fn =
			call.target === "global"
				? this.globals.get(call.name)
				: call.module === undefined
					? this.tools.get(call.name)
					: this.modules.get(call.module)?.get(call.name);
		const record = call.target === "tool" ? toolRecord(call) : undefined;
		if (record) this.calls.push(record);
		const pending: PendingCall = { record, startedAt: performance.now(), controller: new AbortController() };
		this.pending.set(call.id, pending);
		let outcome: CodemodeOutcome;
		try {
			if (fn === undefined) throw new Error(`Unknown function "${call.name}"`);
			outcome = { ok: true, value: await fn.execute(call.args, { signal: pending.controller.signal }) };
		} catch (error) {
			outcome = { ok: false, message: errorMessage(error) };
		}
		// Cancelled by finish(): the record keeps "cancelled".
		if (this.pending.delete(call.id) && record) {
			record.status = outcome.ok ? "ok" : "error";
			record.durationMs = performance.now() - pending.startedAt;
		}
		return outcome;
	}

	private finish(result: CodemodeResult): CodemodeResult {
		clearTimeout(this.timer);
		this.signal?.removeEventListener("abort", this.onAbort);
		// The VM is gone: nothing waits for the stop signal any more.
		this.end({ kind: "aborted", message: "Execution finished" });
		const now = performance.now();
		for (const pending of this.pending.values()) {
			if (pending.record) pending.record.durationMs = now - pending.startedAt;
			pending.controller.abort();
		}
		this.pending.clear();
		return { ...result, calls: this.calls };
	}
}
