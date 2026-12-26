import type { Context } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { WatchHandle } from "@earendil-works/chord/watch";
import type {
	Api,
	AssistantMessage,
	CacheRetention,
	ClientIdentity,
	Message,
	Model,
	Models,
	ModelThinkingLevel,
	ThinkingBudgets,
	Tool,
	ToolCall,
	ToolResultMessage,
	Transport,
	Usage,
	UserMessage,
} from "@earendil-works/pi-ai";
import type { Static } from "@earendil-works/pi-schema";
import type { TelemetryContext } from "@earendil-works/pi-telemetry";
import type { ExecutionEnv, ShellOutputSkip, ShellOutputWindow } from "../env/index.ts";
import type { SignalKey, SignalResult, SignalState, SignalToken } from "../signals.ts";
import type {
	CommitOptions,
	ConversationId,
	ConversationOwnership,
	ConversationRecord,
	Cursor,
	DocumentObserver,
	DocumentReader,
	Entry,
	EntryDraft,
	EntryId,
	EntryQuery,
	EntryRecord,
	JoinPolicy,
	JsonObject,
	Observation,
	Observer,
	Page,
	Report,
	Session,
	SetTimer,
	SubmissionId,
	SubmissionNotify,
	SubmissionRecord,
	Task,
	TaskId,
	TaskOptions,
	TaskRecord,
	TaskState,
	Tx,
	TypedEntry,
	WakeReason,
} from "../types.ts";
import type { WithdrawnInput } from "./inbox.ts";
import type { RunFailureReason } from "./live.ts";
import type { TaskGraph, TaskGraphWatch } from "./task-graph.ts";
import type { UsageState } from "./usage.ts";
import type { ConversationView, ConversationWindow } from "./view.ts";

/** Provider and model ID resolved through pi-ai `Models`. */
export type ModelRef = {
	readonly provider: string;
	readonly modelId: string;
};

export type UserInput = UserMessage["content"];

/**
 * The entry an input is placed as, instead of `pi.user`: an application kind, and data the transcript shows, such as its
 * author. Its model message is still the input's user message.
 */
export type InputEntry = { readonly kind: string; readonly data?: JsonValue };

/**
 * Host submission: user input that may start a run, a passive entry write, or a continue: a run without a new user
 * message, for an idle conversation whose context the model still owes an answer (it ends in a user message or tool
 * results, for example after a run that ended without an answer).
 */
export type SubmissionDraft = {
	readonly requestId?: string;
	/**
	 * When the submission settles, deliver `SubmissionSettled` (the settled record) to `notify.taskId` under
	 * `notify.key`, in the settling commit; a delivery the task refuses (`closed`, `not_found`) fails nothing. A
	 * submission that settles before the task sleeps on the key wakes the sleep at once.
	 */
	readonly notify?: SubmissionNotify;
} & (
	| {
			readonly type: "input";
			readonly content: UserInput;
			readonly whenBusy?: "steer" | "followUp" | "reject";
			/**
			 * `reject`: an idle conversation (no run) rejects the input with `ConversationIdle` and writes nothing, so the input
			 * never starts a run of its own. With `whenBusy: "steer"` it steers the current run or is refused; a run that
			 * answered and waits for its `afterRun` tasks is still busy, and such an input queues and starts the next run.
			 */
			readonly whenIdle?: "reject";
			/**
			 * What `Conversation.abort()` and abort cascades do with the input while it is queued: `withdraw` (default)
			 * settles it `unanswered` with reason `aborted`; `keep` leaves it queued, as a failed run leaves its queue under
			 * `afterFailedRun: "keep"`, so the next input places it and that run answers it. For input its sender cannot
			 * take back, such as another agent's message. `Submission.abort()` withdraws it either way.
			 */
			readonly onAbort?: "withdraw" | "keep";
			/** Place the input as this entry; default `pi.user` without data. `pi.` kinds are reserved for pi core. */
			readonly entry?: InputEntry;
	  }
	| {
			readonly type: "write";
			readonly entry: EntryDraft;
			readonly content?: never;
			readonly whenBusy?: never;
			readonly whenIdle?: never;
	  }
	| {
			/**
			 * Start a run on the context as it is, without a user message. Only when idle: a busy conversation rejects it with
			 * `ConversationBusy`, and it never queues. Items kept in `pi.inbox` are placed first and join the run. A context
			 * with nothing to answer (empty, or ending in an answer, also a text answer cut off at its output limit) ends the
			 * run without a request, `unanswered` with `nothing_to_answer`. A cut-off answer with tool calls is continued:
			 * its calls never ran, and the context ends in their error results (`missing_result`).
			 */
			readonly type: "continue";
			readonly content?: never;
			readonly entry?: never;
			readonly whenBusy?: never;
			readonly whenIdle?: never;
	  }
);

export type InputSubmissionDraft = Extract<SubmissionDraft, { readonly type: "input" }>;

export type SettledSubmissionRecord = SubmissionRecord & {
	readonly status: "done" | "unanswered";
};

/** Awaitable host object for one durably admitted submission. */
export interface Submission {
	readonly id: SubmissionId;
	status(context: Context): Promise<SubmissionRecord>;
	wait(context: Context): Promise<SettledSubmissionRecord>;
	abort(context: Context): Promise<"aborted" | "already_placed" | "settled">;
}

export type SettledTask<R> = TaskRecord<JsonValue, JsonValue, R> & {
	readonly state: Extract<TaskState<JsonValue, R>, { readonly status: "terminal" }>;
};

/** Erased executable task definition stored in the registry. */
export type AnyTask = {
	readonly definition: {
		readonly name: string;
		readonly version: number;
		readonly initial: unknown;
		readonly phases: Readonly<Record<string, unknown>>;
		readonly abort: unknown;
		readonly migrate?: unknown;
		readonly hooks?: object;
	};
};

/** What `Conversation.abort()` did besides marking tasks. */
export type ConversationAbortResult = {
	/**
	 * The queued inputs it withdrew in its commit, settled `unanswered` with reason `aborted`: the conversation's and those
	 * of the other conversations it reached, each conversation's in ID order. A host can hand them back to their senders.
	 */
	readonly withdrawn: readonly WithdrawnInput[];
};

/** Options of `Conversation.abort()`. */
export type ConversationAbortOptions = {
	/**
	 * Cross background boundaries: mark every live task reached ignoring the background flag when the abort is admitted,
	 * withdraw the queued inputs of every conversation reached, and wait until those tasks are terminal and the
	 * conversation is ordinarily idle. Background work created afterwards is neither marked nor awaited.
	 */
	readonly background?: boolean;
};

/** Hook handler map declared by a task definition. */
export type HooksOf<K> = K extends Task<infer _I, infer _S, infer _R, infer H> ? H : never;

/**
 * Invocation-bound conversation operations for tasks and tools. Rejects after the invocation ends. `submit` and `admit`
 * take any submission, as `Conversation.submit()` and `Conversation.admit()`: a subagent's conversation is an ordinary
 * one, so a tool may also continue it, and a task may admit a submission in the same commit as its own writes
 * (`runtime.commit()`); entries the admission appends there carry the task's `byTaskId`. `admit` also rejects once the
 * invocation is aborted.
 */
export interface ConversationHandle {
	readonly id: ConversationId;
	submit(submission: SubmissionDraft, context: Context): Promise<Submission>;
	admit(tx: Tx, submission: SubmissionDraft): Promise<SubmissionId>;
	/** `Conversation.abort()`: withdraw queued inputs, abort the ordinary ownership scope, and wait until it is idle. */
	abort(context: Context, options?: ConversationAbortOptions): Promise<ConversationAbortResult>;
	/** Resolve when the conversation's ordinary ownership scope has no live non-background task. */
	waitForIdle(context: Context): Promise<void>;
}

/** Post-tools controls requested by a tool result. */
export type ToolControl = {
	readonly addTools?: readonly string[];
	/** End the run without another model request when every result of the round sets it to `true`; `false` is a no-op. */
	readonly terminate?: boolean;
	/**
	 * Start a new context with this text as its user message, as `reset(handoff)` writes, and continue the run there.
	 * The last handoff in call order wins.
	 */
	readonly handoff?: string;
};

/** Remark about a call for the model and the UI, such as truncation or a spill path; never part of the tool's data. */
export type ToolDiagnostic = {
	readonly severity: "info" | "warn" | "error";
	readonly message: string;
	readonly code?: string;
};

/**
 * What a tool returns, on three channels: `output` for the model, `structuredOutput` for programs that call the tool
 * (`executeTool()` callers, code mode scripts), and `details` for UIs.
 */
export type ToolExecutionResult<TDetails extends JsonValue = JsonValue> = {
	/** For the model. Omitted: the retained `output()` text. */
	readonly output?: ToolResultMessage["content"];
	/**
	 * For programs. Required unless `isError` when the tool declares `structuredOutputSchema`, and validated against it;
	 * not allowed without one, where programs get the output itself (`NestedToolExecutionResult.structuredOutput`).
	 */
	readonly structuredOutput?: JsonValue;
	readonly isError?: boolean;
	/** Omitted: the last `details()` value becomes the details. */
	readonly details?: TDetails;
	/** Added after those recorded through `api.diagnostic()`. */
	readonly diagnostics?: readonly ToolDiagnostic[];
	/** Spend of the execution itself, such as a model call; stored on the result and in `pi.usage.tools`. */
	readonly usage?: Usage;
	readonly control?: ToolControl;
	/** A result is no park (`ToolPark`): only parks have a `kind`. */
	readonly kind?: never;
};

/**
 * Result of a nested call, as `executeTool()` returns it. Programs read `structuredOutput`; the output for the model
 * is not kept, and `control` does not apply.
 */
export type NestedToolExecutionResult = {
	/** The nested call's tool task. */
	readonly taskId: TaskId;
	/**
	 * The tool's value for programs. A tool with `structuredOutputSchema`: its validated `structuredOutput`, also on an
	 * error result that has one; absent otherwise, and an error's text is then in an error diagnostic. A tool without:
	 * its bounded output, success or error, as a string for one text item, an `ImageContent` for one image, `""` for
	 * none, and the content list otherwise. Absent on an error result the Harness wrote itself (unavailable, invalid,
	 * blocked, interrupted, aborted); `diagnostics` say what went wrong.
	 */
	readonly structuredOutput?: JsonValue;
	/** The tool ran and declares `structuredOutputSchema`: `structuredOutput` is its value, not its output. */
	readonly structured?: true;
	readonly isError: boolean;
	readonly details?: JsonValue;
	readonly diagnostics: readonly ToolDiagnostic[];
	readonly usage?: Usage;
	/** Execution time of the attempt that produced the result; absent when it never executed. */
	readonly durationMs?: number;
	/**
	 * What the call acted on, as its tool's `subject()` says from the call's final arguments, for a caller that lists its
	 * calls (code mode's `details.calls`). Absent when the tool declares none; when the call never reached intent (the tool
	 * was unavailable, its arguments invalid, a hook blocked it); when the tool no longer resolved after intent or the
	 * last abort attempt skipped the hooks; for a result synthesized for a faulted or orphaned task; and when the subject
	 * was dropped (too long, not strict JSON, or a throw: a `subject_dropped` warning says why).
	 */
	readonly subject?: JsonObject;
};

/**
 * What `execute()` returns instead of a result to park the call (spec suspendable §4): kind `sleep` until `until`, for
 * `signals`, or both; or kind `wait` for tasks the call's task owns (`on`). The call holds no invocation meanwhile,
 * then runs `execute()` again with the same arguments, `api.wake` saying why, and `api.checkpoint` set to `checkpoint`.
 */
export type ToolPark<C extends JsonValue = JsonValue> = NoResultFields &
	(
		| {
				readonly kind: "sleep";
				readonly checkpoint?: C;
				readonly until?: number;
				readonly signals?: readonly SignalKey<unknown>[];
		  }
		| {
				readonly kind: "wait";
				readonly checkpoint?: C;
				readonly on: readonly TaskId[];
				readonly policy: JoinPolicy;
		  }
	);

/** A park carries no result field, so code reading a result's fields reads none from a park. */
type NoResultFields = { readonly [K in Exclude<keyof ToolExecutionResult, "kind">]?: never };

/** Whether the tools of one round run at once or one after another in call order. */
export type ToolExecutionMode = "parallel" | "sequential";

/** How many queued items of one mode a boundary places: the first, or all of them. */
export type QueueMode = "all" | "one-at-a-time";

/**
 * Operations available to one tool invocation. A plain object, so a wrapper can spread it. Every operation rejects after
 * the invocation ends.
 */
export interface ToolExecutionApi<TDetails extends JsonValue = JsonValue, C extends JsonValue = JsonValue>
	extends DocumentObserver,
		DocumentReader {
	readonly taskId: TaskId;
	readonly conversationId: ConversationId;
	readonly callId: string;
	/**
	 * Who made this call: the model, or another tool through `executeTool()`. No program reads the `structuredOutput` of
	 * a model's call, so a tool can skip costly work for its value there, never the value itself.
	 */
	readonly caller: "model" | "tools";
	/** Why this run started after a park; undefined on a fresh call, and in `cancel`. */
	readonly wake: WakeReason | undefined;
	/** What the call last parked with; undefined on a fresh call or after a park without one. */
	readonly checkpoint: C | undefined;
	/** The tool task's phase snapshot. */
	readonly registry: RegistrySnapshot;
	/** The calling conversation's agent, as the tool task's phase resolved it. */
	agent(context: Context): Promise<Agent>;
	/** The current `HarnessOptions.models`, read at each access: the catalog, credentials, and request transforms. */
	readonly models: Models;
	/** Built by `HarnessOptions.env` for this call; `undefined` without an environment. */
	readonly env: ExecutionEnv | undefined;
	/** The Harness clock (`HarnessOptions.now`), for times a rerun after a restart compares against. */
	now(): number;
	/**
	 * Append running output; it becomes the result's `output` when the result omits it. `skipped` counts output
	 * omitted before the chunk, as reported by an environment given `outputWindow` (`ShellOutputInfo.skipped`).
	 */
	output(chunk: string | Uint8Array, skipped?: ShellOutputSkip): void;
	/**
	 * The tail this call's output keeps and the pace of its progress commits, for `ShellExecOptions.window`; `undefined`
	 * when the tool keeps the head of its output, which cannot accept skips. A wrapper that replaces `output` and
	 * transforms text must also replace this with `undefined`, so neither skipped text nor the complete output a tool
	 * reads back from a file (`bash` does for programs) bypasses its transform.
	 */
	readonly outputWindow: ShellOutputWindow | undefined;
	/**
	 * The output retained so far, as the model will see it when the result omits `output`, and whether earlier output was
	 * dropped; for a tool that also returns that text in its `structuredOutput`.
	 */
	retainedOutput(): { readonly text: string; readonly truncated: boolean };
	/** Record a model-visible remark about this call. */
	diagnostic(diagnostic: ToolDiagnostic): void;
	/** Replace running details; the last value becomes the result details when the result omits `details`. */
	details(value: TDetails, context: Context): Promise<void>;
	/** A commit of this call's task; `options` may defer storing it (`CommitPersistence`). */
	commit<T>(change: (tx: Tx) => T | Promise<T>, context: Context, options?: CommitOptions): Promise<T>;
	memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
	memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
	/** A signal key's committed state in this call's task, as `TaskRuntime.readSignal()`. */
	readSignal<T>(token: SignalToken<T>, key: string, context: Context): Promise<SignalState<T> | undefined>;
	/**
	 * Create a task in one commit. A child task of a tool that is not replay-safe defaults to `abandonOnRestart`: the
	 * tool never resumes after a restart, so nothing awaits the child then. With a `key`, validated like a nested call's,
	 * the task is recorded under it in the same commit, and a later call with the key, in this run, a rerun, or a run
	 * after a wake, returns that task; another task kind, other input, or a key a nested call uses throws. After a wake
	 * (`wake` set) a key is required.
	 */
	createTask<I, S extends { phase: string }, R, H extends object>(
		task: Task<I, S, R, H>,
		input: I,
		options: Omit<TaskOptions, "conversationId"> & { readonly key?: string },
		context: Context,
	): Promise<TaskId<R>>;
	getTask<R>(id: TaskId<R>, context: Context): Promise<TaskRecord<JsonValue, JsonValue, R> | undefined>;
	waitForTask<R>(id: TaskId<R>, context: Context): Promise<SettledTask<R>>;
	/** Invocation-bound handle of an existing conversation, such as one this tool created in `commit()`. */
	conversation(id: ConversationId, context: Context): Promise<ConversationHandle | undefined>;
	/**
	 * Run tool `name` as a nested call of this one and wait for its result. The nested call is its own `pi.tool` task,
	 * owned by this call: it resolves the tool among the conversation's tools, validates, runs the `ToolTask` hooks (which
	 * see `call.parent`), applies output limits and the tool's replay policy, and reports progress in `pi.live.nestedTools`.
	 * Its result returns here instead of entering the transcript. A call that is blocked, invalid, throws, is interrupted,
	 * or is aborted returns an `isError` result.
	 *
	 * The nested call's key names it within this call; its call ID is `<callId>/<key>`. By default the key is the call's
	 * position among this invocation's nested calls, `1`, `2`, ... An explicit `key` must be non-empty, without `/`, not
	 * `__proto__`, and not a positive integer, so it never collides with a default one. After a wake (`wake` set) the
	 * same position may mean another call, so a key is required. A rerun of a replay-safe tool
	 * that makes a call with a used key, by calling in the same order or by passing the same `key`, gets that nested call
	 * back, finished or still running, instead of starting another. A nested call a crash interrupted before its result
	 * committed follows its own replay policy, so this is not exactly-once execution. Reusing a key with another tool or
	 * other arguments throws. A tool that is not replay-safe never reruns: after a restart, its unfinished nested calls
	 * are abandoned (`TaskOptions.abandonOnRestart`) before they run again.
	 *
	 * `progress: false` commits no running output, details, or diagnostics to the nested call's slot, only its status;
	 * the result still carries its details and diagnostics, and a schema-less tool's output as `structuredOutput`. An
	 * interrupted or aborted call's result is built from its slot, so it then has none of them. Either way, programs never
	 * get the partial output of an interrupted or aborted call.
	 *
	 * Nested calls run as soon as they are made, whatever their `executionMode`; the caller decides what runs at once by
	 * what it awaits. Cancelling `context` stops only the wait; the nested call runs on. When this call settles, nested
	 * calls it left running are aborted first. A nested result's `usage` is already counted under its tool; a result
	 * that passes it on counts it again. Rejects, instead of returning a result, once `execute()` has returned, when this
	 * call is aborted, or when the Harness closes.
	 *
	 * Awaiting a nested call holds this call's invocation for as long as it takes, also while it is parked; a tool that
	 * starts calls with `wait: false` and parks on their tasks (`{ kind: "wait", on }`) lets the Session go idle instead.
	 *
	 * `namespace`: the call names a tool of this namespace (`<namespace>__<tool>`) that may still arrive, as code mode
	 * calls a pending namespace's tools. The name resolves among the namespace's tools, the one of that exact name, else
	 * the only one that differs from it only in case and punctuation; the call runs, and hooks see it, under the tool's
	 * name. While the namespace is pending (`ToolNamespace.pending`) and the tool is missing, the call parks until a
	 * registry change brings it, a minute at most from its first wait; then it fails `tool_unavailable`, saying whether
	 * the namespace is still connecting or has no such tool.
	 */
	executeTool(
		name: string,
		args: JsonObject,
		context: Context,
		options?: NestedCallOptions & { readonly wait?: true },
	): Promise<NestedToolExecutionResult>;
	/** As above, but returns once the nested call is started or found, with a handle to its result. */
	executeTool(
		name: string,
		args: JsonObject,
		context: Context,
		options: NestedCallOptions & { readonly wait: false },
	): Promise<NestedToolCall>;
}

/** Options of `executeTool()` besides `wait`. */
export type NestedCallOptions = { readonly key?: string; readonly progress?: boolean; readonly namespace?: string };

/** A nested call started without waiting for it (`executeTool()` with `wait: false`). */
export type NestedToolCall = {
	/** The nested call's tool task, for a park's `wait.on`. */
	readonly taskId: TaskId;
	/** The stored result once the nested call is terminal; otherwise waits for it. */
	result(context: Context): Promise<NestedToolExecutionResult>;
};

/**
 * The arguments type of a tool with parameter schema `TParameters`: pi-schema's `Static<TParameters>` (the builders'
 * type, TypeBox's for the common TypeBox kinds, else `unknown`), and `any` for `ToolRegistration<any>`.
 */
export type ToolArgs<TParameters> = IsAny<TParameters> extends true ? any : Static<TParameters>;

// `0 extends 1 & T` is resolved too early for a `T` constrained to `object`; this form waits for the argument.
type IsAny<T> = boolean extends (T extends never ? true : false) ? true : false;

/**
 * Executable tool registered in a registry. Only pi-ai `Tool` fields enter the transcript. `args` are typed by
 * `parameters` (any JSON Schema object; see {@link ToolArgs}), which the Harness validates them against before
 * `execute()`; `defineTool()` infers both generics.
 */
/**
 * What a nested call that completed without error came to, as its tool's `subject()` reads it: its result's
 * `structuredOutput` and `details` (the last `details()` value where the result gave none).
 */
export type ToolOutcome<TDetails extends JsonValue = JsonValue> = {
	readonly structuredOutput: JsonValue | undefined;
	readonly details: TDetails | undefined;
};

export type ToolRegistration<
	TParameters extends object = object,
	TDetails extends JsonValue = JsonValue,
	C extends JsonValue = JsonValue,
> = Tool<TParameters> & {
	/**
	 * The tool's own code-mode namespace, over its extension's: an extension whose tools fall into several namespaces
	 * (one per MCP server) declares each with its tools.
	 */
	readonly namespace?: ToolNamespace;
	/** Whether an interrupted execution may rerun on recovery. Default `unsafe`. */
	readonly replay?: "safe" | "unsafe";
	/** Default: the settings' `toolExecution`. One sequential call makes its whole round sequential. */
	readonly executionMode?: ToolExecutionMode;
	/**
	 * Repair arguments models commonly get wrong before validation, such as a JSON string where an array belongs. Must be
	 * pure and must not mutate `args`: it runs again when a call is retried before its intent is recorded. Its result is
	 * still validated against `parameters`.
	 */
	prepareArguments?(args: unknown): ToolArgs<TParameters>;
	/**
	 * Schema of `structuredOutput`, which programs that call the tool receive. Omitted: they receive the result's bounded
	 * output, success or error, as `NestedToolExecutionResult.structuredOutput` describes.
	 */
	readonly structuredOutputSchema?: object;
	/**
	 * What a call of this tool acts on, for a caller that lists its nested calls (code mode's `details.calls`), kept whole
	 * where the arguments are cut for display: a small object from the call's recorded final arguments (after
	 * `prepareArguments`, validation and `beforeTool`, as stored, whatever `execute` later does to the object it gets),
	 * such as the path a file tool acts on, and, for a call that completed without error, its `outcome`: what came of it
	 * (a terminal the call opened, a thing it made), which no argument names. Pure and fast: called when a nested call that reached intent settles, whatever
	 * its ending, never for a model-issued call; once per settling attempt, so again when an abort wins before the result's
	 * commit or a crash cuts the attempt off. Only the committed result keeps a value, and a stored result is never
	 * computed again. Its compact JSON may have at most 1,024 characters (every listed call of a script keeps it, and a
	 * script's calls are not bounded in number): a longer subject, a value that is not strict JSON, or a throw is dropped,
	 * never cut, with a `subject_dropped` warning in the nested result and a report (`HarnessOptions.onReport`).
	 */
	subject?(args: ToolArgs<TParameters>, outcome?: ToolOutcome<TDetails>): JsonObject;
	/**
	 * Who may call the tool: the model, other tools through `executeTool()`, or both (default). A code mode tool is
	 * `["model"]`, so scripts cannot start scripts; tools behind code mode, such as MCP tools, can be `["tools"]`, so the
	 * model is never offered them.
	 */
	readonly callers?: readonly ("model" | "tools")[];
	/**
	 * Not offered to the model until loaded: the model gets the tool only when `modelTools` names it, in its array or its
	 * `add`, which `control.addTools` (from a tool such as `tool_search`) writes. Other tools can call it any time.
	 */
	readonly deferred?: true;
	readonly outputLimits?: {
		readonly maxBytes?: number;
		readonly maxLines?: number;
		readonly retain?: "head" | "tail";
	};
	/** A result, or a park (`ToolPark`): the call runs `execute()` again once woken. */
	execute(
		args: ToolArgs<TParameters>,
		api: ToolExecutionApi<TDetails, C>,
		context: Context,
	): Promise<ToolExecutionResult<TDetails> | ToolPark<C>>;
	/**
	 * Clean up the external work of a call that parked, when it is aborted while no code of the tool runs (spec
	 * suspendable §4.2): `api.checkpoint` is the last park's, `api.wake` undefined, and it starts no nested calls or
	 * tasks. May run more than once, so idempotent. A throw is reported and the call still ends.
	 */
	cancel?(args: ToolArgs<TParameters>, api: ToolExecutionApi<TDetails, C>, context: Context): Promise<void>;
};

/** Input to system prompt section rendering for one request preparation. */
export type PromptInput<Tool extends ToolRegistration = ToolRegistration> = {
	readonly conversationId: ConversationId;
	/** The request's resolution; `agent.tools` are the tools offered in this request. */
	readonly agent: Agent<Tool>;
	/** Built by `HarnessOptions.env` for this preparation; `undefined` without an environment. */
	readonly env: ExecutionEnv | undefined;
	/** Sections already in effect after replaying the active transcript. */
	readonly shown: Readonly<Record<string, string>>;
	/** Committed document reads. */
	readonly read: DocumentReader;
};

/** One system prompt section; the agent's sections render in order before each request. */
export type PromptSection<Tool extends ToolRegistration = ToolRegistration> = {
	/**
	 * Names the section, unique in its extension; `instructions` is reserved. A tagged section's key matches
	 * `^[a-z][a-z0-9_-]*$` (it is the tag); an untagged one's is any non-empty text, such as a file's path.
	 */
	readonly key: string;
	render(input: PromptInput<Tool>, context: Context): string | undefined | Promise<string | undefined>;
	/** Default true: wrap the text as `<key>\n...\n</key>`. */
	readonly tag?: boolean;
};

/** Built by `hook()`; matches tasks by name. */
export type HookRegistration = { readonly task: string; readonly handlers: object };

/** Built by `wrapTool()` and `wrapSection()`; targets a tool name or a section key. Wrappers are pure. */
export type Wrap<Tool extends ToolRegistration = ToolRegistration> =
	| { readonly kind: "tool"; readonly tool: string; wrap(tool: Tool): Tool }
	| { readonly kind: "section"; readonly section: string; wrap(section: PromptSection<Tool>): PromptSection<Tool> };

/** Named bundle of code; installed in a registry and selected by conversations by name. */
/**
 * A named group of tools for code mode: the extension that brings the tools declares it. `description` is one line,
 * shown in the `codemode` prompt section; `instructions` is the longer how-to, returned only by `describeNamespace()`;
 * `searchTools()` searches both. `pending`: its tools may still arrive (an MCP server connecting). A script may call
 * `<name>__<tool>` before it is registered (`executeTool()`'s `namespace`): the nested call waits for it, a minute at
 * most, and runs once it is there; once the namespace is no longer pending (the first declaration of its name decides),
 * a tool still missing fails as unavailable. The namespace's tools must be named `<name>__<tool>`.
 */
export type ToolNamespace = {
	readonly name: string;
	readonly description: string;
	readonly instructions?: string;
	readonly pending?: boolean;
};

export interface Extension<Tool extends ToolRegistration = ToolRegistration> {
	readonly name: string;
	/**
	 * The code-mode namespace of this extension's tools (a tool named by several extensions belongs to the first). The
	 * `codemode` section lists it while the extension is selected, also before it has any tools.
	 */
	readonly namespace?: ToolNamespace;
	/** Namespaces it declares besides its own and its tools', such as those of MCP servers whose tools are not there yet. */
	readonly namespaces?: readonly ToolNamespace[];
	readonly tools?: readonly Tool[];
	readonly sections?: readonly PromptSection<Tool>[];
	readonly hooks?: readonly HookRegistration[];
	/** Apply where this extension is selected, in order. */
	readonly wraps?: readonly Wrap<Tool>[];
	/** Resolved by name for every task, whichever conversations select this extension. */
	readonly tasks?: readonly AnyTask[];
}

/** Immutable view of one published registry state. */
export interface RegistrySnapshot<Tool extends ToolRegistration = ToolRegistration> {
	installed(): readonly Extension<Tool>[];
	extension(name: string): Extension<Tool> | undefined;
	/** Every installed tool with its extension, in install order. Names may repeat across extensions. */
	tools(): readonly { readonly extension: Extension<Tool>; readonly tool: Tool }[];
	sections(): readonly { readonly extension: Extension<Tool>; readonly section: PromptSection<Tool> }[];
	/** Built-in and installed task definitions. */
	tasks(): readonly AnyTask[];
	task(name: string): AnyTask | undefined;
}

/** Read side of a registry consumed by a Harness. */
export interface RegistryReader<Tool extends ToolRegistration = ToolRegistration> {
	/** Immutable view of the whole current registry. */
	snapshot(): RegistrySnapshot<Tool>;
	/** Called synchronously after every publication; wakes the scheduler to reconsider blocked tasks. */
	subscribe(listener: () => void): () => void;
}

/** Application-owned registry of extensions. */
export interface Registry<Tool extends ToolRegistration = ToolRegistration> extends RegistryReader<Tool> {
	/** Install `extension`, or replace the installed extension with its name in place. Publishes at once. */
	install(extension: Extension<Tool>): void;
	/** Remove the installed extension with `extension.name`, whichever object it is. A later install appends. */
	uninstall(extension: Extension): void;
}

/** Stored choices of one conversation; names, not objects. Unset fields follow the host. */
export type AgentState = {
	model?: ModelRef;
	thinkingLevel?: ModelThinkingLevel;
	/** An array selects exactly these extensions, in order. An object edits the host default selection. */
	extensions?: string[] | { add?: string[]; remove?: string[] };
	/** Filters the selected extensions' tools: the enabled tools. An array enables exactly these, in order. */
	tools?: string[] | { remove: string[] };
	/**
	 * Filters the enabled tools the model may call (`callers` includes `model`): the tools offered to it. Never widens:
	 * other tools can still call the ones it leaves out.
	 * - Unset: every such tool except deferred ones.
	 * - An array: exactly these, in order, deferred ones too.
	 * - An object: every such tool except deferred ones and those in `remove`, in registry order, followed by the
	 *   deferred tools in `add` that are not in `remove`, in `add` order. Names of tools that are not deferred or not
	 *   registered have no effect in `add`.
	 */
	modelTools?: string[] | { remove?: string[]; add?: string[] };
	/** Rendered after every extension section, as the section `instructions`. */
	instructions?: string;
	/** Directory within the environment's file system, passed to `HarnessOptions.env`. */
	cwd?: string;
	/**
	 * Tool rounds one run takes at most (`pi.live.run.turns`): the round that reaches it runs its tools, then the run ends
	 * `unanswered` with `turn_limit`. An integer, `1` or more; unset, no limit. Task-owned children and forks inherit it.
	 */
	maxTurns?: number;
	/**
	 * This conversation's compaction settings over the harness's, field by field: its `modelOverrides` entry, then the
	 * harness's, then its own fields, then the harness-wide policy. Its `enabled: false` also beats the harness's model
	 * override. Task-owned children and forks inherit it.
	 */
	compaction?: CompactionSettings;
};

/** A change to `pi.agent`: a given field replaces the stored one, `null` clears it, `undefined` changes nothing. */
export type AgentChange = {
	readonly model?: ModelRef | null;
	readonly thinkingLevel?: ModelThinkingLevel | null;
	readonly extensions?:
		| readonly Extension[]
		| { readonly add?: readonly Extension[]; readonly remove?: readonly Extension[] }
		| null;
	readonly tools?: readonly ToolRegistration[] | { readonly remove: readonly ToolRegistration[] } | null;
	/** Replaces the stored filter as a whole; tools loaded with `control.addTools` are in its `add`. */
	readonly modelTools?:
		| readonly ToolRegistration[]
		| { readonly remove?: readonly ToolRegistration[]; readonly add?: readonly ToolRegistration[] }
		| null;
	readonly instructions?: string | null;
	readonly cwd?: string | null;
	/** `configure()` throws a `RangeError` unless it is an integer `1` or more (or `null`). */
	readonly maxTurns?: number | null;
	/** Replaces the stored settings as a whole; `configure()` throws a `RangeError` unless every token count is an integer `0` or more. */
	readonly compaction?: CompactionSettings | null;
};

/** A conversation's agent resolved against a registry snapshot and the settings. */
export type Agent<Tool extends ToolRegistration = ToolRegistration> = {
	readonly model?: ModelRef;
	readonly thinkingLevel: ModelThinkingLevel;
	readonly extensions: readonly Extension<Tool>[];
	/** The tools a request offers, in order: enabled, callable by the model, and selected by `modelTools`. */
	readonly tools: readonly Tool[];
	/** The tools nested calls (`executeTool()`) resolve among, in order: enabled and callable by tools. */
	readonly callable: readonly Tool[];
	/** Enabled deferred tools the model may call and is not offered yet, in registry order: what `tool_search` loads. */
	readonly deferred: readonly Tool[];
	/** Extension sections, then `instructions` when set. */
	readonly sections: readonly PromptSection<Tool>[];
	readonly instructions?: string;
	readonly cwd?: string;
	/**
	 * Tool rounds one run takes at most (`pi.live.run.turns`): the round that reaches it runs its tools, then the run ends
	 * `unanswered` with `turn_limit`. An integer, `1` or more; unset, no limit. Task-owned children and forks inherit it.
	 */
	readonly maxTurns?: number;
	/** This conversation's compaction settings over the harness's (`AgentState.compaction`). */
	readonly compaction?: CompactionSettings;
};

/**
 * Runs inside the creating commit, after the creation hook and the `agent` change. The conversation creation is already
 * a table write, so table reads here throw `ReadAfterWrite`; document access remains available.
 */
export type ConversationInit = (tx: Tx, conversationId: ConversationId) => void | Promise<void>;

export type ConversationCreateOptions = {
	readonly ownership: ConversationOwnership;
	/** Applied in the creating commit after the creation hook's copy, before `init`. */
	readonly agent?: AgentChange;
	readonly init?: ConversationInit;
};

/** Curated pi-ai request options; absent fields use pi-ai defaults. */
export type ConversationStreamOptions = {
	transport?: Transport;
	timeoutMs?: number;
	/** WebSocket connection/open handshake timeout; stream idleness uses `timeoutMs`. */
	websocketConnectTimeoutMs?: number;
	/** Custom token budgets for thinking levels on token-based providers. */
	thinkingBudgets?: ThinkingBudgets;
	/** Provider/SDK retries inside one request attempt. */
	maxRetries?: number;
	maxRetryDelayMs?: number;
	headers?: Record<string, string>;
	metadata?: JsonObject;
	cacheRetention?: CacheRetention;
	deferred?: boolean | { window?: "15m" | "1h" | "24h" };
};

/** Durable generation attempt retries; the JSON shape of pi-ai `RetryPolicy`. */
export type ConversationRetryPolicy = {
	enabled: boolean;
	maxRetries: number;
	baseDelayMs: number;
	maxAgentDelayMs?: number;
};

/** Automatic compaction thresholds (spec §8.7); manual compaction ignores `enabled`. */
export type CompactionPolicy = {
	/** Threshold and overflow compaction. */
	enabled: boolean;
	/** Room kept free for the answer: generation blocks to compact above `contextWindow - reserveTokens`. */
	reserveTokens: number;
	/** Approximate size of the recent context a summary keeps verbatim. */
	keepRecentTokens: number;
	/** Background compaction starts `backgroundTokens` below the blocking threshold; `0` disables it. */
	backgroundTokens: number;
};

/**
 * Compaction settings of the harness (`HarnessSettings.compaction`) or of one conversation (`AgentState.compaction`).
 * `modelOverrides` is keyed by exact `"provider/modelId"`; each field it sets replaces the general one for that model,
 * so small- and large-window models can share a harness.
 */
export type CompactionSettings = Partial<CompactionPolicy> & {
	readonly modelOverrides?: Readonly<Record<string, Partial<CompactionPolicy>>>;
};

/**
 * How often running progress is committed, and how long it may wait in memory before it is stored. Progress commits are
 * deferred (`CommitPersistence`): watches see each at once, and Storage gets them together, at the run's next phase
 * boundary or after `persistWithinMs`. A host can commit less often, so live answers and tool output appear in larger steps.
 */
export type ProgressPolicy = {
	/** Minimum pause between commits of the answer being generated. */
	partialIntervalMs: number;
	/** Minimum pause between commits of running tool output; large commits also pause in proportion to their size. */
	outputIntervalMs: number;
	/**
	 * How long these commits, and other deferred commits without their own `withinMs`, may stay in memory before they are
	 * stored (`CommitPersistence`); a crash loses at most about this much of an answer or of tool output. Default 1,000;
	 * `Infinity` stores them only at the next commit that reads or writes their document and at close.
	 */
	persistWithinMs: number;
};

/** Why a compaction runs: `compact()`, a threshold in generation preparation, or a context overflow. */
export type CompactionReason = "manual" | "threshold" | "overflow";

/**
 * `entryId` of a blocking compaction's summary, or the `submissionId` of a conversation-owned compaction's summary
 * write; both absent when nothing was compacted.
 */
export type CompactionResult = { entryId?: EntryId; submissionId?: SubmissionId };

/** Harness-wide run policy. Read at every resolution and never copied; getters are fine. Synchronous: some readers run on the Session line. */
export type HarnessSettings = {
	/** Default extension selection; absent: every installed extension, in install order. */
	readonly extensions?: readonly Extension[];
	readonly stream?: ConversationStreamOptions;
	readonly retry?: Partial<ConversationRetryPolicy>;
	readonly compaction?: CompactionSettings;
	readonly progress?: Partial<ProgressPolicy>;
	readonly toolExecution?: ToolExecutionMode;
	readonly steeringMode?: QueueMode;
	readonly followUpMode?: QueueMode;
	/**
	 * How long an inactive conversation keeps its last context read in memory, so its next run reads only newer entries.
	 * Inactive: idle, or with all its live work parked (sleeping, waiting, or holding an outcome). Active conversations
	 * always keep it; `0` drops it once the conversation is inactive.
	 */
	readonly contextRetentionMs?: number;
	/**
	 * How long a loaded document that no watch observes stays in memory after its last read or write;
	 * the next access loads it from Storage. Observed documents always stay. Default ten minutes; `0` drops one right
	 * after use; `Infinity` keeps them. Anything else that is not a number of milliseconds means the default.
	 */
	readonly documentRetentionMs?: number;
	/**
	 * What a run that fails (`model_error`, `no_model`, `interrupted`, `restart_limit`, `nothing_to_answer`,
	 * `turn_limit`) does with the inputs queued behind it: `keep` leaves them queued until the next input or queued write, `continue` starts the
	 * next run with them, as an answer would, and `withdraw` settles them `unanswered` with reason `run_failed`. Default
	 * `keep`.
	 */
	readonly afterFailedRun?: AfterFailedRun;
	/**
	 * How many times in a row a task may be cut off by a crash, eviction, or reset (a close does not count) without
	 * changing its state before it ends instead of running again: a tool call with an error result, a compaction failed
	 * into `pi.live.compactionFailure`, a run with `pi.live.runFailure` reason `restart_limit`, any other task `faulted`
	 * with detail `{ reason: "restart_limit" }`. A generation's request or poll the host died during is a failed attempt
	 * under `retry` first; the limit bounds it only when charging that attempt keeps being cut off. Default 5;
	 * `Infinity` never ends a task for it.
	 */
	readonly restartLimit?: number;
};

/**
 * What a failed run does with the inputs queued behind it (`HarnessSettings.afterFailedRun`): a run that ends with
 * `model_error`, `no_model`, `interrupted`, `restart_limit`, `nothing_to_answer`, or `turn_limit`.
 */
export type AfterFailedRun = "keep" | "continue" | "withdraw";

/** Resolved settings: every field over its built-in default, object fields merged. */
export type Settings = {
	/** Absent: every installed extension, in install order. */
	readonly extensions?: readonly Extension[];
	readonly stream: ConversationStreamOptions;
	readonly retry: ConversationRetryPolicy;
	/** Harness-wide policy over the defaults; per-model overrides apply where the model is known. */
	readonly compaction: CompactionPolicy & Pick<CompactionSettings, "modelOverrides">;
	readonly progress: ProgressPolicy;
	readonly toolExecution: ToolExecutionMode;
	readonly steeringMode: QueueMode;
	readonly followUpMode: QueueMode;
	readonly contextRetentionMs: number;
	readonly documentRetentionMs: number;
	readonly afterFailedRun: AfterFailedRun;
	readonly restartLimit: number;
};

/** What `HarnessOptions.env` builds an environment for. */
export type EnvTarget = {
	readonly conversationId: ConversationId;
	/** The conversation's agent `cwd`. */
	readonly cwd?: string;
	readonly read: DocumentReader;
};

export type HarnessOptions<Tool extends ToolRegistration = ToolRegistration> = {
	/** Host-owned adapter for content-free admission/phase telemetry; propagation and metrics are optional. */
	readonly telemetry?: TelemetryContext;
	/**
	 * pi-ai model access used by generation, compaction, hooks and tools: a `Models`, or a function returning the current
	 * one, called at each use, so a host can replace its model configuration without reopening the Harness.
	 */
	readonly models: Models | (() => Models);
	/**
	 * How model requests identify the app to providers, merged field by field over `DEFAULT_HARNESS_IDENTITY`
	 * (`{ attribution: PI_ATTRIBUTION, client: "pi-durable" }`, provider attribution to pi). It applies to every request
	 * through the Harness's models, including hooks and tools, and overrides the identity the `Models` was created with;
	 * a request's own `identity` overrides it. Pass `{ attribution: null }` to send no attribution headers.
	 */
	readonly identity?: ClientIdentity;
	readonly registry: RegistryReader<Tool>;
	/** Run settings, or a function returning the current ones; read at each use either way. */
	readonly settings?: HarnessSettings | (() => HarnessSettings | undefined);
	/** Builds a conversation's environment at each use. Never called on the Session line; may be async. */
	readonly env?: (target: EnvTarget, context: Context) => ExecutionEnv | undefined | Promise<ExecutionEnv | undefined>;
	/**
	 * Runs in every commit that creates or forks a conversation, raw `tx.createConversation()` included, after the
	 * built-in `pi.*` documents and before the conveniences apply `agent` and run `init`. A fork already has its copies.
	 * Table reads throw `ReadAfterWrite`, as in `init`; a throw fails the creating commit.
	 */
	readonly conversationCreated?: (tx: Tx, conversation: ConversationRecord) => void | Promise<void>;
	/**
	 * The Harness clock, epoch milliseconds; default `Date.now`. Sleeping tasks store deadlines on it, so every process
	 * that opens the same storage must use the same clock.
	 */
	readonly now?: () => number;
	/**
	 * Arms the timers of the Session, the scheduler, and its tasks: pacing progress commits, freeing idle memory
	 * (`background`), and, without `onWake`, resuming sleeping tasks; and the timers of `TaskRuntime.setTimer()`. The
	 * Node.js environment, file watcher, and image worker keep their own timers. Default `setTimeout`, with background
	 * timers unreferenced, or declined in Cloudflare Workers and where they cannot be unreferenced. Tests can pass fake
	 * timers; a host can keep timers off a process that should hibernate.
	 */
	readonly setTimer?: SetTimer;
	/**
	 * Wakes the process for sleeping tasks instead of a `setTimer` timer. Without it, while scheduling runs, a timer that
	 * keeps the process alive resumes sleeping tasks when they are due. With it, the Harness arms no timer for them: it
	 * calls `onWake` after open and whenever `Harness.wake()` changes, and the host arms its own wakeup, such as a
	 * Durable Object alarm, and calls `resume()` when it fires. Called in a microtask the Session line never waits for,
	 * after the commit that changed the value was adopted, so a host arms a recovery wakeup before calls that can start
	 * work. It may call `wake()` and `resume()`, and must not block. A throw is reported, and the value is offered again
	 * at the next change.
	 */
	readonly onWake?: (wake: Wake) => void;
	/**
	 * Receives failures that do not fail the calling operation, such as a throwing hook or listener, a task that faulted,
	 * and the error that fails the Session, once: one `Report`, the `error` and what happened (`kind` and the fields of
	 * its `ReportInfo`). A host can tell a failed Session (`storage_failed`, often a platform reset) from a faulted task
	 * (`task_faulted`). Its own throw or rejection is dropped.
	 */
	readonly onReport?: (report: Report) => void;
	/**
	 * Open for reading only, as a viewer of a session that another process drives, for example a synced copy on a device
	 * that only shows it. Open recovers nothing: a `running` task stays as committed. Every commit with writes rejects
	 * with `ReadOnlySession` before it reaches Storage, and so does `resume()` and every call that enables scheduling;
	 * the Harness stays usable for reads and watches. `wake()` is always inactive, and `onWake` is never called. Reopen
	 * without it to write.
	 */
	readonly readOnly?: boolean;
};

/**
 * When a Session next needs a running process (`Harness.wake()`). `active`: some task can run now or is running, or a
 * reconcile pass such as open's recovery has not landed yet, so a process that dies must be woken again soon, for
 * example by a recovery alarm. `at`: the earliest sleep not yet due,
 * when there is one. Neither: nothing needs a process until new work is submitted. Tasks blocked on a missing or
 * unmigratable definition, `completing` tasks, and waits on live tasks do not count; the work they wait for does.
 */
export type Wake = { readonly active: boolean; readonly at?: number };

/** Live task and what the scheduler would do with it under the current registry. */
export type TaskInspection = {
	readonly record: TaskRecord<JsonValue, JsonValue, JsonValue>;
	readonly state: /** An invocation is active. */
		| { readonly kind: "running" }
		/** The next scheduling pass reserves it; `migrates` when its definition is newer and has `migrate`. */
		| { readonly kind: "pending"; readonly migrates: boolean }
		/**
		 * Waits for these live tasks: the live part of its `on`, or, when abort-marked, its live ordinary owned work, which
		 * must end before its abort handler starts.
		 */
		| { readonly kind: "waiting"; readonly on: readonly TaskId[] }
		/** Sleeps until the Harness clock reaches `until`, if set, or a signal it sleeps on arrives. */
		| { readonly kind: "sleeping"; readonly until?: number }
		/** Outcome held until its ordinary owned work drains. */
		| { readonly kind: "completing" }
		/** Cannot run here: no registered definition can take it (aborting it settles it as `orphaned`). */
		| {
				readonly kind: "blocked";
				readonly reason: "missing_task" | "task_too_old" | "migration_failed";
				readonly error?: unknown;
		  };
};

/** Point-in-time view of live work: unfinished tasks and submissions, read on the Session line. */
export type HarnessInspection = {
	readonly scheduling: "paused" | "running" | "closing";
	readonly tasks: readonly TaskInspection[];
	/** Queued and placed submissions, in ID order. */
	readonly submissions: readonly SubmissionRecord[];
};

/** Raw active transcript and derived model context. */
export type ContextView = {
	/** Newest applicable head marker, if any. */
	readonly head: EntryRecord | undefined;
	/** Raw active entries: the head marker followed by non-head entries from its head through the tail. */
	readonly entries: readonly EntryRecord[];
	/** Per entry of `entries`, its model messages after edits and excluded stop reasons, before tool result ordering. */
	readonly contributions: readonly (readonly Message[])[];
	/** Model context for the next provider request. */
	readonly messages: readonly Message[];
};

/** Stateless handle for one conversation, bound to the Harness that returned it. Compare handles by `id`. */
export interface Conversation {
	readonly id: ConversationId;

	/** Resolved with the current registry snapshot and settings. */
	agent(context: Context): Promise<Agent>;
	/** `configure()` in its own commit. */
	configure(change: AgentChange, context: Context): Promise<void>;

	/**
	 * Durably admit user input, a passive entry write, or a continue. A busy conversation, or one with queued items,
	 * queues input and writes that affect model context in `pi.inbox`; `whenBusy: "reject"` rejects input with
	 * `ConversationBusy` instead and writes nothing. An idle conversation rejects `whenIdle: "reject"` input with
	 * `ConversationIdle` and writes nothing. A write of only `kind` and `data` (no `model`, `head`, or `edits`)
	 * is appended at once, even mid-run, as it changes nothing the model sees. A continue starts a run on the context as
	 * it is, after placing queued items; a busy conversation rejects it with `ConversationBusy`, as it never queues.
	 */
	submit(submission: SubmissionDraft, context: Context): Promise<Submission>;
	/**
	 * Admit a submission inside the caller's commit `tx` (`Harness.commit()`, `Conversation.commit()`, a task's
	 * `runtime.commit()`), with the same rules, and return its ID: the admission is stored with that commit, or not at all
	 * when the callback throws later or the commit fails. Call it before the commit's first table write (`appendEntry()`,
	 * `createTask()`, `createSubmission()`, another admission): otherwise it throws `ReadAfterWrite`, on every path.
	 * Documents may be read and written before and after it. A rejection (`ConversationBusy`, `ConversationIdle`) throws
	 * before any write, so the callback may catch it. Do not call `Submission` or other Harness reads inside the callback:
	 * they wait for the commit holding the line. Its `pi.durable.submit` span covers the admission only, so its `result`
	 * is provisional. Throws for a transaction of another Session.
	 */
	admit(tx: Tx, submission: SubmissionDraft): Promise<SubmissionId>;
	/**
	 * Admit a write of a `pi.reset` entry that starts a new context, carrying `handoff` as a user message when given.
	 * Resolves after admission; while busy, it is placed at the next boundary.
	 */
	reset(handoff: string | undefined, context: Context): Promise<void>;
	/**
	 * Admit a manual compaction task and return its ID. It summarizes while the conversation keeps working and places its
	 * summary through a write submission: at once when idle, otherwise at the next boundary (spec §8.7).
	 */
	compact(instructions: string | undefined, context: Context): Promise<TaskId<CompactionResult>>;
	/**
	 * Like `compact()`, but inside the caller's commit. The task and its `pi.live` status are stored with that commit
	 * or not at all. Wait for the returned task ID only after the commit succeeds. Rejects a transaction of another Session.
	 */
	admitCompaction(tx: Tx, instructions?: string): Promise<TaskId<CompactionResult>>;

	/** Session commit whose `tx.createTask()` defaults to this conversation; `options` as for `Session.commit()`. */
	commit<T>(change: (tx: Tx) => T | Promise<T>, context: Context, options?: CommitOptions): Promise<T>;
	/**
	 * Committed raw active transcript and model context. With `at`, the context as of that visible entry: the same view
	 * `fork(at)` would start with, without creating a conversation.
	 */
	context(context: Context, options?: { readonly at?: EntryId }): Promise<ContextView>;
	/** Fork-aware history of this conversation, newest first unless `query.order` is `ascending`. */
	entries(
		query: Omit<EntryQuery, "conversationId">,
		limit: number,
		cursor: Cursor | undefined,
		context: Context,
	): Promise<Page<EntryRecord, Cursor>>;
	fork(at: EntryId, options: ConversationCreateOptions, context: Context): Promise<Conversation>;
	/**
	 * Withdraw queued inputs (queued writes stay), mark every live non-background task of the ordinary ownership scope,
	 * signal them, and resolve once the scope is idle, with the inputs it withdrew. Background subtrees survive unless
	 * `background` is set.
	 */
	abort(context: Context, options?: ConversationAbortOptions): Promise<ConversationAbortResult>;
	/**
	 * Resolve when the ordinary ownership scope has no live non-background task: this conversation and the conversations
	 * owned, transitively, by its non-background tasks.
	 */
	waitForIdle(context: Context): Promise<void>;
	/**
	 * The structural view (spec §9.3) as a serialized watch; commits made while its listener runs arrive folded. Its
	 * `entries` are a window over the transcript, as `window` says: the newest 50 by default, then appends, dropping the
	 * oldest past 100. Built on the same mount as `Harness.observeConversation()`.
	 */
	watch(context: Context, window?: ConversationWindow): Promise<ConversationWatch>;
}

export type ConversationWatch = WatchHandle<ConversationView>;

/** Durable agent harness over one Session. */
export interface Harness extends Session {
	/**
	 * Enable task scheduling. Idempotent; throws after close, and `ReadOnlySession` on a read-only Harness. Calls that
	 * ask for progress enable it too: `Conversation.submit()`, `Conversation.admit()`, `Conversation.compact()`,
	 * `Conversation.admitCompaction()`, `Conversation.abort()`, `Submission.wait()`, `waitForTask()`, `Harness.waitForIdle()`,
	 * and `Conversation.waitForIdle()`. Read-only viewers never do.
	 */
	resume(): void;
	/**
	 * When this Session next needs a running process, from the scheduler's memory: `active` while some task can run now
	 * or is running, `at` for the earliest sleep. Answers also while scheduling is paused. A host that wakes the
	 * process itself, such as a Durable Object alarm, arms from it and calls `resume()` when woken; see
	 * `HarnessOptions.onWake`.
	 */
	wake(): Wake;

	/** Return the reserved root conversation, creating it with `agent` and `init` in one commit when absent. */
	root(
		context: Context,
		options?: { readonly agent?: AgentChange; readonly init?: ConversationInit },
	): Promise<Conversation>;
	conversation(id: ConversationId, context: Context): Promise<Conversation | undefined>;
	createConversation(options: ConversationCreateOptions, context: Context): Promise<Conversation>;

	getTask<R>(id: TaskId<R>, context: Context): Promise<TaskRecord<JsonValue, JsonValue, R> | undefined>;
	/** Live tasks and unsettled submissions. Writes nothing and runs no task code. */
	inspect(context: Context): Promise<HarnessInspection>;
	/** Reacquire a submission, for example after reopen. */
	submission(id: SubmissionId, context: Context): Promise<Submission | undefined>;
	/** `not_found` for an unknown submission or one of another conversation than `conversationId`. */
	abortSubmission(
		id: SubmissionId,
		context: Context,
		conversationId?: ConversationId,
	): Promise<"aborted" | "already_placed" | "settled" | "not_found">;
	/**
	 * Commit the abort mark, signal and join an active run invocation, and schedule the abort invocation. A task whose
	 * definition cannot take it settles as `orphaned` instead.
	 */
	abortTask(id: TaskId, context: Context): Promise<"marked" | "terminal">;
	/**
	 * `tx.signal()` in a commit of its own: deliver `value` to task `taskId` under `key`. Enables scheduling, so a host
	 * arms its recovery wakeup first, as before `submit()`. Checks nothing about the caller.
	 */
	signal<T>(taskId: TaskId, token: SignalToken<T>, key: string, value: T, context: Context): Promise<SignalResult>;
	/** Resolve with the terminal receipt; cancelling `context` cancels only this wait. */
	waitForTask<R>(id: TaskId<R>, context: Context): Promise<SettledTask<R>>;
	/** Resolve when the ordinary ownership scope of every ownerless conversation has no live non-background task. */
	waitForIdle(context: Context): Promise<void>;
	/** Session total: every conversation's `pi.usage` summed. */
	usage(context: Context): Promise<UsageState>;
	/**
	 * Every live task with its owner edge, status, and owned conversations (spec §9.4), as a serialized watch; commits
	 * made while its listener runs arrive folded.
	 */
	watchTaskGraph(context: Context): Promise<TaskGraphWatch>;
	/**
	 * Attach a synchronous `Observer` to a conversation's structural view (spec §9.3), atomically on the Session line,
	 * for adapters: `advance` gets each next revision with its operations as memory adopts the commit, inside Storage's
	 * `adopt` for a stored one and before it is stored for a deferred one, so it only records it. `window` as for
	 * `Conversation.watch()`; each observer has its own. `context` governs only the attachment.
	 */
	observeConversation(
		id: ConversationId,
		observer: Observer<ConversationView>,
		context: Context,
		window?: ConversationWindow,
	): Promise<Observation<ConversationView>>;
	/**
	 * Attach a synchronous `Observer` to the task graph (spec §9.4), as `observeConversation()` does to a view. A
	 * `blocked` reason that changes without a commit (a registry change, a failed migration) advances it on the Session
	 * line outside any commit and `adopt`, with the background context.
	 */
	observeTaskGraph(observer: Observer<TaskGraph>, context: Context): Promise<Observation<TaskGraph>>;
}

/**
 * What a hook may use: committed reads and the asking task's memos, which hooks and the task share. Hooks run off the
 * Session line, so reads see what is committed when they run; a hook rerun after a crash may see more.
 */
export interface HookApi extends DocumentReader {
	readonly taskId: TaskId;
	readonly conversationId: ConversationId;
	/** The current `HarnessOptions.models`, read at each access. */
	readonly models: Models;
	/** The conversation's agent as the asking task's phase resolved it, as `TaskRuntime.agent()`. */
	agent(context: Context): Promise<Agent>;
	memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
	memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
	/** A signal key's committed state in the asking task, as `TaskRuntime.readSignal()`. */
	readSignal<T>(token: SignalToken<T>, key: string, context: Context): Promise<SignalState<T> | undefined>;
	/** The Harness clock. */
	now(): number;
	/** Committed entry visible from the task's conversation, as `TaskRuntime.entry()`. */
	entry(id: EntryId, context: Context): Promise<EntryRecord | undefined>;
	/** Undefined when the entry is absent, not visible, or has another kind. */
	entry<D extends JsonValue>(token: Entry<D>, id: EntryId, context: Context): Promise<TypedEntry<D> | undefined>;
	/** Committed raw history of the task's conversation, as `TaskRuntime.entries()`. */
	entries(
		query: Omit<EntryQuery, "conversationId">,
		limit: number,
		cursor: Cursor | undefined,
		context: Context,
	): Promise<Page<EntryRecord, Cursor>>;
}

export type HookResult<T> = T | undefined | Promise<T | undefined>;

/** Hooks of the built-in generation task. */
export interface GenerationHooks {
	/** Before every request attempt, including recovery; the result is used for that request only. */
	beforeRequest(
		request: { readonly messages: readonly Message[] },
		api: HookApi,
		context: Context,
	): HookResult<{ readonly messages: readonly Message[] }>;
	/**
	 * After pi-ai builds the provider request body, before it is sent; the result replaces the body for that request only.
	 * Runs again whenever pi-ai rebuilds the body, such as a retry within one attempt. The body is in the provider API's
	 * own format (`request.model.api`), so a hook checks the API before changing it.
	 */
	beforeProviderRequest(
		request: { readonly model: Model<Api>; readonly payload: unknown },
		api: HookApi,
		context: Context,
	): HookResult<{ readonly payload: unknown }>;
	/** Every terminal provider message, before classification. */
	afterResponse(message: AssistantMessage, api: HookApi, context: Context): void | Promise<void>;
	/**
	 * A final answer; the first result wins. Kind `continue` appends a user message and continues the run. `tasks` decide
	 * whether the answer stands (spec suspendable §6): the answer is appended, the run's inputs stay open
	 * (`LiveRun.yield`), the tasks run as the generation's children, and the first in creation order that completes with
	 * a `YieldDecision` holding `continue` provides the continuation; without one the run ends with the answer.
	 */
	onYield(
		answer: AssistantMessage,
		api: HookApi,
		context: Context,
	): HookResult<
		| { readonly kind: "continue"; readonly continue: UserInput }
		| { readonly kind: "tasks"; readonly tasks: readonly HookTask[] }
	>;
	/**
	 * After every tool of the round is terminal; `results` are the round's result entries in call order. Requested tasks
	 * of every hook, concatenated in extension order, run as the generation's children before the round ends; one that
	 * completes with `{ terminate: true }` (`AfterToolsDecision`) ends the run as a round whose calls all asked to
	 * terminate. A task answers the run otherwise by submitting a steer in its terminal commit.
	 */
	afterTools(
		assistant: EntryId,
		results: readonly EntryId[],
		api: HookApi,
		context: Context,
	): HookResult<{ readonly tasks: readonly HookTask[] }>;
	/**
	 * After a run answered, its answer committed and its inputs settled `done`: a final answer, or a `terminate` round;
	 * not when an `onYield` continuation is taken, and never after a failure or an abort. The requested tasks of every
	 * hook are created together as children of the generation, which keeps the run, and the conversation busy, until
	 * they are terminal; then queued items are placed and the run ends (spec §8.3). A crash before they are created asks
	 * again; once created, never again for this run.
	 */
	afterRun(run: RunSummary, api: HookApi, context: Context): HookResult<{ readonly tasks: readonly HookTask[] }>;
	/**
	 * Observe-only: every run's end, however it ended, once, after the commit that ended it (spec §8.8). Called by no
	 * task, one microtask after that commit's publication, before any later commit is published; never awaited, its
	 * result ignored, a throw or rejection reported. A process that stops before the call makes no call, and no later
	 * process makes it.
	 */
	onRunEnd(end: RunEnd, api: RunEndApi, context: Context): void | Promise<void>;
}

/** How a run ended, for `afterRun` hooks. Read the run's history with `api.entries({ minEntryId: first, maxEntryId: last })`. */
export type RunSummary = {
	/** A final answer, or a tool round whose every call asked to `terminate`. */
	readonly reason: "answer" | "terminate";
	/**
	 * The run's first entry (`LiveRun.first`): the first one the boundary that started it placed, for a continue the failed
	 * run's it continues, otherwise its first tool-calling answer; the answer itself for a run that has none of these.
	 */
	readonly first: EntryId;
	/** The answer, or the terminating round's tool-calling answer, whose results follow it. */
	readonly answer: EntryId;
	/** The run's last entry: the answer; for a `terminate` round its newest result, or the reset of its handoff. */
	readonly last: EntryId;
};

/**
 * How a run ended, for `onRunEnd` hooks: with an answer (its inputs settled `done`), or without one (settled
 * `unanswered`, as `pi.live.runFailure` records it). Read the run's history with
 * `api.entries({ minEntryId: first, maxEntryId: last })`.
 */
export type RunEnd =
	| (RunSummary & {
			readonly kind: "answered";
			/** The generation whose commit ended the run; unique per run end. */
			readonly taskId: TaskId;
			/**
			 * Set when the tasks the run waited for after it answered (its `onYield` or `afterRun` tasks) did not finish:
			 * the run was aborted, its task faulted or was orphaned, or that phase was cut off `settings.restartLimit` times.
			 */
			readonly cut?: RunCut;
	  })
	| {
			readonly kind: "unanswered";
			/** `pi.live.runFailure.reason`. */
			readonly reason: RunFailureReason;
			/** `pi.live.runFailure.detail`. */
			readonly detail?: string;
			/** The generation whose commit ended the run; unique per run end. */
			readonly taskId: TaskId;
			/** The run's first entry (`LiveRun.first`); absent for a run that has none, such as a continue with nothing to answer. */
			readonly first?: EntryId;
			/**
			 * The conversation's newest entry when the run ended: with what the ending commit appended for the run (an error
			 * answer, a converted partial, aborted results), without what it placed for a later run. Absent only in a
			 * conversation without entries.
			 */
			readonly last?: EntryId;
	  };

/** How the after-answer tasks of a run that answered were cut short (`RunEnd.cut`). */
export type RunCut = "aborted" | "faulted" | "orphaned" | "restart_limit";

/**
 * What an `onRunEnd` hook may use: committed reads of the run's conversation. No task runs the hook, so it has no task
 * ID, memos, or signals.
 */
export interface RunEndApi extends DocumentReader {
	readonly conversationId: ConversationId;
	/** The current `HarnessOptions.models`, read at each access. */
	readonly models: Models;
	/** The Harness clock. */
	now(): number;
	/** A committed entry visible from the conversation, as `HookApi.entry()`. */
	entry(id: EntryId, context: Context): Promise<EntryRecord | undefined>;
	/** Undefined when the entry is absent, not visible, or has another kind. */
	entry<D extends JsonValue>(token: Entry<D>, id: EntryId, context: Context): Promise<TypedEntry<D> | undefined>;
	/** Committed raw history of the conversation, as `HookApi.entries()`. */
	entries(
		query: Omit<EntryQuery, "conversationId">,
		limit: number,
		cursor: Cursor | undefined,
		context: Context,
	): Promise<Page<EntryRecord, Cursor>>;
}

/** A task a hook (`afterTools`, `onYield`, `afterRun`) asks for, built by `hookTask()`. */
export type HookTask = { readonly task: AnyTask; readonly input: JsonValue };

/** What an `onYield` task completes with to continue the run instead of letting its answer stand. */
export type YieldDecision = { readonly continue?: UserInput };

/** What an `afterTools` task completes with to end the run after this round. */
export type AfterToolsDecision = { readonly terminate?: true };

/** A call as tool hooks see it; `parent` is set for a nested call, one a running tool made through `executeTool()`. */
export type ToolHookCall = ToolCall & {
	readonly parent?: { readonly taskId: TaskId; readonly callId: string };
};

/** What a `beforeTool` hook sleeps for: a deadline, signals, or both. */
export type GateSleep = { readonly until?: number; readonly signals?: readonly SignalKey<unknown>[] };

/** Hooks of the built-in tool task, for model-issued and nested calls. */
export interface ToolHooks {
	/**
	 * Before intent; `arguments` replace the call's arguments, and the first `block` or `sleep` stops the chain. A throw
	 * blocks. A `sleep` parks the call before it runs (spec suspendable §5): every wake, and every registry change, runs
	 * the whole `call` phase again, so a gate reads the key it waited on with `api.readSignal()` and passes, blocks, or
	 * sleeps on a new key. A sleep that breaks a rule ends the call `invalid_park`.
	 */
	beforeTool(
		call: ToolHookCall,
		api: HookApi,
		context: Context,
	): HookResult<{
		readonly arguments?: JsonObject;
		readonly block?: string;
		readonly sleep?: GateSleep;
	}>;
	/**
	 * Before the result is committed; replaces the result. Runs on every result the tool task writes: an executed
	 * call's, and the error results the Harness writes itself, told apart by their diagnostic code: a tool that does not
	 * resolve (`tool_unavailable`), invalid arguments (`invalid_arguments`, with `call.arguments` as the model sent
	 * them), a block (`blocked`), and, rebuilt from the call's partial output, an interruption (`interrupted`), the
	 * restart limit (`restart_limit`), and an abort (`aborted`, `abandoned`). Once the task was cut off more than
	 * `settings.restartLimit` times the hooks no longer run, since they may be what cuts it off, nor in the last attempt
	 * the scheduler gives an abort handler (restarts at the limit minus one). A result's `structuredOutput` is dropped
	 * when the Harness wrote it (a nested call a hook turns into a success gets the bounded output as a schema-less tool's
	 * does), and its `control` applies only to a call that completes (not to an interrupted, cut-off, or aborted one).
	 * An abort's hooks run inside the abort handler, which cannot be aborted: a slow hook delays `Conversation.abort()`.
	 */
	afterTool(
		call: ToolHookCall,
		result: ToolExecutionResult,
		api: HookApi,
		context: Context,
	): HookResult<ToolExecutionResult>;
}

/** Hooks of the built-in compaction task. */
export interface CompactionHooks {
	/**
	 * After range selection, before summarizing; the first decision wins. `entries` are the active entries the summary
	 * replaces, the head marker first, and `messages` their model context, the summarizer's source; `firstKept` is the
	 * first entry kept verbatim.
	 */
	beforeCompact(
		compaction: {
			readonly reason: CompactionReason;
			readonly entries: readonly EntryRecord[];
			readonly messages: readonly Message[];
			readonly firstKept: EntryId;
			readonly instructions?: string;
		},
		api: HookApi,
		context: Context,
	): HookResult<{ readonly kind: "decline" } | { readonly kind: "summary"; readonly summary: string }>;
}
