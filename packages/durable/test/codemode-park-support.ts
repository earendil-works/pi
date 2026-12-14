// A chat for code mode's park (spec §7.6, "Parking"): code mode with counters on what a park costs, tools a gate parks
// until a test answers, and helpers that read what the Harness committed. Also loaded outside vitest, by the process
// a kill test forks (test/fixtures/codemode-park-process.ts), so it imports nothing of vitest.
import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import { type AssistantMessage, fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/pi-ai";
import { CodemodeSandbox } from "@earendil-works/pi-codemode";
import {
	type DocumentWatch,
	defineExtension,
	defineSignal,
	defineTool,
	type Harness,
	type LiveState,
	type NestedToolCall,
	type SignalResult,
	type Storage,
	type StorageWrite,
	type TaskId,
	type ToolExecutionApi,
	type ToolRegistration,
	ToolResultEntry,
	ToolTask,
	type ToolTaskInput,
} from "@earendil-works/pi-durable";
import { bool, obj, opt, str } from "@earendil-works/pi-schema";
import {
	type CodemodeGlobal,
	CodemodeJournalDoc,
	CodemodeRunDoc,
	createCodemodeExtension,
	createCodemodeTool,
} from "../src/codemode/codemode.ts";
import { allEntries, chatSetup, openChat } from "./chat-support.ts";
import { addHooks } from "./harness-support.ts";
import { ControlledStorage, context } from "./session-support.ts";
import { aborted, type Deferred, deferred, eventually } from "./task-support.ts";

/** The answer a gate waits for, under the key `ok` of the gated call's task. */
export const Answer = defineSignal({ name: "test.answer", version: 1, schema: obj({ allow: bool() }) });

/** The signal the `parker` tool sleeps on in `execute()`, under the key `go`. */
export const Go = defineSignal({ name: "test.go", version: 1, schema: obj({ text: str() }) });

const Label = obj({ label: opt(str()) });

export const DONE = fauxAssistantMessage([fauxText("done")]);

/** The model's tool-calling answer: one code mode call with `code`. */
export function script(code: string): AssistantMessage {
	return fauxAssistantMessage([fauxToolCall("codemode", { code }, { id: "s1" })], { stopReason: "toolUse" });
}

/** What a park costs and what ran, counted where it happens. */
export type Counters = {
	/** VMs started (`sandbox.start()`), and VMs whose run ended (its `result` settled). */
	vmStarts: number;
	vmEnds: number;
	/** `pi.live` watches code mode acquired. */
	watches: number;
	/** Reads of the watched `pi.live` value: one per nested slot status a park check looks up. */
	slotReads: number;
	/** Nested calls code mode started or found again by key (`api.executeTool()`). */
	executeTools: number;
	/** Runs of a tool's body, by label: the effects a park must never repeat. */
	effects: Map<string, number>;
	/** Each pass of the gate: `<label>:<pass>`, `pass` one of `park`, `allow`, `deny`. */
	passes: string[];
	/** The gated calls' tasks by label, as their gate saw them. */
	gated: Map<string, TaskId>;
	/** The code mode calls' tasks, one per attempt. */
	attempts: TaskId[];
	/** Runs of the `hold()` global: an effect a park must never repeat. */
	holds: number;
	/** Results a gated call's `afterTool` saw, by label: the place a mailbox withdraws its request. */
	withdrawn: string[];
};

/**
 * A chat with code mode (with its deadline task, as `createCodemodeExtension()` installs it, unless `extension` is
 * false: the tool alone) and these tools, each counting its body's runs in `effects` by label:
 * - `gated` (replay-safe): a gate parks it until `Answer` under `ok` allows or denies it; returns `gated <label>`;
 * - `charge` (not replay-safe): returns `charge <label>` at once, a paid effect a test may gate (`gatedNames`);
 * - `fast`: returns `fast <label>` at once;
 * - `slow`: returns `slow <label>` once `slows.get(label)` resolves (`release(label)`);
 * - `parker` (replay-safe): parks in `execute()` on `Go` under `go`, returns `parker <text>`;
 * - `nesting` (replay-safe): calls `gated` and waits for it, holding its invocation (a grandchild);
 * - `parking` (replay-safe): starts `gated` and parks on it (`wait`), returning its result once woken.
 */
export function parkChat(options: { readonly extension?: boolean; readonly models?: boolean } = {}) {
	const setup = chatSetup();
	/** The Harness clock: tests move it. */
	const clock = { now: 1_000_000 };
	setup.now = () => clock.now;
	const sandbox = new CodemodeSandbox({ memoryLimitBytes: 64 * 1024 * 1024 });
	const counters: Counters = {
		vmStarts: 0,
		vmEnds: 0,
		watches: 0,
		slotReads: 0,
		executeTools: 0,
		effects: new Map(),
		passes: [],
		gated: new Map(),
		attempts: [],
		holds: 0,
		withdrawn: [],
	};
	const start = sandbox.start.bind(sandbox);
	sandbox.start = (code, runOptions) => {
		counters.vmStarts++;
		const run = start(code, runOptions);
		void run.result.then(() => counters.vmEnds++);
		// The run as code mode sees it: its result settles once `beforeRunResult` lets it, as a slow sandbox's would.
		return {
			get finished() {
				return run.finished;
			},
			deliver: (...args) => run.deliver(...args),
			result: run.result.then(async (result) => {
				await hooks.beforeRunResult?.();
				return result;
			}),
		};
	};
	/** Test hooks: before each code mode attempt runs, and before a nested call's handle reaches code mode. */
	const hooks: {
		beforeAttempt?: () => Promise<void>;
		beforeHandle?: (name: string) => Promise<void>;
		/** In each run of the `gated` tool's body, before it answers. */
		gatedBody?: (label: string) => Promise<void>;
		/** In each pass of the gate, before it reads its answer. */
		beforeGate?: (label: string) => Promise<void>;
		/** Before a VM's result reaches code mode, after the run finished. */
		beforeRunResult?: () => Promise<void>;
		/** After code mode acquired its `pi.live` watch, before it gets it. */
		afterWatch?: () => Promise<void>;
		/** After each document read (`api.snapshot()`), with the family member's key, if any. */
		afterSnapshot?: (key: string | undefined) => Promise<void>;
		beforeResult?: (id: TaskId) => Promise<void>;
	} = {};
	const counted = (tool: ToolRegistration): ToolRegistration =>
		tool.name !== "codemode"
			? tool
			: {
					...tool,
					execute: async (args, api, callContext) => {
						counters.attempts.push(api.taskId);
						await hooks.beforeAttempt?.();
						return tool.execute(args, instrument(api, counters, hooks), callContext);
					},
				};
	/** Globals: `note(value)` answers its argument (journaled, counted in `notes`); `hold()` answers once `held` resolves. */
	const notes: unknown[] = [];
	let held = deferred<string>();
	const globals: CodemodeGlobal[] = [
		{
			name: "note",
			execute: async (args) => {
				notes.push(args);
				return args as JsonValue;
			},
		},
		{
			name: "hold",
			execute: () => {
				counters.holds++;
				return held.promise;
			},
		},
	];
	const models = options.models === true;
	const codemode = createCodemodeExtension({ sandbox, models, globals });
	setup.registry.install(
		options.extension === false
			? defineExtension({ name: "codemode", tools: [counted(createCodemodeTool({ sandbox, models, globals }))] })
			: { ...codemode, tools: codemode.tools!.map(counted) },
	);
	/** Tool names the gate parks, `gated` and any a test adds. */
	const gatedNames = new Set(["gated"]);
	const effect = (label: string) => counters.effects.set(label, (counters.effects.get(label) ?? 0) + 1);
	const slows = new Map<string, Deferred>();
	const slow = (label: string) => {
		const found = slows.get(label) ?? deferred();
		slows.set(label, found);
		return found;
	};
	const tools: ToolRegistration[] = [
		tool("gated", "safe", async ({ label = "" }) => {
			await hooks.gatedBody?.(label);
			effect(label);
			return text(`gated ${label}`);
		}),
		tool("charge", "unsafe", async ({ label = "" }) => {
			effect(label);
			return text(`charge ${label}`);
		}),
		tool("fast", "unsafe", async ({ label = "" }) => {
			effect(label);
			return text(`fast ${label}`);
		}),
		tool("slow", "unsafe", async ({ label = "" }, _api, callContext) => {
			await Promise.race([slow(label).promise, aborted(callContext.abortSignal!)]);
			effect(label);
			return text(`slow ${label}`);
		}),
		tool("parker", "safe", async ({ label = "" }, api, callContext) => {
			const state = await api.readSignal(Go, "go", callContext);
			if (state?.kind !== "value") return { kind: "sleep", signals: [Go.key("go")] };
			effect(label);
			return text(`parker ${state.value.text}`);
		}),
		tool("nesting", "safe", async ({ label = "" }, api, callContext) => {
			const nested = await api.executeTool("gated", { label }, callContext, { key: "g" });
			return text(`nesting ${String(nested.structuredOutput)}`);
		}),
		tool("parking", "safe", async ({ label = "" }, api, callContext) => {
			const nested = await api.executeTool("gated", { label }, callContext, { key: "g", wait: false });
			if (api.wake === undefined) return { kind: "wait", on: [nested.taskId], policy: "any" };
			return text(`parking ${String((await nested.result(callContext)).structuredOutput)}`);
		}),
	];
	setup.registry.install(defineExtension({ name: "test-tools", tools }));
	addHooks(setup.registry, ToolTask, {
		beforeTool: async (call, api, hookContext) => {
			if (!gatedNames.has(call.name)) return undefined;
			const label = String(call.arguments.label ?? "");
			await hooks.beforeGate?.(label);
			const state = await api.readSignal(Answer, "ok", hookContext);
			const pass = state === undefined ? "park" : state.kind === "value" && state.value.allow ? "allow" : "deny";
			counters.passes.push(`${label}:${pass}`);
			counters.gated.set(label, api.taskId);
			if (state === undefined) return { sleep: { signals: [Answer.key("ok")] } };
			return pass === "allow" ? undefined : { block: "denied" };
		},
		afterTool: (call, result) => {
			if (call.name === "gated" && result.isError === true) counters.withdrawn.push(String(call.arguments.label));
			return undefined;
		},
	});
	return {
		setup,
		sandbox,
		counters,
		clock,
		hooks,
		notes,
		gatedNames,
		release: (label: string) => slow(label).resolve(),
		/** Answer every `hold()` waiting now with `value`; later ones wait again. */
		unhold: (value: string) => {
			held.resolve(value);
			held = deferred();
		},
	};
}

export type ParkChat = ReturnType<typeof parkChat>;

function tool(
	name: string,
	replay: "safe" | "unsafe",
	execute: ToolRegistration<typeof Label>["execute"],
): ToolRegistration {
	return defineTool({ name, description: name, parameters: Label, replay, execute }) as ToolRegistration;
}

function text(value: string) {
	return { output: [{ type: "text" as const, text: value }] };
}

/** `api` with counted calls and the test's hooks; spread, as a wrapper passes it on. */
function instrument(
	api: ToolExecutionApi,
	counters: Counters,
	hooks: ReturnType<typeof parkChat>["hooks"],
): ToolExecutionApi {
	return {
		...api,
		watchDoc: (async (...args: Parameters<ToolExecutionApi["watchDoc"]>) => {
			counters.watches++;
			const watch = (await (api.watchDoc as (...a: unknown[]) => Promise<unknown>)(...args)) as
				| DocumentWatch<LiveState>
				| undefined;
			if (watch === undefined) return undefined;
			await hooks.afterWatch?.();
			// Its value counted at each read: code mode reads it once per slot status it looks up.
			return {
				get value() {
					counters.slotReads++;
					return watch.value;
				},
				start: (listener: Parameters<typeof watch.start>[0]) => watch.start(listener),
				stop: () => watch.stop(),
				closed: watch.closed,
			};
		}) as ToolExecutionApi["watchDoc"],
		snapshot: (async (...args: unknown[]) => {
			const value = await (api.snapshot as (...a: unknown[]) => Promise<unknown>)(...args);
			await hooks.afterSnapshot?.(args.length === 4 ? (args[2] as string) : undefined);
			return value;
		}) as ToolExecutionApi["snapshot"],
		executeTool: (async (...args: Parameters<ToolExecutionApi["executeTool"]>) => {
			counters.executeTools++;
			const made = (await (api.executeTool as (...a: unknown[]) => Promise<unknown>)(...args)) as NestedToolCall;
			await hooks.beforeHandle?.(args[0]);
			return {
				taskId: made.taskId,
				result: async (resultContext: Context) => {
					await hooks.beforeResult?.(made.taskId);
					return made.result(resultContext);
				},
			};
		}) as ToolExecutionApi["executeTool"],
	};
}

/**
 * Memory storage that runs `onGatedPark` once, synchronously as memory adopts the commit that parks a gated call: after
 * that commit, before any watch delivers it (deliveries run later), so before code mode can see the call parked.
 */
export class GatedParkStorage extends ControlledStorage {
	onGatedPark: (() => void) | undefined;

	override commit(...[batches, receive, commitContext]: Parameters<ControlledStorage["commit"]>) {
		const step = (index: number, seq: Parameters<typeof receive>[1]): void => {
			receive(index, seq);
			const run = this.onGatedPark;
			if (run !== undefined && batches[index]!.some(parksGated)) {
				this.onGatedPark = undefined;
				run();
			}
		};
		return super.commit(batches, step, commitContext);
	}
}

function parksGated(write: StorageWrite): boolean {
	if (write.type !== "task" || write.value.state.status !== "sleeping") return false;
	const input = write.value.input as ToolTaskInput;
	return input.kind === "nested" && input.call.name === "gated";
}

/** Open the chat over `storage`, scheduling on. */
export async function openPark(chat: ParkChat, storage: Storage) {
	const opened = await openChat(storage, chat.setup);
	opened.harness.resume();
	return opened;
}

/** The code mode call's task: the newest model-issued tool call. */
export async function scriptTask(harness: Harness): Promise<TaskId> {
	return (await findScriptTask(harness))!;
}

async function findScriptTask(harness: Harness): Promise<TaskId | undefined> {
	const tasks = (await harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 1000), context)).items;
	// The newest: a conversation's earlier runs left theirs.
	return tasks.findLast((task) => (task.input as ToolTaskInput).kind === "model")?.id;
}

/** Every nested call's task by its label, in creation order, whatever its state. */
export async function nestedByLabel(harness: Harness): Promise<Map<string, TaskId>> {
	const tasks = (await harness.commit((tx) => tx.scanTasks({ kind: ToolTask.definition.name }, 1000), context)).items;
	const found = new Map<string, TaskId>();
	for (const task of tasks) {
		const input = task.input as ToolTaskInput;
		if (input.kind === "nested") found.set(`${input.call.name}:${String(input.call.arguments.label ?? "")}`, task.id);
	}
	return found;
}

/** The task's status, `undefined` for none. */
export async function statusOf(harness: Harness, id: TaskId): Promise<string | undefined> {
	return (await harness.getTask(id, context))?.state.status;
}

/** Whether the code mode call is parked: its task `waiting` with no invocation, and the Session inactive. */
export async function parkedCall(harness: Harness): Promise<{ on: readonly TaskId[] } | undefined> {
	const task = await findScriptTask(harness);
	const record = task === undefined ? undefined : await harness.getTask(task, context);
	return record?.state.status === "waiting" ? { on: record.state.on } : undefined;
}

/** Wait (on Harness state, flushing turns) until the code mode call is parked on exactly `count` tasks. */
export async function untilParked(harness: Harness, count: number): Promise<readonly TaskId[]> {
	let parked: { on: readonly TaskId[] } | undefined;
	await eventually(async () => {
		parked = await parkedCall(harness);
		return parked?.on.length === count && !harness.wake().active;
	});
	return parked!.on;
}

/** Deliver the gate's answer to the gated call `label`. */
export async function answer(harness: Harness, label: string, allow = true): Promise<SignalResult> {
	const id = (await nestedByLabel(harness)).get(`gated:${label}`)!;
	return harness.signal(id, Answer, "ok", { allow }, context);
}

/** The journal's entries: VM call IDs in delivery order. */
export async function journalIds(harness: Harness, task: TaskId): Promise<number[] | undefined> {
	return (await harness.snapshot(CodemodeJournalDoc, task, context))?.entries.map((entry) => entry.id);
}

/** Whether the call stored an outcome. */
export async function hasResult(harness: Harness, task: TaskId): Promise<boolean> {
	return (await harness.snapshot(CodemodeRunDoc, task, context))?.result !== undefined;
}

/** The code mode call's result text without its header, and whether it is an error. */
export async function scriptResult(harness: Harness): Promise<{ text: string; isError: boolean }> {
	const root = (await harness.conversation(1 as never, context))!;
	const entry = (await allEntries(root)).find((candidate) => ToolResultEntry.is(candidate))!;
	const message = entry.model![0]!;
	if (message.role !== "toolResult") throw new Error("not a tool result");
	return {
		text: message.content
			.map((item) => (item.type === "text" ? item.text : ""))
			.join("")
			.replace(/^Script (completed|failed)\nWall time [\d.]+ seconds\nOutput:\n/, ""),
		isError: message.isError,
	};
}

export { context };
