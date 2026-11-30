/**
 * One execution of the code mode tool on djs: a first run, or a resume after a restart or a wake. No journal and no
 * replay: the script's state is its latest snapshot.
 *
 * Problem: a script is in-memory VM state. A restart while
 *
 *     const results = await Promise.all(paths.map((path) => tools.read({ path })));
 *
 * waits for the last of 200 reads would lose the script and every read it made.
 *
 * Solution:
 * - Before a call leaves the VM (it launches) and before the script parks, the idle run is saved as a snapshot into
 *   `pi.codemode.saved`. A nested call exists only if a saved snapshot made it, so a restart from the snapshot makes the same
 *   calls under the same keys (`c<id>`) and finds them again.
 * - A result lives in its nested call's task. A restart resumes the snapshot, finds each open call's task by key and
 *   takes its stored result. Results applied after the last save are applied again; what the script did with them had
 *   no effect outside the VM yet (new calls wait for the next save).
 * - Each save also appends the results the run applied since the previous one to `pi.codemode.deliveries`: a tool's
 *   without its outcome (its task has it), a global's in full. When a newer djs refuses the snapshot, the script is begun
 *   again from these, its tools' outcomes read back from their tasks: no call runs again.
 * - While the script waits on its calls longer than `parkAfterMs`, the tool parks (`wait` on those calls' tasks,
 *   policy `any`) and its VM is gone. The wake runs `execute()` again, which resumes the snapshot.
 *
 * A call started under another code mode version cannot resume: it ends with an error result that asks for the script
 * to be run again.
 */
import type { Context } from "@earendil-works/chord/context";
import { ownedSlice } from "@earendil-works/chord/delta";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import { toCodemodeIdentifier } from "@earendil-works/pi-codemode/declarations";
import type {
	CodemodeDelivery,
	CodemodeDrivenRun,
	CodemodeHostCall,
	CodemodeOutcome,
	CodemodeResult,
	CodemodeSave,
	CodemodeSaved,
	CodemodeScope,
} from "@earendil-works/pi-codemode/portable";
import { parseCodemodeSource } from "@earendil-works/pi-codemode/source";
import { defineDoc } from "../documents.ts";
import type { ExecutionEnv } from "../env/index.ts";
import { errorMessage } from "../errors.ts";
import { NestedCallDoc, type ToolTaskInput } from "../harness/tool.ts";
import type {
	NestedToolExecutionResult,
	ToolDiagnostic,
	ToolExecutionApi,
	ToolExecutionResult,
	ToolPark,
} from "../harness/types.ts";
import type { JsonObject, TaskId, Tx } from "../types.ts";
import {
	CODEMODE_MODULE_VERSION,
	type CodemodeNestedCall,
	CodemodeRunDoc,
	CodemodeStoreDoc,
	type CodemodeToolDetails,
	type CodemodeToolOptions,
	DISCOVERY_GLOBALS,
	declaredScope,
	discover,
	errorResult,
	OUTPUT_LIMITS,
	outcomeOf,
	type Start,
} from "./codemode.ts";
import {
	CATALOG_GLOBALS,
	CODEMODE_INTERNAL_PREFIX,
	catalogCall,
	GENERATE_IMAGES_TOOL,
	MAX_CONCURRENT_MODEL_CALLS,
	MODEL_CALLS,
} from "./models.ts";
import { DEFAULT_MAX_OUTPUT_TOKENS, formatResult, type OutputFile } from "./output.ts";

type SavedState = {
	/** The script at its latest idle point: a `CodemodeSaved`, as JSON (its store writes are JSON values). */
	saved?: JsonObject;
	/** The script held a value a snapshot cannot write: it ran in memory only, and cannot resume. */
	unsaved?: true;
	/** The `details` rows as of the snapshot, so a resumed script's result still lists the calls it finished before. */
	rows?: CodemodeNestedCall[];
	/** The truncation warnings as of the snapshot, for the same reason. */
	truncations?: Truncations;
};

/** Schema-less calls whose text the tool truncated: the first few in call order with their message, and how many. */
type Truncations = { examples: { id: number; message: string }[]; ids: number[] };

/** The latest snapshot of a code mode call's script, scoped to its task and gone when it settles. */
export const CodemodeSavedDoc = defineDoc<SavedState>({
	kind: "pi.codemode.saved",
	version: 1,
	scope: "task",
	initial: () => ({}),
	// Each save replaces the whole snapshot: keep few deltas.
	checkpointWhen: (_value, _ops, { deltasSinceBase }) => deltasSinceBase >= 4,
});

/**
 * A result a saved run applied, a `CodemodeDelivery` as JSON: a tool call's without its outcome (`task`: its nested
 * task under key `c<id>` keeps it), any other in full (`kept`: a global's, a model call's).
 */
type StoredDelivery = { kind: "task"; delivery: JsonObject } | { kind: "kept"; delivery: JsonObject };

/** Every result a code mode call's saves recorded, in order; the fallback when a newer djs refuses its snapshot. */
export const CodemodeDeliveriesDoc = defineDoc<{ entries: StoredDelivery[] }>({
	kind: "pi.codemode.deliveries",
	version: 1,
	scope: "task",
	initial: () => ({ entries: [] }),
	// Saves only append; the document retires with its task.
	checkpointWhen: () => false,
});

/** How long a script waits on its calls before it parks. */
const DEFAULT_PARK_AFTER_MS = 1000;

const ARGS_PREVIEW_CHARS = 200;
const ERROR_PREVIEW_CHARS = 500;
const MAX_TRUNCATION_EXAMPLES = 5;
const MAX_TRUNCATION_MESSAGE_CHARS = 2048;

/** How a script finds a tool it misnamed. */
const MISSING_TOOL_HINT = "ALL_TOOLS lists every tool; searchTools(query) finds tools by topic.";

/** The reason a step stops at the script's deadline. */
const DEADLINE = new Error("The script's deadline passed");

/** One execution of the code mode tool. */
export class CodemodeCall {
	private readonly options: CodemodeToolOptions;
	private readonly api: ToolExecutionApi;
	private readonly context: Context;
	private start!: Start;
	/** Results that arrived, by call id, not yet applied. */
	private readonly ready = new Map<number, CodemodeOutcome>();
	/** Calls being answered. */
	private readonly answering = new Set<number>();
	/** Each open tool call's nested task. */
	private readonly tasks = new Map<number, TaskId>();
	/** The script's tool calls for `details`, by VM call id. */
	private readonly rows = new Map<number, CodemodeNestedCall>();
	/** Only the first few truncated calls in call order, even if they finish (or resume) in another order. */
	private truncations: { id: number; message: string }[] = [];
	/** Every truncated call: a result applied again after a resume is not counted twice. */
	private readonly truncated = new Set<number>();
	private poke: () => void = () => {};
	private failure: unknown;
	/** Set once the script ended or this execution returned: late results have nowhere to go, and waiting model calls start none. */
	private ended = false;
	private unsaved = false;
	/** `models.classify()`/`generateImages()` calls in flight, and those waiting for a slot. */
	private modelCalls = 0;
	private readonly modelWaiters: (() => void)[] = [];
	/** Images `models.generateImages()` returned, to notice a script that never shows them. */
	private generatedImages = 0;

	constructor(options: CodemodeToolOptions, api: ToolExecutionApi, context: Context) {
		this.options = options;
		this.api = api;
		this.context = context;
	}

	/** Runs or resumes the script: its result, or a park while it waits on long nested calls. */
	async execute(source: string): Promise<ToolExecutionResult | ToolPark> {
		const { code, options: sourceOptions } = parseCodemodeSource(source);
		const { api, context } = this;
		type Found = { kind: "done"; done: ToolExecutionResult } | { kind: "run"; start?: Start; saved: SavedState };
		const read = async (tx: Tx): Promise<Found> => {
			const run = await tx.doc(CodemodeRunDoc, api.taskId);
			if (run.result !== undefined) {
				return { kind: "done", done: copyJson(run.result as JsonValue) as ToolExecutionResult };
			}
			const saved = await tx.doc(CodemodeSavedDoc, api.taskId);
			return {
				kind: "run",
				...(run.start === undefined
					? {}
					: { start: copyJson(run.start as unknown as JsonValue) as unknown as Start }),
				saved: copyJson(saved as unknown as JsonValue) as unknown as SavedState,
			};
		};
		let found = await api.commit(read, context);
		if (found.kind === "done") return found.done;
		if (found.start === undefined) {
			// A first run: what the script can reach is fixed now, for every later resume.
			const declared = await declaredScope(this.options, api, context);
			const now = api.now();
			found = await api.commit(async (tx) => {
				const run = await tx.doc(CodemodeRunDoc, api.taskId);
				if (run.start === undefined) {
					const store = await tx.doc(CodemodeStoreDoc, api.conversationId);
					const timeout = sourceOptions.timeoutMs;
					run.start = {
						version: CODEMODE_MODULE_VERSION,
						startedAt: now,
						...(timeout === undefined ? {} : { deadline: now + timeout }),
						...declared,
						maxOutputTokens: sourceOptions.maxOutputTokens ?? DEFAULT_MAX_OUTPUT_TOKENS,
						store: copyJson(store.values as JsonValue) as Record<string, JsonValue>,
					};
				}
				return read(tx);
			}, context);
			if (found.kind === "done") return found.done;
		}
		this.start = found.start!;
		if (this.start.version !== CODEMODE_MODULE_VERSION) {
			return this.decide(
				errorResult(
					"Code mode was upgraded while this script ran, and the script cannot continue on the new version. Run it again.",
				),
			);
		}
		if (this.start.deadline !== undefined && this.start.deadline <= api.now()) {
			return this.decide(errorResult("Script timed out: its deadline passed while it was interrupted."));
		}
		if (found.saved.unsaved === true) {
			return this.decide(
				errorResult("The script was interrupted: it held a value that cannot be saved, so it could not continue."),
			);
		}
		const { saved } = found.saved;
		for (const row of found.saved.rows ?? []) this.rows.set(row.id, row);
		if (found.saved.truncations !== undefined) {
			this.truncations = found.saved.truncations.examples;
			for (const id of found.saved.truncations.ids) this.truncated.add(id);
		}
		const { sandbox } = this.options;
		// A snapshot this djs refuses is begun again from the stored deliveries.
		const vm =
			saved === undefined
				? await sandbox.begin(code, this.scope())
				: await sandbox.resume(this.scope(), saved as unknown as CodemodeSaved, () => this.deliveries());
		try {
			// Every call open in the loaded snapshot may have its nested call already: they are found by key.
			return await this.drive(vm, saved === undefined, Math.max(0, ...vm.calls.map((call) => call.id)));
		} finally {
			this.ended = true;
			vm.dispose();
		}
	}

	/** What the script can reach: the start's tools, globals, and store, and each namespace as a module. */
	private scope(): CodemodeScope {
		return {
			tools: this.start.tools.filter((tool) => tool.hidden !== true),
			globals: this.start.globals,
			store: this.start.store,
			// Each declared namespace is a virtual module: `import { x } from "<namespace>"` calls the tool by its own name.
			modules: this.start.namespaces.map((namespace) => ({
				specifier: namespace.name,
				exports: namespace.tools.map((name) => ({ name: toCodemodeIdentifier(name), tool: name })),
			})),
			missingToolHint: MISSING_TOOL_HINT,
		};
	}

	/**
	 * Run the VM until the script ends or parks: answer its calls, apply their results, save before calls launch.
	 * `launched`: the newest call id a saved snapshot made.
	 */
	private async drive(
		vm: CodemodeDrivenRun,
		fresh: boolean,
		launched: number,
	): Promise<ToolExecutionResult | ToolPark> {
		const { context } = this;
		const parkAfter = this.options.parkAfterMs ?? DEFAULT_PARK_AFTER_MS;
		const stop = new AbortController();
		const onAbort = () => stop.abort(context.abortSignal?.reason);
		if (context.abortSignal?.aborted) onAbort();
		else context.abortSignal?.addEventListener("abort", onAbort, { once: true });
		const deadline = this.start.deadline;
		const timer =
			deadline === undefined
				? undefined
				: setTimeout(() => stop.abort(DEADLINE), Math.max(0, deadline - this.api.now()));
		const onStop = () => this.poke();
		stop.signal.addEventListener("abort", onStop);
		// Whether the VM moved on since the stored snapshot. Saving is needed only before something leaves the VM (a call
		// launches, the script parks): results applied since the last save come back from their nested calls.
		let dirty = fresh;
		try {
			if (fresh) await vm.advance(stop.signal);
			for (;;) {
				stop.signal.throwIfAborted();
				if (this.failure !== undefined) throw this.failure;
				if (vm.result !== undefined) {
					this.ended = true;
					// Calls the script no longer awaits are not launched; those running end with this call (the Harness
					// aborts them). Their rows show them as cancelled.
					for (const call of vm.dropped) {
						const host = this.asTool(call);
						if (host.target === "tool") this.started(host);
					}
					return await this.complete(vm.result);
				}
				const open = vm.calls;
				const newest = open.reduce((max, call) => Math.max(max, call.id), launched);
				if (newest > launched) {
					await this.save(vm);
					launched = newest;
					dirty = false;
				}
				for (const call of open) if (!this.answering.has(call.id)) this.answer(call);
				if (this.ready.size === 0) {
					if (await this.idle(parkAfter, stop.signal)) {
						// Parked scripts cannot watch a deadline: a script with one stays in memory.
						const parkable =
							deadline === undefined && !this.unsaved && open.every((call) => this.tasks.has(call.id));
						if (parkable) {
							if (dirty) {
								await this.save(vm);
								dirty = false;
								if (this.unsaved) continue;
							}
							return { kind: "wait", on: open.map((call) => this.tasks.get(call.id)!), policy: "any" };
						}
					}
					continue;
				}
				for (const id of [...this.ready.keys()].sort((a, b) => a - b)) {
					vm.settle(id, this.ready.get(id)!);
					this.ready.delete(id);
					this.answering.delete(id);
					this.tasks.delete(id);
				}
				dirty = true;
				await vm.advance(stop.signal);
			}
		} catch (error) {
			if (stop.signal.reason !== DEADLINE || context.abortSignal?.aborted) throw error;
			const timeout = deadline! - this.start.startedAt;
			const output = [...vm.output];
			return this.complete({
				ok: false,
				error: { kind: "timeout", message: `Execution timed out after ${timeout} ms` },
				output,
				calls: [],
			});
		} finally {
			clearTimeout(timer);
			context.abortSignal?.removeEventListener("abort", onAbort);
			stop.signal.removeEventListener("abort", onStop);
		}
	}

	/** Waits for a result, the stop signal, or `parkAfter` ms; whether the wait timed out with nothing new. */
	private async idle(parkAfter: number, signal: AbortSignal): Promise<boolean> {
		let timer: ReturnType<typeof setTimeout> | undefined;
		const woken = await new Promise<boolean>((resolve) => {
			this.poke = () => resolve(true);
			if (signal.aborted) resolve(true);
			timer = setTimeout(() => resolve(false), parkAfter);
		});
		clearTimeout(timer);
		return !woken && this.ready.size === 0 && this.failure === undefined;
	}

	/**
	 * Store the idle run as its snapshot. When it cannot be snapshotted, the script goes on in memory only: it is marked unsaved,
	 * never parks, and a restart ends it as interrupted instead of resuming an older snapshot.
	 */
	private async save(vm: CodemodeDrivenRun): Promise<void> {
		if (this.unsaved) return;
		let save: CodemodeSave | undefined;
		try {
			save = await vm.save();
		} catch {
			this.unsaved = true;
		}
		await this.api.commit(async (tx) => {
			const doc = await tx.doc(CodemodeSavedDoc, this.api.taskId);
			if (save === undefined) {
				delete doc.saved;
				doc.unsaved = true;
			} else {
				doc.saved = copyJson(save.saved as unknown as JsonValue) as JsonObject;
				if (save.deliveries.length > 0) {
					const deliveries = await tx.doc(CodemodeDeliveriesDoc, this.api.taskId);
					for (const delivery of save.deliveries) {
						deliveries.entries.push(
							copyJson(this.stored(delivery) as unknown as JsonValue, {
								omitUndefinedProperties: true,
							}) as unknown as StoredDelivery,
						);
					}
				}
			}
			doc.rows = copyJson([...this.rows.values()] as unknown as JsonValue) as unknown as CodemodeNestedCall[];
			if (this.truncated.size > 0) {
				const truncations: Truncations = { examples: this.truncations, ids: [...this.truncated] };
				doc.truncations = copyJson(truncations as unknown as JsonValue) as unknown as Truncations;
			}
		}, this.context);
	}

	/** A delivery as stored: a tool call's without its outcome, which its nested task keeps. */
	private stored(delivery: CodemodeDelivery): StoredDelivery {
		if (delivery.target !== "tool") return { kind: "kept", delivery: delivery as unknown as JsonObject };
		const { outcome: _, ...rest } = delivery;
		return { kind: "task", delivery: rest as unknown as JsonObject };
	}

	/** Every delivery the saves recorded, a tool call's outcome read back from its nested task: what a re-run applies. */
	private async deliveries(): Promise<CodemodeDelivery[]> {
		const { api, context } = this;
		const { entries } = (await api.commit(
			async (tx) => copyJson((await tx.doc(CodemodeDeliveriesDoc, api.taskId)) as unknown as JsonValue),
			context,
		)) as unknown as { entries: StoredDelivery[] };
		const deliveries: CodemodeDelivery[] = [];
		for (const entry of entries) {
			// Stored by `save()` from a `CodemodeDelivery`, the task's without its outcome.
			const delivery = entry.delivery as unknown as CodemodeDelivery;
			if (entry.kind === "kept") {
				deliveries.push(delivery);
				continue;
			}
			const { id, name } = delivery;
			const taskId = (await api.snapshot(NestedCallDoc, api.taskId, `c${id}`, context))?.taskId;
			const input =
				taskId === undefined ? undefined : ((await api.getTask(taskId, context))?.input as ToolTaskInput);
			if (input?.kind !== "nested") throw new Error(`The nested call of result ${id} is gone`);
			// The same key and arguments: the nested call that ran, with its stored result.
			const handle = await api.executeTool(name, input.call.arguments as JsonObject, context, {
				key: `c${id}`,
				wait: false,
			});
			const result = await handle.result(context);
			const structured = this.start.tools.find((tool) => tool.name === name)?.structured === true;
			deliveries.push({ ...delivery, outcome: outcomeOf(name, structured, result) });
		}
		return deliveries;
	}

	/** Answer one call: a tool's by its nested call, found by key after a restart; a global's here. */
	private answer(call: CodemodeHostCall): void {
		this.answering.add(call.id);
		const host = this.asTool(call);
		if (host.target === "tool") this.started(host);
		const running = host.target === "tool" ? this.callTool(host) : this.callGlobal(host);
		running.then(
			(outcome) => {
				if (this.ended) return;
				this.ready.set(call.id, outcome);
				this.poke();
			},
			(error: unknown) => {
				if (this.ended) return;
				this.failure ??= error;
				this.poke();
			},
		);
	}

	/** A call of `models.classify()` or `models.generateImages()` as the call of its internal tool; others as they are. */
	private asTool(call: CodemodeHostCall): CodemodeHostCall {
		const model = call.target === "global" ? MODEL_CALLS[call.name] : undefined;
		if (model === undefined) return call;
		const [modelArg, contextArg] = call.args as unknown[];
		return { ...call, target: "tool", name: model, args: { model: modelArg ?? null, context: contextArg ?? null } };
	}

	/** A tool call as a nested call, keyed by the VM's call id; model calls wait for one of their slots. */
	private async callTool(call: CodemodeHostCall): Promise<CodemodeOutcome> {
		const model = call.name.startsWith(CODEMODE_INTERNAL_PREFIX);
		if (model) {
			await this.modelSlot();
			// The script may have ended while this one waited: a finished script starts no new paid call.
			if (this.ended) {
				this.releaseModelSlot();
				throw new Error("The script has ended");
			}
		}
		let result: NestedToolExecutionResult;
		try {
			const handle = await this.api.executeTool(call.name, (call.args ?? {}) as JsonObject, this.context, {
				key: `c${call.id}`,
				wait: false,
			});
			this.tasks.set(call.id, handle.taskId);
			result = await handle.result(this.context);
		} finally {
			if (model) this.releaseModelSlot();
		}
		if (call.name === GENERATE_IMAGES_TOOL) this.generatedImages += countImages(result.structuredOutput);
		const structured = this.start.tools.find((tool) => tool.name === call.name)?.structured === true;
		// A structured tool's preview may be cut even though its value for scripts is complete.
		if (!structured && !this.ended) this.noteTruncation(call, result.diagnostics);
		const outcome = outcomeOf(call.name, structured, result);
		this.finishRow(call.id, outcome, result);
		return outcome;
	}

	/** `searchTools()` and friends from the start, the model catalog, or a host global. */
	private async callGlobal(call: CodemodeHostCall): Promise<CodemodeOutcome> {
		try {
			if ((DISCOVERY_GLOBALS as readonly string[]).includes(call.name)) {
				return { ok: true, value: discover(this.start, call) };
			}
			if ((CATALOG_GLOBALS as readonly string[]).includes(call.name)) {
				return { ok: true, value: await catalogCall(call.name, call.args, this.api.models, this.context) };
			}
			const global = this.options.globals?.find((candidate) => candidate.name === call.name);
			if (global === undefined) return { ok: false, message: `Unknown global ${call.name}` };
			return { ok: true, value: await global.execute(call.args, this.api, this.context) };
		} catch (error) {
			if (this.context.abortSignal?.aborted) throw error;
			return { ok: false, message: errorMessage(error) };
		}
	}

	private async modelSlot(): Promise<void> {
		if (this.modelCalls >= MAX_CONCURRENT_MODEL_CALLS) {
			await new Promise<void>((resolve) => this.modelWaiters.push(resolve));
		}
		this.modelCalls++;
	}

	private releaseModelSlot(): void {
		this.modelCalls--;
		this.modelWaiters.shift()?.();
	}

	/** The script made a tool call: its row appears, running, also while it waits for a model slot. */
	private started(call: CodemodeHostCall): void {
		if (this.rows.has(call.id)) return;
		const args = call.args === undefined ? "" : (JSON.stringify(call.args) ?? "");
		const name = call.name.startsWith(CODEMODE_INTERNAL_PREFIX)
			? call.name.slice(CODEMODE_INTERNAL_PREFIX.length)
			: call.name;
		this.rows.set(call.id, { id: call.id, name, args: cut(args, ARGS_PREVIEW_CHARS), status: "running" });
	}

	/** The call ended: an error result is an error row, also when the script got its value (bash's nonzero exit). */
	private finishRow(id: number, outcome: CodemodeOutcome, result: NestedToolExecutionResult): void {
		const row = this.rows.get(id);
		if (row === undefined) return;
		row.status = result.isError ? "error" : "ok";
		if (result.durationMs !== undefined) row.durationMs = result.durationMs;
		const errors = result.diagnostics.filter((diagnostic) => diagnostic.severity === "error");
		const error = !outcome.ok ? outcome.message : errors.map((diagnostic) => diagnostic.message).join("\n");
		if (result.isError && error !== "") row.error = cut(error, ERROR_PREVIEW_CHARS);
	}

	/** Keep the tool's own truncation and spill notices off the script value and on the outer result. */
	private noteTruncation(call: CodemodeHostCall, diagnostics: readonly ToolDiagnostic[]): void {
		const truncated = diagnostics.find((note) => note.code === "truncated");
		if (truncated === undefined || this.truncated.has(call.id)) return;
		this.truncated.add(call.id);
		if (this.truncations.length === MAX_TRUNCATION_EXAMPLES) {
			if (call.id > this.truncations[MAX_TRUNCATION_EXAMPLES - 1]!.id) return;
			this.truncations.pop();
		}
		const spill = diagnostics.find((note) => note.code === "full_output");
		let message = cut(`tools.${toCodemodeIdentifier(call.name)}: ${truncated.message}`, MAX_TRUNCATION_MESSAGE_CHARS);
		if (spill !== undefined) message += `\n${cut(spill.message, MAX_TRUNCATION_MESSAGE_CHARS)}`;
		this.truncations.push({ id: call.id, message });
		this.truncations.sort((a, b) => a.id - b.id);
	}

	/** The rows in call order; calls still running when the script ended were cancelled. */
	private details(): CodemodeToolDetails {
		const calls = [...this.rows.values()]
			.sort((a, b) => a.id - b.id)
			.map((row) => (row.status === "running" ? { ...row, status: "cancelled" as const } : row));
		return { calls };
	}

	/** Store an outcome the call decided itself; returns it. */
	private async decide(decided: ToolExecutionResult): Promise<ToolExecutionResult> {
		const result = { ...decided, details: this.details() as unknown as JsonValue };
		await this.api.commit(async (tx) => {
			const run = await tx.doc(CodemodeRunDoc, this.api.taskId);
			run.result ??= copyJson(result as unknown as JsonValue, { omitUndefinedProperties: true }) as JsonObject;
		}, this.context);
		return result;
	}

	/** The script's own outcome, stored with its store writes in one transaction. */
	private async complete(result: CodemodeResult): Promise<ToolExecutionResult> {
		const details = this.details();
		const diagnostics: ToolDiagnostic[] = this.truncations.map(({ message }) => ({
			severity: "warn",
			code: "nested_output_truncated",
			message,
		}));
		const omitted = this.truncated.size - diagnostics.length;
		if (omitted > 0) {
			diagnostics.push({
				severity: "warn",
				code: "nested_output_truncated",
				message: `Additional nested calls with truncated output: ${omitted}.`,
			});
		}
		const formatted = await formatResult(result, {
			generatedImages: this.generatedImages,
			wallMs: this.api.now() - this.start.startedAt,
			maxOutputTokens: this.start.maxOutputTokens,
			calls: details.calls,
			limits: OUTPUT_LIMITS,
			write: this.outputFiles(),
		});
		const tool: ToolExecutionResult = {
			output: formatted.content,
			isError: !result.ok,
			...(diagnostics.length > 0 ? { diagnostics } : {}),
			details: {
				...details,
				...(formatted.fullOutputPath === undefined ? {} : { fullOutputPath: formatted.fullOutputPath }),
			} as unknown as JsonValue,
		};
		const writes = result.ok ? result.storeWrites : undefined;
		return this.api.commit(async (tx) => {
			const run = await tx.doc(CodemodeRunDoc, this.api.taskId);
			if (run.result !== undefined) return run.result as ToolExecutionResult;
			run.result = copyJson(tool as unknown as JsonValue, { omitUndefinedProperties: true }) as JsonObject;
			if (writes !== undefined && (Object.keys(writes.set).length > 0 || writes.delete.length > 0)) {
				const store = await tx.doc(CodemodeStoreDoc, this.api.conversationId);
				for (const key of writes.delete) delete store.values[key];
				for (const [key, value] of Object.entries(writes.set)) store.values[key] = value as JsonValue;
			}
			return tool;
		}, this.context);
	}

	/** Writes the result's files under fixed names into the run's output directory, so a rerun overwrites them. */
	private outputFiles(): OutputFile {
		const env = this.api.env;
		let directory: Promise<string> | undefined;
		return async (name, data) => {
			if (env === undefined) return { kind: "failed", error: "no execution environment" };
			try {
				directory ??= this.outputDir(env);
				const path = `${await directory}/${name}`;
				const written = await env.writeFile(path, data, this.context);
				return written.ok ? { kind: "saved", path } : { kind: "failed", error: written.error.message };
			} catch (error) {
				return { kind: "failed", error: errorMessage(error) };
			}
		};
	}

	/** The run's output directory: the recorded one, else a new temp directory, recorded before any file is written. */
	private async outputDir(env: ExecutionEnv): Promise<string> {
		const recorded = await this.api.commit(
			async (tx) => (await tx.doc(CodemodeRunDoc, this.api.taskId)).outputDir,
			this.context,
		);
		if (recorded !== undefined) return recorded;
		const created = await env.createTempDir("pi-codemode-", this.context);
		if (!created.ok) throw new Error(created.error.message);
		return this.api.commit(async (tx) => {
			const run = await tx.doc(CodemodeRunDoc, this.api.taskId);
			run.outputDir ??= created.value;
			return run.outputDir!;
		}, this.context);
	}
}

function cut(text: string, max: number): string {
	// A copy: the row outlives the arguments or error text it previews.
	return text.length > max ? `${ownedSlice(text, 0, max - 3)}...` : text;
}

/** Image blocks in a `models.generateImages()` result. */
function countImages(value: unknown): number {
	const output = typeof value === "object" && value !== null ? (value as { output?: unknown }).output : undefined;
	return Array.isArray(output) ? output.filter((item) => (item as { type?: unknown })?.type === "image").length : 0;
}
