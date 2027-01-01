# Durable specification

`@earendil-works/pi-durable` is a durable, extensible agent harness. This document is normative.
It uses existing package types as follows:

```ts
import type { Context } from "@earendil-works/chord/context";
import type { Draft, Op } from "@earendil-works/chord/delta";
import type { JsonRepresentation, JsonValue } from "@earendil-works/chord/json";
import type { WatchCall, WatchEnd, WatchHandle } from "@earendil-works/chord/watch";
import type {
  AssistantMessage,
  CacheRetention,
  DeferredHandle,
  Message,
  Models,
  ModelThinkingLevel,
  TextContent,
  Tool,
  ToolCall,
  ToolReference,
  ToolResultMessage,
  Transport,
  UserMessage,
} from "@earendil-works/pi-ai";
import type { ExecutionEnv } from "@earendil-works/pi-durable/env";

type JsonObject = { [key: string]: JsonValue };
type TaskOutcomeError = { message: string; detail?: JsonValue };
```

Durable targets the transcript `SystemMessage` contract from pi-ai PR
[#9548](https://github.com/earendil-works/pi/pull/9548). `Message` includes that
type once the PR lands.

The core rule is:

> A Session atomically commits immutable entries, full task records, and
> Chord-tracked documents. Only committed state is observable. A commit marked
> deferred may be observed before it is stored (section 4.1).

## 1. Terms and invariants

- A **Session** owns one mutation line, conversations, entries, tasks,
  submissions, and documents.
- A **conversation** is a transcript scope. It may fork another conversation.
- An **entry** is an immutable transcript record.
- A **task** is a durable state machine attached to one conversation.
- A **document** is mutable JSON state represented by Chord operations and
  occasional complete bases.
- A **definition** is a typed token describing one document or document family.
- A **source** exposes committed document changes to Chord without exposing a
  mutable object.
- A **turn** is one assistant response and the tool calls it makes. A **run**
  is the sequence of turns from an admitted input to the final answer; turn
  boundaries (section 6) sit between its turns. A conversation is busy while a
  run is active.

Required invariants:

1. One Session commit is atomic across all record and document writes.
2. A stored commit is published once Storage made it durable, after the
   storage call that stored it settled, in line order (section 4), also when
   that call then rejects; a commit that fails before it is durable publishes
   nothing. Once the Session has failed, nothing more is published: a commit
   whose call settles after another error failed the Session, or whose turn to
   be published comes after that, is durable but unpublished, and reopening
   recovers it (section 10.1). A deferred commit (section 4.1) is published to watches and the
   conversation view when memory adopts it, once the commits before it are
   published, and to `observeCommits()` once it is stored.
3. All visible progress is durable, except what a deferred commit holds: what
   watches see can be ahead of Storage by up to that commit's window
   (`withinMs`), and a crash loses it. A commit is deferred only when its caller
   marks it so, and only when it changes nothing but existing latest,
   initial-fork conversation documents (section 4.1). Every stored document is
   a state memory had.
4. External effects do not run inside the Session mutation transaction.
5. Entries and IDs are immutable and never reused after a committed write.
6. Document drafts are fully revoked when their transaction callback settles:
   the Session synchronously prepares or aborts every open change at that point.
   Values assigned into a draft are copied by value and must be strict JSON.
7. The mutation line runs one commit callback at a time; their storage
   overlaps (group commit, section 4). A callback never observes what an
   unpublished commit wrote: at its first read or write of such a key it waits
   until that commit is stored and published. Commits are published in line
   order, and every outcome is delivered in line order. Commit/close observers
   run synchronously only to capture immutable state; document-state and watch
   user callbacks run later, as microtasks the line never waits for.
8. A storage error is fatal to the open Session (section 10.1), which must be
   reopened. A commit it fails publishes nothing, unless Storage had already
   made it durable (a durability receipt). Preparation and checkpoint failures occur before
   storage admission and roll back normally.

## 2. Core records

The concrete JSON representations may add bookkeeping fields, but must preserve
these contracts.

```ts
declare const idBrand: unique symbol;
type Id<Kind extends string, Type = unknown> = number & {
  readonly [idBrand]: {
    readonly kind: Kind;
    readonly type: Type;
  };
};
type ConversationId = Id<"conversation">;
type EntryId = Id<"entry">;
type TaskId<Result = unknown> = Id<"task", Result>;
type SubmissionId = Id<"submission">;
type DocumentId = Id<"document">;

declare const seqBrand: unique symbol;
/** Strictly increases between commits; gaps are permitted. */
type Seq = number & { readonly [seqBrand]: "sequence" };
const ROOT_CONVERSATION_ID = 1 as ConversationId;

type ConversationOwnership =
  | { readonly kind: "ownerless" }
  | { readonly kind: "task"; readonly taskId: TaskId };

type ConversationRecord = {
  readonly id: ConversationId;
  readonly parent?: {
    readonly conversationId: ConversationId;
    readonly at: EntryId;
  };
  readonly owner?: {
    readonly conversationId: ConversationId;
    readonly taskId: TaskId;
  };
};
```

The referenced pi-ai member is:

```ts
interface SystemMessage {
  role: "system";
  content: string | TextContent[];
  sections?: Record<string, string | null>;
  toolsAdded?: Tool[];
  toolsRemoved?: ToolReference[];
  timestamp: number;
}
```

In pi-ai, `content` is the base prompt on the leading message and additional
instruction text on later messages. `sections` is an ordered named patch: a
string adds or replaces a section, while `null` removes it. `toolsRemoved` is
applied before `toolsAdded` within one message. Replaying every system message
in transcript order yields the effective prompt and tool set.

Durable always writes `content: ""`. Every prompt part, including the preamble, is
a named section resolved from the conversation's agent (section 7.4).

```ts
type ContextEdit = {
  readonly target: EntryId;
} & (
  | { readonly action: "omit"; readonly messages?: never }
  | { readonly action: "replace"; readonly messages: readonly Message[] }
);

type EntryRecord = {
  readonly id: EntryId;
  readonly conversationId: ConversationId;
  readonly kind: string;
  readonly model?: readonly Message[];
  readonly data?: JsonValue;
  readonly head?: EntryId;
  readonly edits?: readonly ContextEdit[];
  readonly byTaskId?: TaskId;
};

type EntryDraft = Omit<EntryRecord, "id" | "conversationId" | "byTaskId" | "head"> & {
  readonly head?: EntryId | "self";
};

type SubmissionRecordBase = {
  readonly id: SubmissionId;
  readonly conversationId: ConversationId;
  readonly requestId?: string;
  /** Where its settlement is delivered as a signal (section 5.7). */
  readonly notify?: SubmissionNotify;
};

/** A task, and the key under which it gets `SubmissionSettled`. */
type SubmissionNotify = { readonly taskId: TaskId; readonly key: string };

type SubmissionRecord =
  | (SubmissionRecordBase & {
      readonly type: "input";
    } & (
      | {
          readonly status: "queued";
          readonly entry?: never;
          readonly answer?: never;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "placed";
          readonly entry: EntryId;
          readonly answer?: never;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "done";
          readonly entry: EntryId;
          readonly answer: EntryId;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "unanswered";
          readonly entry?: EntryId;
          readonly answer?: never;
          readonly reason: string;
          readonly detail?: JsonValue;
        }
    ))
  | (SubmissionRecordBase & {
      readonly type: "write";
    } & (
      | {
          readonly status: "queued";
          readonly entry?: never;
          readonly answer?: never;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "done";
          readonly entry: EntryId;
          readonly answer?: never;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "unanswered";
          readonly entry?: never;
          readonly answer?: never;
          readonly reason: string;
          readonly detail?: JsonValue;
        }
    ))
  /** A run without a user message (section 6): no entry, never queued. */
  | (SubmissionRecordBase & {
      readonly type: "continue";
    } & (
      | {
          readonly status: "placed";
          readonly entry?: never;
          readonly answer?: never;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "done";
          readonly entry?: never;
          readonly answer: EntryId;
          readonly reason?: never;
          readonly detail?: never;
        }
      | {
          readonly status: "unanswered";
          readonly entry?: never;
          readonly answer?: never;
          readonly reason: string;
          readonly detail?: JsonValue;
        }
    ));

type SubmissionSettlement =
  | { readonly status: "done"; readonly answer: EntryId }
  | { readonly status: "unanswered"; readonly reason: string; readonly detail?: JsonValue };

type SubmissionCreate = SubmissionRecord extends infer Record
  ? Record extends SubmissionRecord
    ? Omit<Record, "id">
    : never
  : never;
```

ID brands are compile-time only. IDs and sequences remain ordinary numbers in
memory, JSON, JSONL, and SQLite. Code applies a brand only at a trusted creation
or decoding boundary. The distinct sequence brand prevents an entity ID from
being used as a document commit point.

Conversation history parenting and task ownership are separate:

- `parent` controls inherited entries and historical documents.
- `owner` records task attribution and connects scopes for subtree abort and idle traversal. It is not an access-control capability.
- Creation always supplies `ConversationOwnership` explicitly. The Session
  derives the persisted owner's conversation from the named task; callers never
  construct the persisted owner pair.

A conversation's owner remains recorded after the owning task becomes terminal.

### 2.1 Entries and context

Entry IDs are Session-global and ordered. `parent.at` is an entry in the parent
history visible to the child.

The active transcript is the raw entry range from the newest applicable `head`
through the tail. A head on an entry changes subsequent context; it does not
remove older entries from storage. Fork traversal is child entries followed by
parent entries through each `parent.at` cap.

Context derivation:

1. Find the newest visible entry `H` at or before the cutoff that has `head`.
2. Let `from = H.head`, or transcript start when `H` is absent.
3. Scan visible entries from `from` through the cutoff.
4. For each target, the newest edit in that range wins. `omit` contributes no
   model messages; `replace` contributes its `messages` instead of the target's.
5. If `H` exists, context entries are `H` followed by non-head entries in the
   range. Otherwise they are the range.
6. Keep every positional system message and its tool/section changes.
7. Move each assistant's tool results, found before the next assistant message,
   directly after it in tool-call order, ahead of any intervening user or system
   message. The provider protocol requires results to follow their call.
8. Synthesize an error result for every call without one, for example after a
   fork cut or at an interrupted tail. Drop tool results with no preceding call.
9. Exclude model-less entries and assistant messages with `aborted`, `error`, or
   `deferred` stop reasons from future provider requests.
10. Move the first system message to the front when only user messages
    precede it, or when it is the baseline's: the first `pi.system` entry after
    `H`, unless an edit targets it. Generation writes it with every section and
    tool in effect before the first request after a compaction or reset, and
    omits the retained `pi.system` entries. Without `H`, the first `pi.system`
    entry is the baseline unless an earlier entry carries a system message, in
    its messages or an edit's replacement, even one an edit omits later: only
    then did generation write it with every section and tool in effect, before
    the first request or once an agent without any gets one. A run's input
    is committed before generation renders the system prompt, so the context
    otherwise starts with the input, or with the kept history, assistant
    messages included. Providers treat only a leading system message as the
    initial prompt and tool set; without one, a later tool change rewrites the
    request's tool list and invalidates the whole prompt cache. Only the first
    system message moves, so replay gives the same sections and tools. Any other
    system message with an assistant message before it stays in place, since
    moving it would change what it means; a retained system message of another
    kind ahead of the baseline therefore keeps the baseline from leading.
    Stored entries and `contributions` keep the committed order.

The conversation view (section 9.3) carries a window over the visible
entries in ID order, head markers in place; `Conversation.context()` derives
the active transcript. UI reduction and model-context reduction are separate
consumers. Entries outside the window are available through the owning
`Conversation` object's cursor-based `entries()` scan.

### 2.2 Public Harness surface

This is the v1 host-facing API.

```ts
type ModelRef = {
  readonly provider: string;
  readonly modelId: string;
};

type UserInput = UserMessage["content"];

type SubmissionDraft = {
  readonly requestId?: string;
  /** Deliver `SubmissionSettled` to this task under this key in the commit that settles the submission (section 5.7). */
  readonly notify?: SubmissionNotify;
} & (
  | {
      readonly type: "input";
      readonly content: UserInput;
      readonly whenBusy?: "steer" | "followUp" | "reject";
      /** `reject`: an idle conversation rejects the input with `ConversationIdle` (section 6). */
      readonly whenIdle?: "reject";
      /** `keep`: a conversation abort or abort cascade leaves the input queued (section 6). */
      readonly onAbort?: "withdraw" | "keep";
      /** Place the input as this entry (`{ kind, data? }`); default `pi.user` without data; `pi.` kinds are reserved for pi core. */
      readonly entry?: InputEntry;
    }
  | {
      readonly type: "write";
      readonly entry: EntryDraft;
      readonly content?: never;
      readonly whenBusy?: never;
      readonly whenIdle?: never;
    }
  /** Start a run on the context as it is, without a user message; idle only (section 6). */
  | {
      readonly type: "continue";
      readonly content?: never;
      readonly entry?: never;
      readonly whenBusy?: never;
      readonly whenIdle?: never;
    }
);

type InputSubmissionDraft = Extract<SubmissionDraft, { readonly type: "input" }>;

/** Runs inside the creating commit, after the creation hook and the `agent` change. */
type ConversationInit = (tx: Tx, conversationId: ConversationId) => void | Promise<void>;

type ConversationCreateOptions = {
  readonly ownership: ConversationOwnership;
  /** Applied in the creating commit after the creation hook's copy, before `init`. */
  readonly agent?: AgentChange;
  readonly init?: ConversationInit;
};

type AnyTask = {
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

type HarnessOptions<Tool extends ToolRegistration = ToolRegistration> = {
  /** The pi-ai Models interface, or a function returning the current one, called at each use. */
  readonly models: Models | (() => Models);
  readonly registry: RegistryReader<Tool>; // section 7.1
  /** Run settings, or a function returning the current ones; read at each use either way. */
  readonly settings?: HarnessSettings | (() => HarnessSettings | undefined);
  /** Builds a conversation's environment. Never called on the Session line; may be async. */
  readonly env?: (
    target: { readonly conversationId: ConversationId; readonly cwd?: string; readonly read: DocumentReader },
    context: Context,
  ) => ExecutionEnv | undefined | Promise<ExecutionEnv | undefined>;
  /** Runs in every commit that creates or forks a conversation, after the built-in creation hook (below). */
  readonly conversationCreated?: (tx: Tx, conversation: ConversationRecord) => void | Promise<void>;
  /**
   * Wall clock for sleeps, retries, message timestamps, and task lifecycle times, epoch milliseconds. Default
   * `Date.now`. Sleeping tasks store deadlines on it, so every process that opens one storage uses one clock.
   */
  readonly now?: () => number;
  /**
   * Arms every timer of the Session and Harness (section 5.6). `background` timers only free memory and may be
   * declined by returning `undefined`; the others pace or resume work. Default `setTimeout`, background timers
   * unreferenced, or declined in Cloudflare Workers and where they cannot be unreferenced.
   */
  readonly setTimer?: (
    callback: () => void,
    delayMs: number,
    options: { readonly background: boolean },
  ) => (() => void) | undefined;
  /**
   * Replaces the timer for sleeping tasks (section 5.6): called with `Harness.wake()` after open and whenever it
   * changes, in a microtask after the commit that changed it was adopted; the host arms its own wakeup and calls
   * `resume()` when it fires.
   */
  readonly onWake?: (wake: Wake) => void;
  /**
   * Failures that do not fail the calling operation, and the Session's failure, once; `report.kind` says where each
   * came from (section 10.1).
   */
  readonly onReport?: (report: Report) => void;
};

/** Curated pi-ai request options; absent fields use pi-ai defaults. */
type ConversationStreamOptions = {
  transport?: Transport;
  timeoutMs?: number;
  /** Provider/SDK retries inside one request attempt. */
  maxRetries?: number;
  maxRetryDelayMs?: number;
  headers?: Record<string, string>;
  metadata?: JsonObject;
  cacheRetention?: CacheRetention;
  deferred?: boolean | { window?: "15m" | "1h" | "24h" };
};

/** Durable generation attempt retries; the JSON shape of pi-ai `RetryPolicy`. */
type ConversationRetryPolicy = {
  enabled: boolean;
  maxRetries: number;
  baseDelayMs: number;
  maxAgentDelayMs?: number;
};

/** Automatic compaction thresholds (section 8.7); manual compaction ignores `enabled`. */
type CompactionPolicy = {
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
 * Of the harness (`HarnessSettings.compaction`) or of one conversation (`AgentState.compaction`). `modelOverrides` is
 * keyed by exact `"provider/modelId"`; each field it sets replaces the general one for that model. Readers resolve the
 * policy for the conversation and model they act for (section 8.7; see the reader table below).
 */
type CompactionSettings = Partial<CompactionPolicy> & {
  readonly modelOverrides?: Readonly<Record<string, Partial<CompactionPolicy>>>;
};

type ToolExecutionMode = "parallel" | "sequential";

/** How many queued items of one mode a boundary selects (section 6). */
type QueueMode = "all" | "one-at-a-time";

/** Read at every resolution and never copied; getters are fine. Synchronous: some readers run on the Session line. */
type HarnessSettings = {
  /** Default extension selection; absent: every installed extension, in install order. */
  readonly extensions?: readonly Extension[];
  readonly stream?: ConversationStreamOptions;
  readonly retry?: Partial<ConversationRetryPolicy>;
  readonly compaction?: CompactionSettings;
  readonly toolExecution?: ToolExecutionMode;
  readonly steeringMode?: QueueMode;
  readonly followUpMode?: QueueMode;
  /**
   * How long an inactive conversation keeps its last context read in memory, so its next run reads only newer entries.
   * Inactive: idle, or with all its live work parked (sleeping, waiting, or holding an outcome). Active conversations
   * always keep it; `0` drops it once the conversation is inactive.
   */
  readonly contextRetentionMs?: number;
  /** How long a loaded document no watch observes stays in memory after its last use (section 4). */
  readonly documentRetentionMs?: number;
  /** What a failed run does with the inputs queued behind it (section 6). */
  readonly afterFailedRun?: "keep" | "continue" | "withdraw";
  /** Restarts in a row without progress after which a task ends instead of running again (section 5.4). */
  readonly restartLimit?: number;
};

/** Resolved: every field over its built-in default, object fields merged. */
type Settings = {
  readonly extensions?: readonly Extension[]; // default: every installed extension, in install order
  readonly stream: ConversationStreamOptions; // default {}
  readonly retry: ConversationRetryPolicy; // { enabled: true, maxRetries: 3, baseDelayMs: 2000, maxAgentDelayMs: 60000 }
  readonly compaction: CompactionPolicy & Pick<CompactionSettings, "modelOverrides">; // { enabled: true, reserveTokens: 16384, keepRecentTokens: 20000, backgroundTokens: 32768 }
  readonly toolExecution: ToolExecutionMode; // "parallel"
  readonly steeringMode: QueueMode; // "one-at-a-time"
  readonly followUpMode: QueueMode; // "one-at-a-time"
  readonly contextRetentionMs: number; // 600000
  readonly documentRetentionMs: number; // 600000
  readonly afterFailedRun: "keep" | "continue" | "withdraw"; // "keep"
  readonly restartLimit: number; // 5
};

/** Stored choices of one conversation; names, not objects. Unset fields follow the host. */
type AgentState = {
  model?: ModelRef;
  thinkingLevel?: ModelThinkingLevel;
  /** An array selects exactly these extensions, in order. An object edits the host default selection. */
  extensions?: string[] | { add?: string[]; remove?: string[] };
  /** Filters the selected extensions' tools: the enabled tools. An array enables exactly these, in order. */
  tools?: string[] | { remove: string[] };
  /**
   * Filters the enabled tools the model may call: the tools it is offered. Unset: all but deferred ones. An array:
   * exactly these, in order, deferred ones too. An object: all but deferred ones and those in `remove`, in registry
   * order, followed by the deferred tools in `add` that are not in `remove`, in `add` order.
   */
  modelTools?: string[] | { remove?: string[]; add?: string[] };
  /** Rendered after every extension section, as the section `instructions`. */
  instructions?: string;
  /** Directory within the environment's file system, passed to `HarnessOptions.env`. */
  cwd?: string;
  /** Tool rounds one run takes at most (section 8.5); an integer, `1` or more; unset, no limit. */
  maxTurns?: number;
  /** This conversation's compaction settings over the harness's (section 8.7). */
  compaction?: CompactionSettings;
};

/** Built-in rewindable agent document; see below. */
declare const AgentDoc: RewindableConversationDocToken<AgentState>;

/** Objects are handles for their names. */
type AgentChange = {
  readonly model?: ModelRef | null;
  readonly thinkingLevel?: ModelThinkingLevel | null;
  readonly extensions?:
    | readonly Extension[]
    | { readonly add?: readonly Extension[]; readonly remove?: readonly Extension[] }
    | null;
  readonly tools?: readonly ToolRegistration[] | { readonly remove: readonly ToolRegistration[] } | null;
  readonly modelTools?:
    | readonly ToolRegistration[]
    | { readonly remove?: readonly ToolRegistration[]; readonly add?: readonly ToolRegistration[] }
    | null;
  readonly instructions?: string | null;
  readonly cwd?: string | null;
  /** `configure()` throws a `RangeError` unless it is an integer `1` or more, or `null`. */
  readonly maxTurns?: number | null;
  /** Replaces the stored settings as a whole; `configure()` throws a `RangeError` unless every token count is an integer `0` or more. */
  readonly compaction?: CompactionSettings | null;
};

/** One change in any commit. A given field replaces the stored one; `null` clears it; `undefined` changes nothing. */
function configure(tx: Tx, conversationId: ConversationId, change: AgentChange): Promise<void>;

/** A conversation's agent resolved against a registry snapshot and the settings (section 7.1). */
type Agent<Tool extends ToolRegistration = ToolRegistration> = {
  readonly model?: ModelRef;
  readonly thinkingLevel: ModelThinkingLevel;
  readonly extensions: readonly Extension<Tool>[];
  /** Offered to the model: enabled, `callers` includes `model`, and selected by `modelTools`. */
  readonly tools: readonly Tool[];
  /** Nested calls resolve among these: enabled, and `callers` includes `tools`. */
  readonly callable: readonly Tool[];
  /** Enabled deferred tools the model may call and is not offered yet, in registry order. */
  readonly deferred: readonly Tool[];
  /** Extension sections, then `instructions` when set. */
  readonly sections: readonly PromptSection<Tool>[];
  readonly instructions?: string;
  readonly cwd?: string;
  readonly maxTurns?: number;
  readonly compaction?: CompactionSettings;
};

/** Entry whose `data` has type `D`; `never` means the kind carries no data. */
type TypedEntry<D extends JsonValue> = Omit<EntryRecord, "data"> &
  ([D] extends [never] ? { readonly data?: never } : { readonly data: D });

type TypedEntryDraft<D extends JsonValue> = Omit<EntryDraft, "kind" | "data"> &
  ([D] extends [never] ? { readonly data?: never } : { readonly data: D });

interface Entry<D extends JsonValue = never> {
  readonly kind: string;
  is(entry: EntryRecord | undefined): entry is TypedEntry<D>;
}

function defineEntry<D extends JsonValue = never>(kind: string): Entry<D>;

type ContextView = {
  readonly head: EntryRecord | undefined;
  readonly entries: readonly EntryRecord[];
  /** Per entry of `entries`, its model messages after edits and rule 9, before rules 7 and 8. */
  readonly contributions: readonly (readonly Message[])[];
  readonly messages: readonly Message[];
};

type SettledSubmissionRecord = SubmissionRecord & {
  readonly status: "done" | "unanswered";
};

interface Submission {
  readonly id: SubmissionId;
  status(context: Context): Promise<SubmissionRecord>;
  /**
   * Resolves once the input is answered or unanswered: at the answer, also while the run still waits for its after-run
   * tasks (section 8.3), so the conversation may still be busy; with `onYield` tasks, once they let the answer stand.
   */
  wait(context: Context): Promise<SettledSubmissionRecord>;
  abort(context: Context): Promise<"aborted" | "already_placed" | "settled">;
}

type SettledTask<R> = TaskRecord<JsonValue, JsonValue, R> & {
  readonly state: Extract<TaskState<JsonValue, R>, { status: "terminal" }>;
};

type TaskInspection = {
  readonly record: TaskRecord<JsonValue, JsonValue, JsonValue>;
  readonly state:
    | { readonly kind: "running" }
    | { readonly kind: "pending"; readonly migrates: boolean }
    | { readonly kind: "waiting"; readonly on: readonly TaskId[] }
    /** A sleep that cannot wake yet (section 5.6): `until`, when set, not reached, and no listed signal arrived. */
    | { readonly kind: "sleeping"; readonly until?: number }
    /** Outcome held until its ordinary owned work drains (section 5.5). */
    | { readonly kind: "completing" }
    | {
        readonly kind: "blocked";
        readonly reason: "missing_task" | "task_too_old" | "migration_failed";
        readonly error?: unknown;
      };
};

/** When the Session next needs a running process (section 5.6). */
type Wake = { readonly active: boolean; readonly at?: number };

/** What a report is about (section 10.1). */
type ReportTask = { readonly id: TaskId; readonly kind: string; readonly conversationId: ConversationId };
type HostCallback = "now" | "settings" | "registry" | "env" | "models" | "setTimer" | "onWake" | "telemetry";
type ReportInfo =
  | { readonly kind: "storage_failed" }
  | {
      readonly kind: "task_faulted";
      readonly task: ReportTask;
      readonly extension?: string;
      readonly reason: "threw" | "restart_limit";
    }
  | {
      readonly kind: "task_interrupted";
      readonly task: ReportTask;
      readonly extension?: string;
      readonly reason: "restart_limit" | "interrupted";
      readonly restarts: number;
    }
  | { readonly kind: "migration_failed"; readonly task: ReportTask; readonly extension?: string }
  | {
      readonly kind: "task_outdated";
      readonly task: ReportTask;
      readonly extension?: string;
      readonly reason: "missing_task" | "task_too_old" | "migration_failed";
    }
  | { readonly kind: "task_error"; readonly task: ReportTask; readonly extension?: string }
  | {
      readonly kind: "extension_error";
      readonly extension?: string;
      readonly task?: ReportTask;
      readonly conversationId?: ConversationId;
    }
  | { readonly kind: "host_error"; readonly callback: HostCallback; readonly task?: ReportTask }
  | { readonly kind: "listener_error" };
/** One report: what it is about, and the error. */
type Report = ReportInfo & { readonly error: unknown };

type HarnessInspection = {
  readonly scheduling: "paused" | "running" | "closing";
  readonly tasks: readonly TaskInspection[];
  /** Queued and placed submissions in ID order. */
  readonly submissions: readonly SubmissionRecord[];
};

type ConversationWatch = WatchHandle<ConversationView>;

type HooksOf<K> = K extends Task<infer _I, infer _S, infer _R, infer H>
  ? H
  : never;

interface Conversation {
  readonly id: ConversationId;
  submit(submission: SubmissionDraft, context: Context): Promise<Submission>;
  /** Admit inside the caller's commit, with the same rules; stored with that commit (section 6). */
  admit(tx: Tx, submission: SubmissionDraft): Promise<SubmissionId>;
  /** Resolved with the current registry snapshot and settings. */
  agent(context: Context): Promise<Agent>;
  /** `configure()` in its own commit. */
  configure(change: AgentChange, context: Context): Promise<void>;

  commit<T>(
    change: (tx: Tx) => T | Promise<T>,
    context: Context,
    /** As for `Session.commit()` (section 4.1). */
    options?: CommitOptions,
  ): Promise<T>;
  /** With `at`, the context as of that visible entry, as `fork(at)` would start with. */
  context(context: Context, options?: { readonly at?: EntryId }): Promise<ContextView>;
  entries(
    query: Omit<EntryQuery, "conversationId">,
    limit: number,
    cursor: Cursor | undefined,
    context: Context,
  ): Promise<Page<EntryRecord, Cursor>>;
  fork(
    at: EntryId,
    options: ConversationCreateOptions,
    context: Context,
  ): Promise<Conversation>;
  compact(instructions: string | undefined, context: Context): Promise<TaskId<CompactionResult>>;
  admitCompaction(tx: Tx, instructions?: string): Promise<TaskId<CompactionResult>>;
  reset(handoff: string | undefined, context: Context): Promise<void>;
  /**
   * `{ background: true }` also aborts background work under the conversation (section 5.4). Resolves with the
   * queued inputs it withdrew.
   */
  abort(context: Context, options?: { readonly background?: boolean }): Promise<ConversationAbortResult>;
  waitForIdle(context: Context): Promise<void>;
  /** The structural view (section 9.3) as a watch; `window` bounds its entries. */
  watch(context: Context, window?: ConversationWindow): Promise<ConversationWatch>;
}

interface Harness extends Session {
  resume(): void;
  /** When the Session next needs a running process, from memory; also while paused (section 5.6). */
  wake(): Wake;

  root(
    context: Context,
    options?: { readonly agent?: AgentChange; readonly init?: ConversationInit },
  ): Promise<Conversation>;
  conversation(id: ConversationId, context: Context): Promise<Conversation | undefined>;
  createConversation(options: ConversationCreateOptions, context: Context): Promise<Conversation>;

  getTask<R>(id: TaskId<R>, context: Context): Promise<TaskRecord<JsonValue, JsonValue, R> | undefined>;
  inspect(context: Context): Promise<HarnessInspection>;
  submission(id: SubmissionId, context: Context): Promise<Submission | undefined>;
  abortSubmission(
    id: SubmissionId,
    context: Context,
    conversationId?: ConversationId,
  ): Promise<"aborted" | "already_placed" | "settled" | "not_found">;
  abortTask(id: TaskId, context: Context): Promise<"marked" | "terminal">;
  /** `tx.signal()` (section 5.7) in a commit of its own. */
  signal<T>(taskId: TaskId, token: SignalToken<T>, key: string, value: T, context: Context): Promise<SignalResult>;
  waitForTask<R>(id: TaskId<R>, context: Context): Promise<SettledTask<R>>;
  waitForIdle(context: Context): Promise<void>;
  /** Session total of every conversation's `pi.usage` (section 8.6). */
  usage(context: Context): Promise<UsageState>;
  /** Live tasks as a structural view (section 9.4), as a watch. */
  watchTaskGraph(context: Context): Promise<TaskGraphWatch>;
  /** Synchronous observers of a conversation view and of the task graph, for adapters (section 9.1). */
  observeConversation(id: ConversationId, observer: Observer<ConversationView>, context: Context, window?: ConversationWindow): Promise<Observation<ConversationView>>;
  observeTaskGraph(observer: Observer<TaskGraph>, context: Context): Promise<Observation<TaskGraph>>;
}

declare const Harness: {
  open<Tool extends ToolRegistration>(
    storage: Storage,
    options: HarnessOptions<Tool>,
    context: Context,
  ): Promise<Harness>;
};
```

Typed documents and the structural conversation watch are the state surfaces;
there are no fixed rewindable or sticky accessors, namespace router, semantic view
events, or manual Chord view bridge. `submit()` durably admits either a
user input or passive entry write and returns one `Submission` that tracks its
settlement.

`Harness.open()` binds the Session to one application-owned registry (section
7.1). `createRegistry()` always holds the built-in task definitions (section 8),
and open rejects a registry whose snapshot lacks any of them.
Open changes surviving `running` tasks to `pending`, keeps `waiting` tasks
waiting and `sleeping` tasks asleep (a tool call parked at its gates is asked
again at the first scheduling pass, section 7.2), and re-evaluates finalization and `failFast` for `completing` and
`waiting` tasks (section 5.5). It never migrates or terminalizes a task because
its definition is missing or unmigratable. Such a task stays `pending`, `waiting`, or `sleeping` and is **blocked**: the
scheduler skips it and reconsiders it whenever the registry changes (section
5.4). Any built-in document touched by recovery migrates through its ordinary
typed access path. Open does not scan or migrate other documents. No handler
dispatches during open. Applications should install their extensions before
open so recovered work can resume immediately; an install after open also
unblocks it.

The root conversation always has reserved ID `ROOT_CONVERSATION_ID` (`1`).
`root(context, { agent, init })` creates it lazily: when the root is absent, one
commit on the Session line creates the ownerless root, runs the creation hook
(below), applies `agent` with `configure()`, and runs `init(tx, rootId)`. When
the root already exists, `agent` and `init` are ignored and no write occurs.
Reopen finds the same root by its reserved ID. A conversation whose agent has no
model produces a durable `no_model` generation failure.

`resume()` is idempotent while running: it enables scheduling and makes sleeping
tasks whose time has come runnable, which is how a host wakeup resumes them
(section 5.6). It does not repeat open-time reconciliation, and it throws after
close. Work that must happen
before any task runs, such as installing extensions or seeding, happens before
`resume()`. Calls that ask for progress also enable scheduling, so they never
wait on a paused Harness: `Conversation.submit()`, `Conversation.admit()`,
`Conversation.compact()`, `Conversation.admitCompaction()`, `Conversation.abort()`,
`Submission.wait()`, `Harness.signal()`,
`Harness.waitForTask()`, `Harness.waitForIdle()`, and
`Conversation.waitForIdle()`. Recovered work starts with them. A viewer that only reads never enables scheduling: `inspect()`,
`getTask()`, `submission()`, `Submission.status()`, `usage()`, document reads,
every conversation read, state, and watch, and the task graph.

`HarnessOptions.readOnly` opens a viewer of a session another process drives,
such as a synced copy on a device that only shows it. Open loads live tasks as
committed, `running` ones included, and reconciles nothing. Every commit with
writes rejects with `ReadOnlySession` before it reaches Storage, so the Session
stays healthy; a commit that writes nothing succeeds. `resume()` throws
`ReadOnlySession`, and every call that enables scheduling rejects with it.
`wake()` is always inactive and `onWake` is never called. Reopening without
`readOnly` recovers as usual: the viewer counted no restart. The option does not
reach the Storage, which is opened before the Harness: a backend whose open
repairs files, such as JSONL (section 11.3), needs its own read-only open.

`createConversation({ ownership, agent, init })` and
`fork(at, { ownership, agent, init })` commit atomically: the conversation, its
explicitly selected ownership, the creation hook's documents, the `agent`
change, and every write made by `init`.
A first input is an ordinary `submit()` afterward. A request ID makes a retried
`submit()` to the same conversation exactly-once; a host that must survive a
crash between the two calls first finds its conversation again, for example
through a key written by `init`. Host callers must choose ownerless or task
ownership; neither the Harness nor a conversation handle infers ownership from
call context.

Every Harness commit that creates or forks a conversation runs the built-in
creation hook in the same commit, whether through the conveniences or through
raw `tx.createConversation()` and `tx.forkConversation()`, for example inside a
tool commit. It runs inside `tx.createConversation()` and
`tx.forkConversation()`, before they return, so a `configure()` later in the
same callback overrides its copy. It creates empty `pi.live`, `pi.inbox`, and
`pi.usage`, creates `pi.provider` with a fresh provider-facing UUIDv7, and handles
`pi.agent`:

- A fork keeps the `asOf` copy of its parent's `pi.agent` (section 3.7),
  whatever its ownership.
- A new task-owned conversation gets a copy of the stored `pi.agent` of the
  owner task's conversation, every field, `instructions` included. A later
  change to the owner does not reach the child. Fields the owner leaves unset
  stay unset and follow the host.
- A new ownerless conversation gets an empty `pi.agent`, `{}`.

`HarnessOptions.conversationCreated`, if given, then runs in the same commit
with the new record, for every creation path, so the host can create the
documents its application needs in every conversation; the record's `parent`
and `owner` tell forks and task-owned conversations apart. Table reads throw
`ReadAfterWrite` there, as in `init`, and a throw fails the creating commit.
The conveniences then apply their `agent` change and run `init`. Extensions
have no creation hook, so their hooks and sections treat an absent document of
their own as its default. A conversation created by a plain Session has no
built-in documents.

```ts
// In a tool's commit. The child starts as a copy of this conversation's agent: model, extensions, tools, cwd.
const child = await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } });
// A cheaper model, only the read tool, and its own worktree; everything else stays as copied.
await configure(tx, child.id, { model: haiku, tools: [readTool], cwd: worktree });
```

`init` runs after the conversation creation, which is a table write, so table
reads inside it throw `ReadAfterWrite` (section 4). Document access remains
available.

The built-in agent document is final at version 1:

| field | value |
|---|---|
| kind | `pi.agent` |
| version | `1` (no migration) |
| scope/history/fork | conversation, `rewindable`, `asOf` |
| schema | `AgentState` |
| `initial()` | `{}` |
| checkpoint | complete base on every change |
| view mount | `docs["pi.agent"]` |

It stores only what someone chose for the conversation: extension and tool
names, never code, and no prompt text other than `instructions`. Code comes
from the registry by name when the agent is resolved (section 7.1).
`configure(tx, id, change)` edits it in any commit, including the one that
creates or forks the conversation; `Conversation.configure()` does so in its own
commit. `Conversation.agent()` resolves it with the current registry snapshot
and settings, reading an absent document as `{}`; it never writes.

`configure()` replaces whole fields: a given field replaces the stored one,
`null` clears it, and `undefined` leaves it. Extension and tool objects stand
for their names, so an old object of an extension that was installed again
still selects it.

```ts
await root.configure({ tools: { remove: [editTool] } }, context);
await root.configure({ tools: { remove: [bashTool] } }, context); // edit is offered again
await root.configure({ tools: null }, context); // every tool of the selected extensions again
```

A UI toggle therefore reads the current value and writes the new one. An
`extensions` object `{ add, remove }` always edits the host default selection
(section 7.1), never a copied selection, whether that is an array or an
`{ add, remove }` object; to edit a copied selection, write an array computed
from the resolved agent's `extensions`.

Nothing checks that a stored extension or tool name is installed. The document
records choices; the registry records what this process can execute now. A
stored name may therefore be uninstalled, for example during extension reload,
after restart before installation, or in a fork opened by a process that lacks
an extension. Resolution skips it, the document is never rewritten because of
registry movement, and the name takes effect again when it is installed again.

A change neither starts generation nor appends a system entry. Request
preparation later compares the desired prompt and tools with transcript history
and appends the required positional system baseline or delta (section 7.4).

The built-in provider document is final at version 1:

| field | value |
|---|---|
| kind | `pi.provider` |
| version | `1` (no migration) |
| scope/history/fork | conversation, `latest`, `initial` |
| schema | `{ sessionId: string }` |
| `initial()` | `{ sessionId: uuidv7() }` |
| checkpoint | complete base on every change |
| view mount | `docs["pi.provider"]` |

The UUID is a provider-facing conversation identity, not the numeric Durable
`ConversationId` and not an enclosing application's Session ID. Every new,
task-owned, raw-created, and forked conversation receives its own UUID in its
creating commit; a fork never copies its parent's UUID. Generation requests and
compaction summarization pass it to pi-ai as `options.sessionId`. Reset,
compaction, model changes, and reopen do not change it. A legacy conversation without the document creates and persists it
on the Session line before its first generation or compaction provider request.
Concurrent callers therefore observe one winner. Provider behavior still
applies: for example, Codex suppresses cache/session identity when
`cacheRetention` is `"none"`.

A missing tool implementation never fails a request. Request preparation offers
only the agent's resolved tools. If the replayed tool state still offers a tool
that no longer resolves, the appended system delta lists it in `toolsRemoved`;
when it resolves again, a later delta adds its current declaration. When the
model calls a tool that its request did not offer, or whose implementation does
not resolve when its tool task runs (section 7.3), an error tool result with
an error diagnostic with code `tool_unavailable` (section 7.3) states that the tool is not available,
and the run continues so the model can react (section 8.3).

`HarnessOptions.settings` holds Harness-wide run policy: the default extension
selection, request options, retry, compaction thresholds, tool execution, and
queue modes. Nothing copies or stores it. Every reader resolves it anew into
`Settings`, each absent field over its built-in default and object fields merged
key by key, and uses that value for one decision (section 7.1 lists the
readers). A settings object with getters, or a `settings` function, therefore
follows the user's preferences without a Session write. `models` works the same
way: a function is called at each use (generation and compaction requests,
`runtime.models`, `api.models` of hooks and tools at each access), so a host can
replace its model configuration without reopening the Harness. Settings are synchronous because queue
modes are read on the Session line. `stream` is forwarded to generation
requests; `stream.maxRetries` are provider retries inside one request, while
`retry` governs durable generation attempts (section 8.3). Settings changes make
no commit and change no view.

```ts
// The user's settings, read live through getters.
class UserSettings implements HarnessSettings {
  readonly manager: SettingsManager;
  constructor(manager: SettingsManager) {
    this.manager = manager;
  }
  get stream() {
    return { timeoutMs: this.manager.get("timeoutMs") };
  }
  get compaction() {
    return { enabled: this.manager.get("autoCompact") };
  }
}
manager.set("autoCompact", false); // no Session write; every conversation follows at its next threshold check
```

`HarnessOptions.env` builds a conversation's execution environment from its ID,
its agent's `cwd`, and a `DocumentReader` for committed documents. The Harness
never calls it on the Session line and calls it at each use:

- The tool task calls it for each execution and passes the result as `api.env`
  (section 7.3). A rerun after recovery gets the conversation's environment at
  that time, including its current `cwd`. A throw becomes an ordinary error
  result of the call.
- Generation `prepare` calls it once for the section renderers (`input.env`,
  section 7.4). A throw is reported, and the sections render with
  `env: undefined`.
- `runtime.env(context)` calls it for custom tasks and rejects with its error.

Without an `env` option, or when it returns `undefined`, there is no
environment. The host caches what is expensive, such as one environment per
directory. Extensions read the built environment, such as `env.cwd`, never a
descriptor. An application that needs more than a directory per conversation
keeps that in its own document and reads it through `target.read`:

```ts
// Absent: the conversation runs locally. Only conversations with this document run in a container.
// Subagents do not copy it: their creator writes it too when they should run in the container.
const ContainerDoc = defineDoc<{ image: string }>({
  kind: "app.container", version: 1, scope: "conversation", history: "latest", fork: "current",
  initial: () => ({ image: "node:22" }),
  checkpointWhen: () => false,
});
const harness = await Harness.open(storage, {
  models,
  registry,
  env: async ({ conversationId, cwd, read }, context) => {
    const container = await read.snapshot(ContainerDoc, conversationId, context);
    return container !== undefined
      ? containers.env(container.image, cwd ?? "/work", context)
      : localEnv(cwd ?? process.cwd()); // cached NodeExecutionEnv per directory
  },
}, context);
```

Agent and settings changes take effect when their readers resolve them (section
7.1). Generation preparation resolves the agent once per request and fixes that
turn's prompt, offered tools, model, and request options. A change made while
the turn runs applies at the next preparation. A tool the model already called
is resolved when its tool task runs; when its name is no longer among the
agent's tools, because the filter, the selection, or the registry changed, the
call produces `tool_unavailable` (section 7.3). The retry
policy is read when generation classifies an attempt's result, because it
governs the next attempt (section 8.3).

A `Conversation.commit()` is a Session commit bound to that conversation.
`tx.createTask()` defaults `TaskOptions.conversationId` to the bound conversation.
`Conversation.entries()` binds the query to that conversation and paginates its
fork-aware stored history; callers cannot substitute another conversation ID.
Generic Session-wide document operations remain available directly on `Harness`
because `Harness extends Session`.

`fork()` requires a concrete visible parent entry and explicit ownership, then
applies section 3.7.
`compact()` admits a manual compaction task in one commit and returns its ID,
not its future summary entry. `admitCompaction(tx, instructions?)` admits the
same task inside the caller's commit. It rejects a transaction from another
Session. The task and its `pi.live` status are stored with the caller's writes
or not at all. Wait for the task only after the commit succeeds.
The task is conversation-owned and not background,
so `Conversation.abort()` cancels it and idle waits include it. It does not take
run control, so it does not make the conversation busy: the conversation keeps
working while it summarizes, and its summary is placed through a write
submission, at once when idle, otherwise at the next boundary (section 8.7). `reset()` durably admits a write submission of a
`pi.reset` entry (section 8.1) with `head: "self"`, carrying the handoff text as
a user message when given, and then resolves; while busy, placement follows
section 6 and may occur later. Observe its placement through the conversation
watch. An idle wait does not guarantee placement of queued passive writes.

`abortTask()` commits `abortRequested`, then signals and joins the active run;
the scheduler then starts the abort invocation and marks the foreground-owned
subtree in its next reconcile commit (section 5.4). `Conversation.abort()` withdraws queued
input submissions (except `onAbort: "keep"` ones, section 6), marks non-background tasks selected by ordinary ownership
traversal, signals them, and resolves only after that scope is ordinarily idle.
Passive writes and background subtrees survive. Conversation idle means no live
non-background task selected from that conversation. Harness idle applies the
same traversal from every ownerless conversation root. Waiting, sleeping, and
`completing` work is still live and therefore not idle, though `wake()` may
report it inactive (section 5.6). Cancelling an idle
wait aborts only that waiter.

Conversation handles are stateless; compare them by `id`. Hosts discover
conversations through lookups and scans. There is no creation listener; the task
graph view (section 9.4), `inspect()`, and the idle waits report live work.

`submit()` returns after durable admission, not settlement. An input submission
creates a user message with the Harness clock's timestamp at placement, which is
admission when it is placed at once; `whenBusy` defaults to
`followUp`. A write submission uses the ordered passive path in section 6 and
never starts generation. `Submission.wait()` settles an input only after its
answer or terminal failure; it settles a write when the entry is placed or the
write becomes terminally unplaceable. Cancelling `wait()` only cancels that wait.
It does not withdraw the submission; `Submission.abort()` is the explicit queued
withdrawal operation. `Harness.submission()` reacquires a submission after
reopen; records remain queryable after settlement.

`abortTask()` durably requests cancellation and returns `marked` after the mark
is committed and any active run invocation has joined, or after a blocked task
without live ordinary owned work has been settled as `orphaned` (section 5.4).
The abort invocation starts once the task's ordinary owned work is no longer
live; a `completing` task is only marked, and its final record keeps its held
outcome with `abortRequested: true` (section 5.5). It does not await terminal
settlement. `waitForTask()` observes
the terminal receipt. Aborting an already terminal task returns `terminal`; an
unknown ID rejects. Explicit task abort includes a background task. Cancelling a
task or idle wait does not abort work.

`signal(taskId, token, key, value)` delivers a value from outside to a live
task, kept until a sleep on that key wakes on it, and resolves with the
delivery's result once its commit is stored (section 5.7). It checks nothing
about the caller: authenticating the sender is the host's job. Like
`submit()`, it can make an idle Session active, so a host arms its recovery
wakeup first (section 5.6).

`inspect()` returns live work at one point on the Session line, for recovery
decisions after open, viewers, and diagnostics. It writes nothing, does not
enable scheduling, and runs no task code. Each live task carries its state
under the current registry: `running` with an active invocation; `completing`
for a held outcome; `waiting` with the live tasks it still waits for, the live
part of its `on`, or, when abort-marked, its live ordinary owned work (section
5.5); `sleeping`, with its `until` when set, while it cannot wake yet (section
5.6); `pending` when the next scheduling pass would reserve it, with `migrates`
when its definition is newer and has `migrate`; or `blocked` (section 5.4). A migration shows as failed only after the scheduler
tried it, or when the newer definition has no `migrate`; inspection never runs
one to find out. Blocked reasons are derived, never stored. Queued and placed
submissions complete the view. Finished
tasks, settled submissions, transcripts, and documents use their own APIs.

`Conversation.watch()` atomically captures the immutable revision of its
current structural mount and registers for later exact complete-commit frames.
Its `WatchHandle` uses the same serialized asynchronous, bounded-buffer contract
as `watchDoc()` in section 9.2. It carries no semantic events and owns no second
persistence authority.

`close()` seals mutation admission and task reservation, signals invocations,
and ends every watch at that seal (`ended`): a commit that settles during close
publishes nothing to them, and a watch keeps its last value. Outside the Session line it lets already-admitted storage commits settle,
joins task, tool, and hook invocations, including code that ignores its signal,
then closes Storage. Once `close()` resolves, no invocation code of this Harness
runs and no handler holds Storage, so a new Harness may open the same Storage.
Already-running watch callbacks remain caller-owned and may finish
independently. Close writes no task outcome; it writes the tasks it stopped
back as `pending`, so a reopen counts no restart for them (section 5.4).
Cancelling a `close()` call cancels
only that wait; shutdown continues, and every later `close()` awaits the same
shutdown.

Handles belong to that open Harness and must be reacquired after reopen. Once
close begins, every new Harness, conversation, and submission operation rejects,
and `resume()` throws. Of the operations already queued on the Session line at
the seal, commits settle (section 4) and reads complete. Waits, states, and
watches reject, except two that need no later commit: `Submission.wait()` of an
already settled submission resolves, and an acquisition of an absent document
resolves `undefined`. An `inspect()` among them reports `scheduling: "closing"`.

## 3. Documents

### 3.1 Definitions

Scope directly determines document ownership and lifetime. Only conversation
documents declare history and fork behavior.

```ts
type LatestConversationSemantics = {
  readonly scope: "conversation";
  readonly history: "latest";
  readonly fork: "current" | "initial";
};

type RewindableConversationSemantics = {
  readonly scope: "conversation";
  readonly history: "rewindable";
  readonly fork: "asOf" | "current" | "initial";
};

type DocumentSemantics =
  | { readonly scope: "session" }
  | LatestConversationSemantics
  | RewindableConversationSemantics
  | { readonly scope: "task" };

type CheckpointInfo = {
  /** Deltas already stored after the newest base, excluding this change. */
  readonly deltasSinceBase: number;
};

type CommonDocDefinition<T extends JsonObject> = {
  readonly kind: string;
  readonly version: number;
  initial(): T;
  migrate?(value: JsonObject, fromVersion: number): T;
  /** Required, no default: whether this change is stored as a complete base (section 3.5). */
  checkpointWhen(value: Readonly<T>, ops: readonly Op[], info: CheckpointInfo): boolean;
};

type DocDefinition<T extends JsonObject> =
  CommonDocDefinition<T> & DocumentSemantics;

type DocFamilyDefinition<T extends JsonObject, I extends JsonValue> =
  Omit<CommonDocDefinition<T>, "initial"> & DocumentSemantics & {
    readonly family: true;
    initial(seed: I): T;
  };

declare const docType: unique symbol;
interface DocToken<T extends JsonObject, D extends DocDefinition<T>> {
  readonly definition: D;
  readonly [docType]?: T;
}
interface DocFamilyToken<
  T extends JsonObject,
  I extends JsonValue,
  D extends DocFamilyDefinition<T, I>,
> {
  readonly definition: D;
  readonly [docType]?: T;
}

type SessionDocToken<T extends JsonObject> = DocToken<
  T,
  CommonDocDefinition<T> & { readonly scope: "session" }
>;
type ConversationDocToken<T extends JsonObject> = DocToken<
  T,
  CommonDocDefinition<T> & (LatestConversationSemantics | RewindableConversationSemantics)
>;
type RewindableConversationDocToken<T extends JsonObject> = DocToken<
  T,
  CommonDocDefinition<T> & RewindableConversationSemantics
>;
type TaskDocToken<T extends JsonObject> = DocToken<
  T,
  CommonDocDefinition<T> & { readonly scope: "task" }
>;

type SessionDocFamilyToken<T extends JsonObject, I extends JsonValue> = DocFamilyToken<
  T,
  I,
  DocFamilyDefinition<T, I> & { readonly scope: "session" }
>;
type ConversationDocFamilyToken<T extends JsonObject, I extends JsonValue> = DocFamilyToken<
  T,
  I,
  DocFamilyDefinition<T, I> & (LatestConversationSemantics | RewindableConversationSemantics)
>;
type RewindableConversationDocFamilyToken<T extends JsonObject, I extends JsonValue> = DocFamilyToken<
  T,
  I,
  DocFamilyDefinition<T, I> & RewindableConversationSemantics
>;
type TaskDocFamilyToken<T extends JsonObject, I extends JsonValue> = DocFamilyToken<
  T,
  I,
  DocFamilyDefinition<T, I> & { readonly scope: "task" }
>;

function defineDoc<T extends JsonObject>(
  definition: CommonDocDefinition<T> & { readonly scope: "session" },
): SessionDocToken<T>;
function defineDoc<T extends JsonObject>(
  definition: CommonDocDefinition<T> & LatestConversationSemantics,
): ConversationDocToken<T>;
function defineDoc<T extends JsonObject>(
  definition: CommonDocDefinition<T> & RewindableConversationSemantics,
): RewindableConversationDocToken<T>;
function defineDoc<T extends JsonObject>(
  definition: CommonDocDefinition<T> & { readonly scope: "task" },
): TaskDocToken<T>;

function defineDocFamily<T extends JsonObject, I extends JsonValue>(
  definition: Omit<CommonDocDefinition<T>, "initial"> & {
    readonly family: true;
    readonly scope: "session";
    initial(seed: I): T;
  },
): SessionDocFamilyToken<T, I>;
function defineDocFamily<T extends JsonObject, I extends JsonValue>(
  definition: Omit<CommonDocDefinition<T>, "initial"> & LatestConversationSemantics & {
    readonly family: true;
    initial(seed: I): T;
  },
): ConversationDocFamilyToken<T, I>;
function defineDocFamily<T extends JsonObject, I extends JsonValue>(
  definition: Omit<CommonDocDefinition<T>, "initial"> & RewindableConversationSemantics & {
    readonly family: true;
    initial(seed: I): T;
  },
): RewindableConversationDocFamilyToken<T, I>;
function defineDocFamily<T extends JsonObject, I extends JsonValue>(
  definition: Omit<CommonDocDefinition<T>, "initial"> & {
    readonly family: true;
    readonly scope: "task";
    initial(seed: I): T;
  },
): TaskDocFamilyToken<T, I>;
```

Validation rules:

- Versions are positive integers.
- Typed access rejects when the token's scope or conversation history/fork policy
  disagrees with the persisted incarnation. A migration cannot reinterpret those
  lifetime semantics.
- Session documents are current-only and belong to the Session. Closing and
  reopening the Session does not retire them.
- Conversation documents declare `history` and `fork`; `fork: "asOf"` requires
  `history: "rewindable"`.
- Task documents are current-only, are never copied by a conversation fork, and
  retire atomically when their task becomes terminal.
- `initial()` and `migrate()` return JSON objects.
- Every `defineDoc()` and `defineDocFamily()` definition supplies
  `checkpointWhen`; there is no default. A definition that wants only the
  required bases writes `checkpointWhen: () => false`.

`checkpointWhen()` only selects complete storage bases to bound replay. It does
not change scope, lifetime, history, or fork semantics.

Concrete built-in document grouping and semantics are declared when the built-in
definitions are implemented. The generic document mechanism does not special
case model, tool, inbox, or presentation state.

### 3.2 Records and lifetimes

A persisted document instance has one `DocumentRecord`:

```ts
type DocumentRecord = {
  readonly id: DocumentId;      // unique incarnation
  readonly kind: string;        // stable definition kind
  readonly key?: string;        // families only
  readonly createdAt: Seq;      // stamped by the committing storage
  readonly retiredAt?: Seq;
} & (
  | { readonly scope: { readonly kind: "session" } }
  | ({ readonly scope: { readonly kind: "conversation"; readonly conversationId: ConversationId } } & (
      | { readonly history: "latest"; readonly fork: "current" | "initial" }
      | {
          readonly history: "rewindable";
          readonly fork: "asOf" | "current" | "initial";
        }
    ))
  | { readonly scope: { readonly kind: "task"; readonly taskId: TaskId } }
);

type DocumentCreate = DocumentRecord extends infer Record
  ? Record extends DocumentRecord
    ? Omit<Record, "createdAt" | "retiredAt">
    : never
  : never;
```

`id` is never reused. Retiring and recreating the same logical kind, scope, and
family key creates a new incarnation. Membership is the half-open interval
`createdAt <= at < retiredAt`; an unretired incarnation has no upper bound. A
creation retired in the same commit has an empty lifetime.

A singleton is identified logically by kind and scope. A family is identified
logically by kind, scope, and `key`. The record preserves scope and conversation
history/fork semantics so unavailable extension code does not make existing data
disappear. Definition versions belong to stored bases and deltas because one
incarnation may contain records written by multiple definition versions.
`DocumentCreate` is not another persisted record; it is the same scoped union
without storage-assigned lifetime fields.

### 3.3 Access and creation

There is no mutable `session.document()` API.

```ts
type SessionEnd = { readonly kind: "closed" } | { readonly kind: "failed"; readonly error: unknown };

type CommitPersistence =
  | { readonly kind: "immediate" }
  | { readonly kind: "deferred"; readonly withinMs?: number };
type CommitOptions = { readonly persistence?: CommitPersistence };

/** One stored commit as `observeCommits()` publishes it (section 4.1); change order is unspecified. */
type CommitPublication = { readonly seq: Seq; readonly changes: readonly CommitChange[] };
type CommitChange =
  | Extract<StorageWrite, { readonly type: "conversation" | "entry" | "task" | "submission" }>
  | DocumentCommitChange;
/** A creation or update (`kind: "change"`), a retirement (`kind: "retire"`), or a definition-free copy. */
type DocumentCommitChange =
  | {
      readonly type: "document";
      readonly kind: "change";
      readonly record: DocumentRecord;
      readonly conversationId: ConversationId | undefined;
      readonly version: number;
      readonly value: JsonObject;
      /** Empty for a creation. */
      readonly ops: readonly Op[];
    }
  | {
      readonly type: "document";
      readonly kind: "retire";
      readonly record: DocumentRecord;
      readonly conversationId: ConversationId | undefined;
    }
  | {
      readonly type: "document.copy";
      readonly record: DocumentRecord;
      readonly conversationId: ConversationId;
      readonly source: { readonly id: DocumentId; readonly at: DocumentPoint };
    };
type CommitObserver = {
  advance(publication: CommitPublication, context: Context): void;
  end(end: WatchEnd): void;
};
type CommitObservation = { detach(): void };

interface Session extends DocumentObserver {
  /** `options.persistence` may defer storing the commit (section 4.1). */
  commit<T>(change: (tx: Tx) => T | Promise<T>, context: Context, options?: CommitOptions): Promise<T>;
  close(context: Context): Promise<void>;
  /** Settles once closed, Storage included: `{ kind: "closed" }`, or `{ kind: "failed", error }` (section 10.1). */
  readonly closed: Promise<SessionEnd>;
  observeCommits(observer: CommitObserver): CommitObservation;
  subscribeClose(listener: () => void): () => void;

  snapshot<T extends JsonObject>(token: SessionDocToken<T>, context: Context): Promise<Readonly<T> | undefined>;
  snapshot<T extends JsonObject>(token: ConversationDocToken<T>, conversationId: ConversationId, context: Context): Promise<Readonly<T> | undefined>;
  snapshot<T extends JsonObject>(token: TaskDocToken<T>, taskId: TaskId, context: Context): Promise<Readonly<T> | undefined>;
  snapshot<T extends JsonObject, I extends JsonValue>(token: SessionDocFamilyToken<T, I>, key: string, context: Context): Promise<Readonly<T> | undefined>;
  snapshot<T extends JsonObject, I extends JsonValue>(token: ConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string, context: Context): Promise<Readonly<T> | undefined>;
  snapshot<T extends JsonObject, I extends JsonValue>(token: TaskDocFamilyToken<T, I>, taskId: TaskId, key: string, context: Context): Promise<Readonly<T> | undefined>;

  snapshotAsOf<T extends JsonObject>(token: RewindableConversationDocToken<T>, conversationId: ConversationId, at: EntryId, context: Context): Promise<Readonly<T> | undefined>;
  snapshotAsOf<T extends JsonObject, I extends JsonValue>(token: RewindableConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string, at: EntryId, context: Context): Promise<Readonly<T> | undefined>;

  /** A synchronous observer of one document address, for adapters (section 9.1); the scope arguments as for `snapshot()`. */
  observeDoc<T extends JsonObject>(token: SessionDocToken<T>, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  observeDoc<T extends JsonObject>(token: ConversationDocToken<T>, conversationId: ConversationId, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  observeDoc<T extends JsonObject>(token: TaskDocToken<T>, taskId: TaskId, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  observeDoc<T extends JsonObject, I extends JsonValue>(token: SessionDocFamilyToken<T, I>, key: string, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  observeDoc<T extends JsonObject, I extends JsonValue>(token: ConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  observeDoc<T extends JsonObject, I extends JsonValue>(token: TaskDocFamilyToken<T, I>, taskId: TaskId, key: string, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
}

interface Tx {
  conversation(id: ConversationId): Promise<ConversationRecord | undefined>;
  entry(id: EntryId): Promise<EntryRecord | undefined>;
  /** Undefined when the entry is absent or has another kind. */
  entry<D extends JsonValue>(token: Entry<D>, id: EntryId): Promise<TypedEntry<D> | undefined>;
  task(id: TaskId): Promise<TaskRecord<JsonValue, JsonValue, JsonValue> | undefined>;
  scanConversations(query: ConversationQuery, limit: number, cursor?: Cursor): Promise<Page<ConversationRecord, Cursor>>;
  scanEntries(query: EntryQuery, limit: number, cursor?: Cursor): Promise<Page<EntryRecord, Cursor>>;
  scanTasks(query: TaskQuery, limit: number, cursor?: Cursor): Promise<Page<TaskRecord<JsonValue, JsonValue, JsonValue>, Cursor>>;
  submission(id: SubmissionId): Promise<SubmissionRecord | undefined>;
  submissionByRequest(conversationId: ConversationId, requestId: string): Promise<SubmissionRecord | undefined>;

  createConversation(options: { readonly ownership: ConversationOwnership }): Promise<ConversationRecord>;
  forkConversation(
    parentConversationId: ConversationId,
    at: EntryId,
    options: { readonly ownership: ConversationOwnership },
  ): Promise<ConversationRecord>;
  appendEntry(conversationId: ConversationId, value: EntryDraft): Promise<EntryRecord>;
  /** The token supplies `kind` and types `data`. */
  appendEntry<D extends JsonValue>(
    token: Entry<D>, conversationId: ConversationId, value: TypedEntryDraft<D>,
  ): Promise<TypedEntry<D>>;
  createTask<I, S extends { phase: string }, R, H extends object>(
    task: Task<I, S, R, H>, input: I, options: TaskOptions,
  ): Promise<TaskId<R>>;
  /** Raw submission record; no admission rules (busy check, inbox, placement). Hosts use `Conversation.submit()`. */
  createSubmission(create: SubmissionCreate): Promise<SubmissionRecord>;
  /** Settle a queued or placed submission; only a placed input or continue can be answered. A settled one stays unchanged. */
  settleSubmission(id: SubmissionId, settlement: SubmissionSettlement): void;
  /** Newest visible entry of the conversation that carries a `head`. */
  latestHeadMarker(conversationId: ConversationId): Promise<(EntryRecord & { readonly head: EntryId }) | undefined>;
  /** Record a queued submission's placement at `entry`: an input becomes `placed`, a write `done` (section 6). The caller appends the entry and edits `pi.inbox` and `pi.live`. */
  placeSubmission(id: SubmissionId, entry: EntryId): void;
  /** Deliver a signal to a task (section 5.7); reads the task, so it comes before the commit's first table write. */
  signal<T>(taskId: TaskId, token: SignalToken<T>, key: string, value: T): Promise<SignalResult>;

  doc<T extends JsonObject>(token: SessionDocToken<T>): Promise<Draft<T>>;
  doc<T extends JsonObject>(token: ConversationDocToken<T>, conversationId: ConversationId): Promise<Draft<T>>;
  doc<T extends JsonObject>(token: TaskDocToken<T>, taskId: TaskId): Promise<Draft<T>>;
  doc<T extends JsonObject, I extends JsonValue>(token: SessionDocFamilyToken<T, I>, key: string, seed: I): Promise<Draft<T>>;
  doc<T extends JsonObject, I extends JsonValue>(token: ConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string, seed: I): Promise<Draft<T>>;
  doc<T extends JsonObject, I extends JsonValue>(token: TaskDocFamilyToken<T, I>, taskId: TaskId, key: string, seed: I): Promise<Draft<T>>;

  retireDoc<T extends JsonObject>(token: SessionDocToken<T>): Promise<void>;
  retireDoc<T extends JsonObject>(token: ConversationDocToken<T>, conversationId: ConversationId): Promise<void>;
  retireDoc<T extends JsonObject>(token: TaskDocToken<T>, taskId: TaskId): Promise<void>;
  retireDoc<T extends JsonObject, I extends JsonValue>(token: SessionDocFamilyToken<T, I>, key: string): Promise<void>;
  retireDoc<T extends JsonObject, I extends JsonValue>(token: ConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string): Promise<void>;
  retireDoc<T extends JsonObject, I extends JsonValue>(token: TaskDocFamilyToken<T, I>, taskId: TaskId, key: string): Promise<void>;
}
```

ID-creating transaction methods are asynchronous because remote storage may
allocate globally unique numeric IDs durably. Conversation creation always
requires explicit ownership; no transaction wrapper injects the executing task.
For task ownership, the caller supplies only a typed task ID. The Session derives
the persisted owner conversation from the task's final candidate record.

An owner task may be committed or staged earlier in the same transaction. Before
Storage admission, the Session rejects a missing, `completing`, terminal, or
abort-marked owner of a new task or conversation, judged on the owner's final
candidate record in that transaction. A task therefore cannot create owned work
in the commit that finishes it. A child task whose explicit `conversationId`
differs from its owner's conversation, and a child task with `background: true`,
reject the same way. Existing owner edges remain valid when their owners finish
afterward. Conversation
creation returns an inert record, never an operational handle.
`forkConversation()` additionally validates one visible entry and applies section
3.7. Only public typed `tx.doc()` is get-or-create. Internal fork copying may create
new incarnations directly from stored values without a definition. `tx.doc()`
receives the definition token that supplies
its static type, initializer, migration, and checkpoint policy. Scope-preserving
token overloads require callers to supply only the concrete conversation/task ID
and, for a family, its key and creation seed. Ordinary definitions are not
registered and ordinary documents are not scanned at open.

- Existing instances are reconstructed and migrated lazily according to section
  3.6. A migration reached through `tx.doc()` is staged in its enclosing
  transaction.
- A missing singleton calls the token's `initial()`. A missing family member calls
  `initial(seed)`. Creation stores an initial base.
- The first acquisition of one logical address is memoized before awaiting. Later
  acquisitions in that transaction return the same draft; for a missing family,
  the first call's detached seed wins and later seeds are ignored.
- `snapshot()`, `snapshotAsOf()`, and `watchDoc()` never create
  or persist migration. They return `undefined` when the requested incarnation is
  absent and migrate a reconstructed value only in memory.
- Task-scoped `tx.doc()` validates against the transaction's latest candidate task
  record, falling back to committed state. This internal validation is not a
  caller table read and does not trigger `ReadAfterWrite`. Its conversation is
  derived from the task record.
- `retireDoc()` resolves the logical address without creating it. Retirement of
  an acquired draft persists its final content before retirement. A later
  `tx.doc()` at that address in the same transaction creates a new incarnation
  with a new draft and ID.
- A terminal candidate rejects later task-document access. Terminal settlement
  retires both existing task documents and task documents created earlier in the
  same transaction.
- `snapshot()` returns the current shareable immutable revision. Mutation of it
  or any retained descendant is unsupported; callers that need mutable ownership
  must copy it first.
- `watchDoc()` returns a watch bound to one committed incarnation (section 9.2).
- `tx.doc()` returns one revocable Astra overlay `Draft<T>` for the transaction.
- Historical reads never create documents in the past.

`snapshotAsOf()` is available only for rewindable conversation documents. It
validates that `at` is visible through the requested conversation's ancestry,
selects the ancestor conversation that owns that entry, then finds the logical
singleton/family incarnation whose creation/retirement interval contains the
entry's commit. It never starts from today's incarnation and never creates an
instance. It returns `undefined` when no such instance existed.

After `B` forks `A` at entry `E`, asking for `B`'s state at inherited `E` reads
`A`'s historical instance; `B`'s copied incarnation was created later. If an
instance was retired and recreated, historical lookup selects the incarnation
alive at the target commit.

### 3.4 Mutation ownership

Durable uses Chord Delta's immutable transaction shape directly:

```ts
interface Prepared<T extends object> {
  readonly base: T;
  readonly value: T;
  readonly ops: readonly Op[];
  readonly baseRevision: number;
  abort(): void;
}
interface Change<T extends object> {
  readonly state: Draft<T>;
  prepare(): Prepared<T>;
  abort(): void;
}
interface Tracker<T extends object> {
  readonly value: T;
  readonly revision: number;
  beginChange(): Change<T>;
  prepareReplace(value: T): Prepared<T>;
  adopt(prepared: Prepared<T>): void;
}
```

Each loaded document owns one tracker whose `value` is its current immutable
revision. Immutability is a trusted ownership contract, not runtime freezing:
a revision and its descendants must never be mutated after transfer to the
tracker. `prepare()` revokes the draft, emits detached self-contained
operations, and computes `value` with the optimized immutable applier before
Storage admission. Unchanged subtrees are structurally shared with `base`.
Operation placement payloads may also be shared with `value`; mutating either a
prepared operation or an immutable revision is unsupported. Astra preserves an
empty operation batch for changes it proves are no-ops, but Durable performs no
additional whole-value equality pass for nonempty structural batches.

`abort()` is idempotent. `adopt()` accepts only a prepared result from that
tracker at its current revision, then performs only a synchronous pointer swap
to the already-computed immutable `value`. It performs no diffing, application,
allocation, or callback. The Session line permits at most one open change per
tracker and ensures no result becomes stale between preparation, Storage
settlement, and adoption.

The first `tx.doc()` acquisition calls `tracker.beginChange()` and memoizes that
change's draft for the rest of the possibly async Session callback.

Transaction behavior:

```text
begin transaction
  acquire and memoize document changes by logical address
  mutate revocable Astra overlay drafts
callback settles
  seal Tx; synchronously prepare or abort every open change, revoking every draft
  if any acquisition is pending: abort open changes, reject, then drain and abort it
callback fails with no pending acquisition
  abort every open change; persist and publish nothing
callback succeeds with no pending acquisition
  prepare every open change -> immutable next revision + self-contained Chord Op[]
  Session evaluates each required/ordinary document write exactly once
commit deferred and holdable (section 4.1)
  join the writer's queue unstored; release the line
  once the commits before it are published: adopt every prepared change by pointer swap;
    queue its ops per document; watches and view mounts capture it synchronously;
    observeCommits() does not; invoke listeners later
otherwise, at logical admission (section 4)
  take the held ops of every document the commit acquired and put them in front of its own
  join the writer's pending batch; release the line
the writer's storage call makes it durable (a receipt) and settles
  after the commits before it: apply it to the read caches, adopt every prepared change by
    pointer swap; record its telemetry events
  queue one microtask that calls observeCommits() observers with what was stored
  the Session's own observers, including watches and view mounts (section 9.3), capture it
    synchronously; the waits they resolve and the aborts they queue run after that microtask
  fail the Session if an own observer threw (the commit stands, the rest of the call is not published)
the call rejects after it stored the commit
  the commit is published; the storage error rejects it and fails the Session (section 10.1),
    and an own observer's throw is reported
the commit is not stored (refused, rejected, or after a failure)
  abort every prepared change, fail the Session (section 10.1), and publish nothing
```

A pending acquisition that resolves after sealing never exposes a draft; its
change is aborted and its promise rejects. The Session observes every such
settlement before releasing the line. Initializer, migration, and replacement
roots come from caller code: the Session copies each one into exclusive kernel
ownership, rejecting any value that is not strict JSON, before it becomes an
immutable tracker revision. Loaded and fork-copy roots are already detached
strict JSON from Storage and enter the tracker without another copy. Chord's
`track()` and `prepareReplace()` take ownership in O(1) without traversal, so
every root they receive must come from one of these sources. Migration callbacks
never receive a live tracker revision.

Preparation, validation, or checkpoint failure occurs before Storage admission
and rolls back normally. The Session performs no
strict-JSON walk of prepared operations or selected bases: roots are checked on
entry and Chord checks every draft placement, so every revision, operation
payload, and base is strict JSON by construction. Tracker branding and `baseRevision` enforce ownership and staleness; the
Session never substitutes caller-created prepared values. The prepared immutable
candidate itself becomes the adopted and published value. Storage receives that complete value only when the
Session selects a base; otherwise it receives only the prepared operation batch.
An existing current-version document with an empty batch writes and publishes
nothing. A nonempty structural batch whose final value is deeply equal to its
base remains a valid durable change and publication. Creation and required
version transitions still write a base when their prepared batch is empty; an
equal-value version base does not emit a watch update.

Values assigned into a draft are copied immediately by value. Repeated
placements are independent. Chord checks each placement while copying it and
throws at the offending assignment, before the draft changes, when the value is
not strict JSON: `undefined` array elements or nested object values, non-finite
numbers, functions, symbols, bigints, accessors, symbol keys, sparse arrays, or
objects whose prototype is neither `Object.prototype` nor `null`. Assigning
`undefined` directly to an object property deletes that property. Draft reads, draft writes, and all `Tx` operations
reject after the callback settles. The prepared immutable value remains readable
by Session-owned checkpoint and Storage preparation.

```ts
let escaped: Draft<LiveState> | undefined;
await session.commit(async tx => {
  escaped = await tx.doc(LiveDoc, conversationId);
}, context);
escaped!.generation = undefined; // throws: the draft was revoked
```

Fire-and-forget work that mutates a draft before the owner callback settles may
silently enter that transaction and is unsupported.

### 3.5 Bases and checkpoints

Creation always stores a complete base.

For an ordinary later mutation, the definition alone decides whether the
storage record is a base:

```ts
const useBase = definition.checkpointWhen(candidateValue, ops, { deltasSinceBase });
```

The Session evaluates this predicate exactly once after tracker preparation.
`deltasSinceBase` counts the deltas already stored after the incarnation's newest
base, excluding the change being evaluated. Storage reports it when it
materializes the current value; the Session advances it after each adopted write
and resets it after every base, so evaluation performs no Storage read.
Creation and version transitions require bases and do not call it. A deferred
commit's predicate also runs once, when it is held, against the stored count; a
base it selects is stored with the held changes, as a store whose held
operations overflowed is (section 4.1). The Session then gives Storage only the
selected representation:

```text
required or predicate true -> base with complete value
otherwise                  -> delta with the prepared Chord operation batch
```

A Chord root-replacement operation remains a delta unless the definition selected
a checkpoint; it does not authorize reclamation. Predicate failure aborts the
prepared transaction before Storage admission. Storage executes no definition
code and never receives an unused complete candidate with a selected delta.

- For Session, task, and latest conversation documents, a committed base permits
  physical reclamation of older records.
- For rewindable conversation documents, bases bound replay but never permit
  removal of addressable history.
- A definition that never checkpoints may create an unbounded replay tail. That
  is a definition bug, not a backend heuristic.
- Storage does not count encoded bytes, compare against `initial()`, or invent
  checkpoints.

A definition can bound replay directly:

```ts
checkpointWhen: (_value, _ops, info) => info.deltasSinceBase >= 31
```

A high-churn live document can checkpoint when it becomes empty:

```ts
checkpointWhen: (value, _ops) =>
  value.generation === undefined &&
  value.tools === undefined
```

### 3.6 Versions and migrations

One migration callback handles every supported older version.

```text
stored == token -> use value
stored < token  -> call migrate(value, storedVersion)
stored > token  -> reject typed access
no migrate      -> reject older stored version
```

`migrate()` is pure and returns a complete current-version value. Migration is
access-driven: `tx.doc()`, `snapshot()`, `snapshotAsOf()`, and `watchDoc()`
reconstruct and migrate through the token supplied to that call.
Harness open does not sweep ordinary documents.

- Read-only access migrates only in memory and never writes. It may cache a
  tracker over that migrated immutable revision together with the older stored
  version marker; the next successful `tx.doc()` access still writes the required
  current-version base. A cached tracker serves only tokens of the version its value was
  materialized for. Access with any other version, such as a token from reloaded
  extension code, drops it and reloads the stored value, so each token migrates
  from the stored version or rejects a newer one. Migration always starts from a detached stored value.
  `tx.doc()` stages migration in its enclosing transaction; callback failure
  persists nothing, and later draft edits coalesce into one final required base.
- Rewindable history is not rewritten. Current and historical reconstructed
  values are migrated after replay.
- The first `tx.doc()` transaction after any stored-version migration writes a
  required current-version base, even when the migrated JSON is deeply equal.
- A fork obtains the selected stored value/version from Storage rather than a
  typed migrated tracker cache. The child copies that stored pair and migrates on
  later typed access.
- Unaccessed documents and documents with unavailable definitions preserve their stored instances,
  versions, and bytes.

### 3.7 Forks

A conversation fork points to one concrete visible entry `E`.

The child transcript includes entries through `E`, even if the same commit also
appended later entries. Document state at `E` is the final state of the commit
containing `E`. Different document states require separate commits.

Each conversation document follows the history/fork policy persisted in its
`DocumentRecord`:

| conversation setting | child value |
|---|---|
| `fork: "asOf"` | parent value at `E`'s commit |
| `fork: "current"` | committed parent value selected when the fork commit runs |
| `fork: "initial"` | no copied instance; initializer on first child access |

`current` and `asOf` copy logically present conversation singleton and family
instances, preserving unknown definitions and their stored versions. Copied
values become independent child instances with new IDs and initial bases.
`initial` copies no instance; first access in the child creates it from the
supplied definition. Task documents and tasks are never copied. Session documents
remain shared and are not rewindable.

Fork copying reads committed stored values rather than typed tracker caches. A
transaction that creates a fork therefore rejects if it also writes one of the
parent's `fork: "current"` documents; commit the parent change first so the fork
has one unambiguous stored source revision.

Forks stage backend-side `document.copy` commands carrying the child create
record and an exact source incarnation/point. Storage materializes each source
and persists its stored value/version as the child's independent initial base;
remote Storage performs this server-side. Every copy reads committed pre-batch
source state independent of write-array order. A selected source may not be
created, changed, or retired in the same batch. Copying remains atomic with the
conversation, overrides, registry writes, and other mutations.

An unaccessed copy retains only its descriptor in Session memory. Typed access
inside the creating transaction lazily reads the detached source, migrates when
required, and replaces the copy with one ordinary child create containing the
final prepared value. Definition-free copies publish explicit `document.copy`
metadata rather than a value. That metadata announces Storage-backed initial
state and is never interpreted as a document value. Watches and mounted views
hydrate by capturing their baseline and subscription
atomically on the Session line: a later commit already present becomes the
baseline, while one committed after registration is delivered. Publications
and watches are convergence mechanisms, not audit streams. A mounted aggregate
must acquire all of its document baselines and commit subscription in one
Session-line operation so it never exposes a mixture from one commit.

## 4. Transactions and storage ownership

The Session keeps the documents it loads or creates in memory, as Chord
trackers, so reads and changes need no Storage access. The cache is bounded by
use, not by history: a document no watch observes leaves it
once it was not read or written for `documentRetentionMs` (default ten
minutes; `0` drops it right after use), and the next access loads it from
Storage. An observed document never leaves. Eviction runs on the mutation line,
after each commit and when a background timer (section 5.6) for the next expiry
fires (the oldest idle document's, or sooner once the retention is shortened), so a
transaction never loses a tracker it holds. A retention that is not a number of
milliseconds, `0` or more, means the default; `Infinity` keeps documents. An
observer pins the incarnation it observes, and releases it when that
incarnation retires. Where the host declines background timers, as the default
does in Cloudflare Workers, only commits evict. A document that is
used again and again moves to the back of the eviction order at most once per
granule, a tenth of the retention up to one second. Task documents also retire
with their task (section 5.5). `createSession(storage, { documentRetentionMs, setTimer })`
sets them for a plain Session; the Harness reads its settings at each use.

A Session commit callback may be asynchronous. The Session mutation line runs
one job at a time: a commit's callback and its settlement, or a read on the
line. A commit with writes then joins the pending batch (logical admission),
and the line goes on with the next job. Storage overlaps the line (group
commit): a writer off the line sends every commit admitted while no storage
call is in flight as one `Storage.commit()` call (section 10), each with
its own `seq`, and publishes them one by one, in line order. Memory
always shows a complete prefix of the log, plus what deferred commits hold
(section 4.1). External model, process, tool, network, and human effects run
outside the line.

No job observes what an unpublished commit wrote. Every read or write of a job
touches a key: a record (task, conversation, entry, submission, a
conversation-scoped request ID), a document address or incarnation, a scope's
documents, a conversation's newest entries, or, in the scheduler, the live work
below an ownership node, the ownerless roots, and the cancellation intent set;
a scan that cannot be keyed touches every key. While an admitted commit that
writes the key is unpublished, the job waits until it is stored and published,
then goes on; a job waiting holds the line, so the unpublished writes only
shrink. Code before a job's first such touch runs early: a callback can run
while an earlier commit is being stored, and cancellation is checked when the
job starts. The scheduler decides in regions that record the keys they read and
run again after such a wait (section 5.4). A commit's outcome is delivered once
it is published, and every job's outcome (commits with and without writes,
reads, deferred commits, callback errors) in line order; a scheduler commit
that writes nothing and waited at no gate delivers to the scheduler at once. A failure that fails
the Session makes every later outcome `SessionFailed`; a callback's own error,
a cancellation, or a refused read-only commit affects only its job. At most 256
admitted jobs wait for their outcome; beyond that the line waits. The bound is a
count, not bytes: what waits is bounded by what one commit can hold (tool output
by its output limits), times the count.

A commit is published after the storage call that stored it settled, so every
view changes in the same step as memory. A Storage with `publishing()` runs each
commit's publication inside a scope of its own: the store backend runs it in its
attached host's batch, so Chord sources over Durable's views are marked in one
batch per commit. Its publication applies it to the Session's read caches and
adopts it in memory; then come the commit's telemetry
events (`pi.durable.entry`, `pi.durable.submission`), then the Session's own
observers, synchronously: document watches, conversation view mounts, the task
graph, the scheduler, and submission waits, with the observers adapters attach
(`observeDoc()`, `observeConversation()`, `observeTaskGraph()`, section 9.1). They
advance watches and resolve waits, but run no task code: the abort signal of a task the commit newly marks
follows in a microtask. Host `observeCommits()` observers run one microtask
after the publication, after the `onRunEnd` hooks of the run ends the commit
noted (section 8.8), before every wait the commit resolves and every abort it
queues: those continuations are queued by the own observers, after the
dispatch. There is no order between host listeners and watch listeners, nor
`onWake`: they are independent observers of the commit, and a watch delivery
already queued for an earlier frame may deliver this commit first. Two commits
of one storage call are published a macrotask apart, so the host listeners of
the first, and the continuations of the waits it resolves (`commit()`,
`Submission.wait()`, `waitForTask()`), run before the second is published.

```text
commit([.., 41, 42]) settles
publish 41: caches, trackers, run ends noted (section 8.8), telemetry events, own observers (views advance, waits resolve)
microtask: onRunEnd hooks of 41's run ends
microtask: observeCommits() observers
microtasks after it: wait continuations, session.commit() resolves, abort listeners
microtasks, in no order relative to the above: watch listeners, onWake
macrotask: publish 42
```

Publication never throws. A throwing telemetry adapter is reported (`host_error`,
callback `telemetry`; a plain Session drops it, as it drops every report) and
the commit resolves; a host listener's throw is reported (section 10.1), and an
adapter's observer that throws is also detached and ended (section 9.1). The
first throw of an own observer is kept, the other observers and the host
listeners still get the commit, and it fails the Session after the host
listeners got it; the commit stands and resolves, and the commits after it in
the same call are not published (section 10.1). A throw while memory adopts
the commit is different: nothing more of it is published, the Session fails,
and the commit rejects with that error. A commit Storage stored whose call then
rejects is durable: it is published, waits it resolved stay resolved, the
commit rejects with the storage error, and the Session fails with it; an own
observer's throw in that commit is then reported as a `listener_error`.

`observeCommits(observer)` observes stored commits in one synchronous
`observer.advance(publication, context)` call per observer, on the line, each with exactly what that storage
transaction stored (section 4.1). It attaches synchronously and returns a `CommitObservation` with an idempotent
`detach()`; unlike the other `observeXXX()` it has no `value`: commits are events, not a state, and the Session does
not know Storage's newest `seq` before its own first commit. A publication
queues the one dispatch of a commit only when an observer is attached; the
dispatch calls the observers attached when it runs. So an observer attached
between the publication and the dispatch gets the commit only when some
observer was attached at the publication; one detached in between does not get
it; one attached after the dispatch ran misses it. `observer.end(end)` comes once with a `WatchEnd`: `ended` when the Session has closed,
after its last publication, or `failed` with the error that failed it; never after `detach()`. An observer whose
`advance` throws, or returns a promise that rejects, is reported (section 10.1), detached, and ended
`listener_error`; the others still get the commit. `subscribeClose()` observes close synchronously when it
begins, after admission is sealed, also when a failure closes the Session; the
Harness ends waits, watches, and streams there, and signals task invocations
after every close listener has run, so what a task holds ends with the Session's
reason rather than as aborted. It returns an idempotent
disposer; its listeners must not block or call Session APIs, and one that
throws is reported without affecting the others (section 10.1). Watch listeners
still run later, as microtasks the line never waits for (invariant 7).

```ts
await session.commit(async tx => {
  const conversation = await tx.conversation(conversationId); // table read
  const live = await tx.doc(LiveDoc, conversationId);

  await tx.appendEntry(conversationId, message);     // first table write
  delete live.generation;                            // document mutation remains valid
  await tx.createTask(Follow, {}, { ownership: { kind: "conversation" }, conversationId }); // further table writes are fine
}, context);
```

Mutation admission occurs on the Session line before a commit callback starts. Closing seals mutation admission and task
reservation, runs the close listeners, and signals every task invocation; the
callbacks already admitted finish, waits at their touches included, every
pending and in-flight storage call settles and is published, the writes at
close and the held changes go through the same writer, and then storage closes.
Once a commit is admitted, caller cancellation does not interrupt storage
settlement or undo the commit. Cancelling a close wait does not reopen admission.
`unloadDocuments()`, a reload for another definition version, and the store at a
held document's deadline wait until every admitted commit is published, then
store what is held at that point through the writer.

Table rules:

- Tables are conversations, entries, tasks, and submissions.
- Table reads are allowed before the first table write.
- Any table read after the first table write throws `ReadAfterWrite`.
- Document access and read-your-writes remain available after table writes.
- Creation methods return their created ID/record; callers do not read it back.
- `Conversation.admit(tx, draft)` and `ConversationHandle.admit(tx, draft)`
  come before the commit's first table write, another admission's included;
  otherwise they throw `ReadAfterWrite`, whether or not the admission would read
  a table (section 6). `tx.signal()` reads the task record and follows the same
  rule (section 5.7).

Storage ownership:

- Commit arguments are borrowed until `Storage.commit()` settles.
- Anything retained after settlement is detached first.
- Memory storage recursively copies retained JSON containers.
- JSONL and SQLite detach through serialization and decoded indexes.
- Every storage read returns a detached JSON value.
- Immutable strings may be shared; mutable arrays and objects may not.

### 4.1 Deferred commits

A commit whose writes are only cheap to lose, such as a streamed answer or
running tool output, may be stored later than it is shown:

```ts
await runtime.commit(
  async (tx) => { (await tx.doc(LiveDoc, conversationId)).generation!.message = partial; },
  context,
  { persistence: { kind: "deferred", withinMs: 1_000 } },
);
```

`Session.commit()`, `Conversation.commit()`, `TaskRuntime.commit()`, and a
tool's `api.commit()` take the option; without it, or
with `{ kind: "immediate" }`, a commit is stored before it resolves. `withinMs`
is a number of milliseconds, `0` or more (`Infinity` waits for one of the other
triggers below); anything else rejects with a `TypeError`. Without it, a
Harness uses `settings.progress.persistWithinMs` (default 1,000) and a plain
Session its `persistWithinMs` option (default 1,000).

The mark is a permission. A deferred commit is **held** only when, after its
callback, settlement, and the read-only check, every write it makes changes an
existing conversation document with `history: "latest"` and `fork: "initial"`
at its stored version. Anything else, such as an entry, a task state, a
submission, another document, a document's creation, migration, or retirement,
makes it immediate, a normal commit. A held commit is adopted in memory by
pointer swap, resolves, and is published to the Session's own observers: document
watches and the conversation view (section 9). Its stored
version and delta count stay; its operations wait, folded per incarnation
(Chord's `PendingOps`), and the incarnation is pinned in the cache, so idle
eviction skips it at any retention.

What is held is stored by the first of:

1. a normal commit that acquires the document (`tx.doc()`), whether it changes
   it or only reads it, and stores anything: the held operations go in front of
   its own in the one content write of that incarnation, in its storage
   transaction. A stored delta of a held document therefore always begins with
   its held operations; a base the commit writes covers them;
2. the document's deadline, the earliest `withinMs` deadline of its held
   commits on the Session clock, kept by one foreground timer (section 5.6);
   when it fires, every held document is stored in one storage transaction:
   a deadline is the latest time, and the others cost little more there;
3. `close()`, after the writes at close and before the trackers are dropped;
   a failure of that store fails the Session, and the backend still closes;
4. any drop of a tracker that holds them: `unloadDocuments()`, and a token of
   another definition version, which reloads the document from Storage;
   retirement is case 1.

Held operations leave their queue only at the commit's logical admission
(section 4), after every fallible step: a callback, settlement, or checkpoint
failure of a normal commit keeps them, and a commit never stores a hold adopted
after it in line order. A held commit is adopted in memory and published when
the commits before it are published, and what it writes stays unpublished until
then: a commit that reads the document waits for it. A store fails like any
storage write: it fails the Session (section 10.1). Past Chord's
`MAX_PENDING_OPS` (10,000) held operations, or when a held commit's
`checkpointWhen` selected a base, the store writes a base of the current value.
A failed Session stores nothing; after a reopen nothing is held.

Publication: the Session's own observers see each held commit once, when memory
adopts it, and of a normal commit that stores held changes only its own
operations. `observeCommits()` sees every storage transaction with exactly
what it stored, published once stored (section 4): nothing for a
held commit, and the stored operations, held first, for a commit or a deadline
that stores them. A document the commit retires is published as its retirement
only: the held operations and the commit's own change stored before the
retirement are not. A consumer that applies
`observeCommits()` publications to stored state, such as a replica, stays
equal to Storage in every live document. Its `seq` values have gaps where nothing was published.

Consistency: every stored document is a state it had in memory, and a normal
commit that reads a held document through `tx` stores it with whatever it
derives. What a crash loses is a held commit's changes: up to `withinMs` plus the
line and I/O delay. A value read outside a commit (`snapshot()`, a watch) may be
ahead of Storage; nothing durable may be derived from it without reading it in
a commit. Other readers of Storage, such as another process, a replica, or an
export, see held changes once they are stored.

The Harness defers exactly two kinds of commits: generation partials (section
8.3) and running tool progress (section 7.3). Every commit that consumes or
clears them reads `pi.live` and so stores them first (section 8.2).

## 5. Tasks

### 5.1 Definition

```ts
type TaskOutcome<R> =
  | { readonly status: "completed"; readonly result: R }
  | { readonly status: "failed"; readonly error: TaskOutcomeError; readonly result?: R }
  | { readonly status: "aborted"; readonly reason?: string; readonly result?: R }
  | { readonly status: "orphaned"; readonly reason: string }
  | { readonly status: "faulted"; readonly error: TaskOutcomeError };

/** `allSettled` and `failFast` resume once every task in `on` is terminal, `any` once one is (section 5.5). */
type JoinPolicy = "failFast" | "allSettled" | "any";

/** Why parked work runs again, written by the reservation that ends its wait or sleep (section 5.6). */
type WakeReason =
  | { readonly reason: "time" } // `until` reached, no signals listed
  | { readonly reason: "expired" } // `until` reached before any listed signal
  | { readonly reason: "signal"; readonly signal: string; readonly key: string } // the key whose value woke it
  | { readonly reason: "tasks"; readonly ended: readonly TaskId[] }; // terminal tasks of `on` at the reservation

type TaskState<S, R> =
  /** `wake`: why it woke from its last wait or sleep, kept while it runs at the checkpoint it woke at. */
  | { readonly status: "pending"; readonly checkpoint: S; readonly wake?: WakeReason }
  | { readonly status: "running"; readonly checkpoint: S; readonly wake?: WakeReason }
  /** Parked without an invocation until the tasks in `on` are terminal, as `policy` says; then resumes at `checkpoint` (section 5.5). */
  | {
      readonly status: "waiting";
      readonly checkpoint: S;
      readonly on: readonly TaskId[];
      readonly policy: JoinPolicy;
    }
  /**
   * Parked without an invocation until the Harness clock reaches `until` or one of `signals` holds a value no wake
   * used, whichever comes first; needs `until` or a non-empty `signals` (sections 5.6, 5.7).
   */
  | {
      readonly status: "sleeping";
      readonly checkpoint: S;
      readonly until?: number;
      readonly signals?: readonly SignalKey<unknown>[];
    }
  /** Outcome decided; terminal once no ordinary owned work below is live (section 5.5). Runs no more code. */
  | { readonly status: "completing"; readonly outcome: TaskOutcome<R> }
  | { readonly status: "terminal"; readonly outcome: TaskOutcome<R> };

/** Who owns a task: its conversation (a top-level task) or another task of the same conversation. */
type TaskOwnership = { readonly kind: "conversation" } | { readonly kind: "task"; readonly taskId: TaskId };

type TaskRecord<I, S, R> = {
  readonly id: TaskId<R>;
  readonly conversationId: ConversationId;
  readonly kind: string;
  readonly version: number;
  readonly input: I;
  /** Owning task; absent for a task its conversation owns. Immutable. */
  readonly owner?: TaskId;
  readonly background: boolean;
  readonly abortRequested: boolean;
  /** `restart` when the mark abandons the task after a restart, not an abort request (section 5.4). */
  readonly abortReason?: "restart";
  /** From `TaskOptions.abandonOnRestart`. Immutable. */
  readonly abandonOnRestart?: true;
  /** Wall clock at the first change to `running`; kept through waits and recovery. */
  readonly startedAt?: number;
  /** Wall clock at the change to `terminal`. */
  readonly endedAt?: number;
  /** Times in a row a crash cut it off without a state change since; a close does not count (section 5.4). */
  readonly restarts?: number;
} & (
  | {
      readonly state: Extract<TaskState<S, R>, { status: "pending" | "running" | "waiting" | "sleeping" }>;
      readonly memos?: Readonly<Record<string, JsonValue>>;
    }
  | {
      readonly state: Extract<TaskState<S, R>, { status: "completing" | "terminal" }>;
      readonly memos?: never;
    }
);

type RunningTask<I, S, R> = TaskRecord<I, S, R> & {
  readonly state: Extract<TaskState<S, R>, { status: "running" }>;
};

/**
 * State a task commits for itself: a replacement checkpoint, a wait, a sleep, or its outcome. A returned `terminal`
 * state becomes `completing` while ordinary owned work below is live (section 5.5). A task never writes its own `wake`.
 */
type NextTaskState<S, R> =
  | { readonly status: "running"; readonly checkpoint: S; readonly wake?: never }
  | Extract<TaskState<S, R>, { status: "waiting" | "sleeping" | "terminal" }>;

interface HookRunner<H extends object> {
  each<K extends keyof H>(name: K, invoke: (handler: NonNullable<H[K]>) => void | Promise<void>): Promise<void>;
}

type PhaseHandler<I, P, S, R, H extends object> = (
  task: RunningTask<I, P, R>,
  runtime: TaskRuntime<I, S, R, H>,
  context: Context,
) => Promise<void>;

interface TaskRuntime<I, S, R, H extends object> extends DocumentObserver, DocumentReader {
  readonly taskId: TaskId<R>;
  readonly conversationId: ConversationId;
  readonly signal: AbortSignal;
  /** Registry snapshot of the current phase; refreshed at every phase boundary. */
  readonly registry: RegistrySnapshot;
  /** The task's conversation's agent, resolved once for this phase (section 7.1). */
  agent(context: Context): Promise<Agent>;
  /** `HarnessOptions.settings`, resolved at each access. */
  readonly settings: Settings;
  /** `HarnessOptions.models`, resolved at each access. */
  readonly models: Models;
  readonly hooks: HookRunner<H>;
  /** Calls `HarnessOptions.env` for the task's conversation; rejects with its error. */
  env(context: Context): Promise<ExecutionEnv | undefined>;

  commit(
    change: (
      tx: Tx,
      current: RunningTask<I, S, R>,
    ) => NextTaskState<S, R> | undefined | Promise<NextTaskState<S, R> | undefined>,
    context: Context,
    /** May defer storing a commit that changes only documents (section 4.1); one that returns a state is stored. */
    options?: CommitOptions,
  ): Promise<void>;

  memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
  memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
  /** A signal key's committed state in this task, migrated to the token's version; undefined while nothing came (section 5.7). */
  readSignal<T>(token: SignalToken<T>, key: string, context: Context): Promise<SignalState<T> | undefined>;
  conversation(id: ConversationId, context: Context): Promise<ConversationHandle | undefined>;
  /** Committed task record. */
  getTask<T>(id: TaskId<T>, context: Context): Promise<TaskRecord<JsonValue, JsonValue, T> | undefined>;
  /** Terminal receipt; rejects when the invocation ends. */
  waitForTask<T>(id: TaskId<T>, context: Context): Promise<SettledTask<T>>;
  /** `abortTask()` of a task this task owns, resolving once it is terminal; rejects for a task another owns. */
  abortOwned(id: TaskId, context: Context): Promise<void>;
  /** Live tasks this task owns directly, in ID order, whichever invocation created them; not those in its conversations. */
  ownedTasks(context: Context): Promise<TaskRecord<JsonValue, JsonValue, JsonValue>[]>;
  /** Outcomes of terminal tasks, in order; rejects when one is not terminal. Used after a wait (section 5.5). */
  outcomes<T>(ids: readonly TaskId<T>[], context: Context): Promise<TaskOutcome<T>[]>;
  /** Committed entry visible from the task's conversation. */
  entry(id: EntryId, context: Context): Promise<EntryRecord | undefined>;
  entry<D extends JsonValue>(token: Entry<D>, id: EntryId, context: Context): Promise<TypedEntry<D> | undefined>;
  /** Committed raw history of the task's conversation, fork-aware, as `Conversation.entries()`. */
  entries(
    query: Omit<EntryQuery, "conversationId">,
    limit: number,
    cursor: Cursor | undefined,
    context: Context,
  ): Promise<Page<EntryRecord, Cursor>>;
  /** Committed raw active transcript and model context, optionally cut off at `at`. */
  context(conversationId: ConversationId, context: Context, options?: { readonly at?: EntryId }): Promise<ContextView>;
  /** The Harness clock. */
  now(): number;
  /** Forward a non-fatal failure to `HarnessOptions.onReport`. */
  /** A `task_error`, or with `from` an `extension_error` or `host_error`, with this task (section 10.1). */
  report(
    error: unknown,
    from?: { kind: "extension"; extension?: string } | { kind: "host"; callback: HostCallback },
  ): void;
  /** Commit `{ status: "sleeping", until, checkpoint }`; resolves once stored (section 5.6). */
  sleepUntil(until: number, checkpoint: S, context: Context): Promise<void>;
  /** A `HarnessOptions.setTimer` timer for pacing work in a phase; the invocation's end disarms it. */
  setTimer(callback: () => void, delayMs: number): () => void;
}

type TaskDefinition<I, S extends { phase: string }, R, H extends object> = {
  readonly name: string;
  readonly version: number;
  initial(input: I): S;
  readonly phases: {
    [P in S["phase"]]: PhaseHandler<I, Extract<S, { phase: P }>, S, R, H>;
  };
  abort(task: RunningTask<I, S, R>, runtime: TaskRuntime<I, S, R, H>, context: Context): Promise<void>;
  migrate?(input: JsonValue, checkpoint: JsonValue, fromVersion: number): {
    input: I;
    checkpoint: S;
  };
  readonly hooks?: H;
};

interface Task<I, S extends { phase: string }, R, H extends object> {
  readonly definition: TaskDefinition<I, S, R, H>;
}

type TaskOptions = {
  /** Required: a task always names its owner (section 5.5). */
  readonly ownership: TaskOwnership;
  /** Default: the owner task's conversation, or the transaction's bound conversation. */
  readonly conversationId?: ConversationId;
  /** Conversation-owned tasks only: excluded from conversation abort and idle, and from cascades. */
  readonly background?: boolean;
  /** Its creator awaits it only in memory and does not resume after a restart (section 5.4). */
  readonly abandonOnRestart?: boolean;
};

function defineTask<I, S extends { phase: string }, R, H extends object = {}>(
  definition: TaskDefinition<I, S, R, H>,
): Task<I, S, R, H>;
```

`TaskId<R>` is the numeric task ID itself with an erased result-type brand. It
replaces a separate task-reference wrapper: `createTask()` returns `TaskId<R>`,
typed waits infer `R` from that ID, and result-agnostic operations accept
`TaskId<unknown>`. A task's `conversationId` is immutable after creation; a
replacement that moves an existing task to another conversation rejects before
Storage admission so persisted conversation-owner edges cannot become stale.

The phase map is exhaustive and phase-narrowed. A handler may perform several
commits around one effect, but each durable checkpoint is a full replacement.
`TaskRuntime.commit()` rereads and gates the current durable task on the Session
line before invoking its callback. It rejects when the invocation has ended, the
Harness is closing, the task is terminal, or a run invocation's task carries an
abort mark. Its `tx.createTask()` defaults to the task's conversation, and every
entry it appends records the task as `byTaskId`. When the
callback returns a state, the runtime replaces the task's state in the same
commit (stored at once even when `options` defers it, section 4.1), so the
checkpoint or outcome is atomic with the callback's entries,
documents, and child tasks and is type-checked against the task's checkpoint and
result types. Returning nothing leaves the state unchanged. A terminal or
completing state drops the memos. A `waiting` or `sleeping` state ends the
invocation even when its checkpoint is unchanged. A wait rejects when `on` names
a missing task or closes a wait cycle (section 5.5), which no task on it could
finish first, and an empty `on` resumes at the next scheduling pass; a sleep
rejects an `until` that is not a time, a sleep with neither `until` nor a
non-empty `signals`, and a key that already served a wait or expired (sections
5.6, 5.7). `pending` is never returned; only reconciliation and handover write
it. A task never writes `wake`: the reservation that ends a wait or sleep does
(section 5.6). A commit of the same checkpoint keeps it; any other state drops it.

`Tx` has no task replacement operation. A task changes only its own state,
through its runtime. The scheduler owns reservation, reconciliation, handover,
faults, and orphaning; `abortTask()` owns abort marks. Other code
stops a task with `abortTask()` and reads its result with `waitForTask()`.

```ts
// Intent, effect, outcome.
prepare: async (task, runtime, context) => {
  await runtime.commit(() => ({ status: "running", checkpoint: { phase: "charge", key: newKey() } }), context);
},
charge: async (task, runtime, context) => {
  const receipt = await payments.charge(task.state.checkpoint.key); // idempotent by key
  await runtime.commit(async (tx, current) => {
    const entry = await tx.appendEntry(current.conversationId, receiptEntry(receipt));
    return { status: "terminal", outcome: { status: "completed", result: { entryId: entry.id } } };
  }, context);
},
// The abort handler decides the outcome; returning without one faults the task.
abort: async (task, runtime, context) => {
  await payments.cancel(task.state.checkpoint);
  await runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted", reason: "user" } }), context);
},
```
`memo(name, candidate)` is one gated commit; `memo(name)` reads the committed
record. A phase never waits for time in memory: `sleepUntil()` ends the phase
with a durable sleep (section 5.6), and `setTimer()` only paces work inside a
phase, such as progress commits; the invocation's end disarms its timers, and a
call after its end arms nothing. Watches acquired through the runtime stop when
the invocation ends. `snapshot()`/`snapshotAsOf()` read
committed documents, for example to supply `PromptInput.read` (section 7.4).
`getTask()` and `entry()` read committed records with one lookup each; `waitForTask()` waits for a terminal receipt,
for example a child task created by a tool.
`context()` captures its bounds on the Session line and derives the view from
immutable entries off the line, like `Conversation.context()`. The scheduler keeps
each conversation's last range and view in memory: a later read by any of its tasks
with the same head marker scans and derives only the entries after that range's tail.
A conversation keeps them while active and for `contextRetentionMs` once inactive.
For this, a conversation whose live non-background work is all `sleeping`,
`waiting`, or `completing` counts as inactive, since parked work holds no
invocation however long it waits; idle waits still count that work as live.
Expiry is checked on task changes and by one background timer (section 5.6), which
never keeps the process alive; where the host declines it, as the default does in
Cloudflare Workers, only task changes check it. Kept entries are frozen and each read returns its own
view arrays. Like every runtime operation, these
reject after the invocation ends.

Reservation durably changes `pending`, `waiting` once it may resume, or
`sleeping` once it can wake, to `running`. One invocation runs phase
handlers in sequence; checkpoint commits retain `running`. Before every phase,
including the first, the scheduler runs one step callback on the Session line.
It reads the committed task and synchronously applies the first matching rule
below to the phase that just returned. It writes any fault or handover in the
same commit, together with the Harness cleanup for a scheduler-written outcome
(section 5.4), which may await document access inside that callback. It ends
the invocation there when a rule stops it. A runtime commit the
invocation queued earlier therefore either lands before the step and counts, or
reaches the line after it and rejects. Before the first phase only rules 1–3
apply:

1. Terminal, `completing`, `waiting`, or `sleeping`: stop.
2. Session closing: stop; preserve the checkpoint and any abort mark for reopen.
3. Run mode with a durable abort mark: end and join the run invocation; a fresh
   abort invocation starts once the task's ordinary owned work is no longer
   live (section 5.5).
4. Uncaught error: write terminal `faulted`.
5. Checkpoint changed, including progress within the same phase: refresh the
   registry snapshot and either hand over (section 5.4) or invoke the phase
   handler in the same task invocation.
6. Checkpoint unchanged: write terminal `faulted` because no durable progress
   was made.

An abort invocation runs its abort handler once. After it settles, a step
applies rules 1, 2, and 4; a handler that returns without a terminal outcome
faults the task. When Storage rejects a step's fault or handover write, the
invocation still ends; the task stays `running` and the next reservation runs it
again.

On open, running-task reconciliation changes surviving `running` tasks back to
`pending`, preserving their checkpoint and abort mark; `waiting` tasks stay
waiting and `sleeping` tasks asleep, and `completing` and `waiting` tasks are
re-evaluated (section 5.5). Task migration runs at reservation, atomically with
`pending`, `waiting`, or `sleeping` -> `running`. One callback handles every
supported older version. A task whose definition is missing, older than the
stored version, or fails migration stays `pending`, `waiting`, or `sleeping` and blocked until a fitting
definition is installed or the task is aborted (section 5.4).
`close()` marks the runtime closing, seals admission and reservation, signals
invocations, and ends states and watches. Outside the Session line it settles admitted
commits and joins invocations before closing storage. Already-running watch callbacks remain
caller-owned. Later runtime commits reject, and close writes no task outcome; after
joining, it writes the tasks it stopped back as `pending`, straight to Storage, with
nothing published. Closing
starts no fresh phase or abort invocation. It does not set abort marks,
terminalize tasks, retire task documents, or publish document retirement. The
hosting layer stops exposing Harness state to clients before it closes the
Harness, for example by closing the Chord host whose objects serve it; reconnecting to a reopened Session
hydrates the last committed state and resumes recovery from its durable
checkpoints.

### 5.2 Effect sandwich

```text
commit intent phase
perform external effect
commit outcome or next phase
```

Reopening in an intent phase means the effect may have happened. The phase
handler retries safely, polls an external handle, or records interruption.
Deferred providers are represented by a durable phase containing their handle
and next poll time.

Runtime-owned memos are small first-writer-wins values stored in the live task
envelope. Candidate insertion and reading the winner are one Session commit, so
concurrent candidates return the same durable winner. Memos survive checkpoints
and disappear in the terminal replacement. Bulk progress belongs in a document.

### 5.3 Terminal tasks

The terminal task record is the durable result receipt. Its result may directly
contain a small value or reference an entry:

```ts
{ status: "completed", result: { entryId: toolResultId } }
```

A terminal transition atomically:

1. Writes the terminal task record.
2. Appends any result entries.
3. Retires all documents scoped to that task.
4. Resolves any submissions settled by the task.

A task whose ordinary owned work is live splits this at a `completing` hold
(section 5.5, rule 4): a task-written outcome's own writes land at hold, and
items 1 and 3 and its waiters follow in the final commit.

The execution checkpoint and memos disappear from the terminal representation.
Terminal records remain queryable for waits, waiters, inspection, and reopen.

The Session stamps lifecycle times on task records with the clock it was opened
with (`HarnessOptions.now` for a Harness, `Date.now` by default): `startedAt` at
the first change to `running`, `endedAt` at the change to `terminal`. Once set,
each carries over from the replaced record, so `startedAt` survives waits, a
`completing` hold, and reopen, and the span between them includes those. A task
that never ran, such as one orphaned before its first reservation, has only
`endedAt`; records written by earlier versions have neither, and a task live
across the upgrade gets `startedAt` at its next run. `inspect()` shows
them on each live task's record. A tool result's `durationMs` is the span from
its tool task's `startedAt` to the result commit (section 8.4).
There are no free-standing task dependencies: ordering comes from a task waiting
on other tasks (section 5.5). An abort mark lets pending work reach its abort handler,
or its `orphaned` settlement when its definition is unavailable.

### 5.4 Scheduler, abort, and ownership

The scheduler serially reserves eligible tasks, then runs handlers off the
Session line. Its decisions stay serialized on the line while their storage
overlaps (section 4): each reads the scheduler's memory, which changes as
commits are published, in a region that records what it reads (a task's
record, the live work below an ownership node, the ownerless roots, the
cancellation intent set) and stages nothing; when a commit that writes one of
those is unpublished, the region waits for it and runs again, so `migrate`,
registry snapshots, reports, and cleanup run once, after a decision stands.
Every commit writes the memberships its task changes alter: a task created or
ended changes the live work of every node from its parent up to the nearest
live task or the root conversation, and the chain is loaded at its admission. One in-memory `TaskInvocation` contains mode, abort controller,
and completion promise.

Abort protocol:

```text
commit abortRequested
signal and join active run invocation
wait until ordinary owned work is no longer live (section 5.5)
start a fresh abort invocation
abort handler commits terminal outcome
```

A run invocation may not commit after its durable abort mark appears. Every
runtime operation rejects after its owning invocation ends, even while the
Session remains open, and the invocation's signal and handler context abort when
it ends for any reason. An invocation ends only after its last handler returned,
so this cancels only detached leftovers, such as an unawaited `waitForTask()` or
a fetch started with the handler's context; they could no longer write anything. Returning from one phase handler does not end an invocation
that continues into another phase. Invocation mode is volatile and derived from
the durable mark on reopen. Cancelling one caller's `Context` only cancels
that call or wait; it does not durably abort shared work unless the invoked API
commits an abort mark.

A task may create owned conversations and owned tasks (section 5.5).
Conversations are durable scopes; tasks are the units of live work counted by
idle and marked by abort. History parents are irrelevant to ownership traversal.

Ordinary traversal starts at an explicitly addressed conversation, visits its
conversation-owned tasks, follows the tasks each non-background task owns, and
follows the conversations each non-background task owns. It follows owner edges after the
owner becomes terminal, but a background task is a boundary: ordinary traversal
skips that task and its complete owned subtree.
Direct conversation operations start inside that conversation regardless of its
owner. Directly aborting a live background task includes that task and follows
its ordinary owned subtree; nested background owners remain boundaries.
`close()` stops every invocation, foreground and background, without writing an
outcome, so the work resumes on reopen. A host that must durably cancel
everything aborts each live task that `inspect()` lists.

`Conversation.abort()` withdraws queued inputs and marks live non-background
tasks selected by ordinary traversal. With `{ background: true }` it crosses
background boundaries: it marks every live task that traversal ignoring the
background flag reaches when the operation is admitted and withdraws the queued
inputs of every conversation it reaches. It then waits until every task it
marked is terminal and the conversation is ordinarily idle; background work
created afterwards is neither marked nor awaited. It resolves with the inputs it
withdrew (`ConversationAbortResult`'s `withdrawn`; inputs kept with `onAbort: "keep"` are not among them),
each its `pi.inbox` item (mode, content, entry) with its conversation, in ID
order per conversation: the withdrawal and the marks are one
commit, so a host that hands withdrawn inputs back to their senders misses none
that arrived while it prepared the abort. `Conversation.waitForIdle()` waits until
that traversal contains no live non-background task. Harness idle performs the
same traversal from every ownerless conversation root rather than globally
counting tasks, so ordinary work below a background owner does not block it.
Explicit `waitForTask()` waits for its referenced task regardless of the task's
background flag.

An abort mark cascades idempotently to foreground-owned work. The durable
cancellation intent is a live owner's own record: its abort mark, or a held
`completing` outcome other than `completed` (section 5.5). A terminal owner never
cascades: it became terminal only after its ordinary owned work drained, so its
intent is already applied, and work later started in a conversation it owned,
for example a user interrogating a finished subagent, runs normally and is
reached by ordinary traversal from above. Queued inputs in its owned
conversations stay queued, as after a failed run (section 6). The scheduler derives the marks in a
later reconcile commit, and again at open, so a crash in between loses nothing;
work already queued on the Session line may make one more commit first. Every
live non-background task whose owner chain, walking up through owning tasks and
owning conversations, reaches a cancelled live owner, without first crossing a
background task that has no cancellation intent of its own, gets an abort mark, including work
created there after the cascade. Deriving the marks in their own commit
keeps them out of the owner's commit, which may already have written the tasks
involved. Every conversation the cascade reaches is treated like
`Conversation.abort()`: its queued input submissions become `unanswered` with
reason `aborted` and leave its inbox, except `onAbort: "keep"` inputs, while
queued writes stay. The cascade starts
below the cancelled task, so that task's own conversation keeps its queue.
Held outcomes `failed`, `faulted`, `orphaned`, and `aborted` record the same
durable cancellation intent as an abort mark; `completed` does not. Conversation
records and owner edges are never retired with the task. Active invocations are
signalled after commit. A terminal receipt guarantees that the task's ordinary
owned work drained; background work below it may continue.

Every run invocation start resolves the task's definition by `TaskRecord.kind`
from the scheduler's current registry snapshot:

```text
restarts at restartLimit           -> a kind of an extension: terminal faulted (built-in tasks end themselves)
definition missing                 -> stay pending, blocked: missing_task
stored version newer than it       -> stay pending, blocked: task_too_old
stored version older than it       -> migrate(input, checkpoint, storedVersion)
  failure                           -> stay pending, blocked: migration_failed
  success                           -> commit migrated record + running atomically
equal version                       -> commit running
```

**Restarts.** Open counts every surviving `running` task as cut off: it writes
the task back as `pending` with `restarts` one higher. A close is not a crash:
after joining the invocations it stopped, close writes those tasks back as
`pending` without a count, so only a process that died, was evicted, or was
reset leaves `running` records. A state the task commits
itself that differs from its current one, compared without `wake` (a new
checkpoint, a wait, a sleep, an outcome), is progress and removes the count; the
same checkpoint committed again, memos, and document writes are not. Parked
tasks hold no invocation and accrue no restarts. Work that deterministically exhausts memory
or CPU before its next checkpoint thus shows as a growing count, and once
`restarts` reaches `settings.restartLimit` (default 5; `Infinity` never ends a
task for it), the task ends visibly instead of running again:

| task | at the limit |
|---|---|
| tool call (`pi.tool`) | ends with an error result, diagnostic code `restart_limit` ("Tool X was interrupted 3 times in a row; it is not run again"), built from its slot like an interrupted call's; its task fails with detail `{ reason: "restart_limit" }` |
| compaction | fails with that error and detail, recorded in `pi.live.compactionFailure` |
| generation | ends its run `unanswered` with `pi.live.runFailure` reason `restart_limit`, failing with that detail; a run that answered already, in `finish`, `drain`, or `yield`, ends without a failure, its inputs `done` with that answer, and the generation completes (section 8.3) |
| a kind of an extension | the scheduler ends it `faulted` with detail `{ reason: "restart_limit" }`, reported as `task_faulted` with reason `restart_limit` |

A built-in task that ends itself this way, and a generation whose run ends
`interrupted` (section 8.3), is reported as `task_interrupted` with that reason,
the task, and its `restarts`, so a host keeps a crash-loop signal. The built-in
tasks check the count when a phase starts, a tool call after reading its call;
reading the setting only when the task has a count, so the normal path does no
more work. The scheduler checks an extension's task when it reserves it,
reading the current setting, so a raised limit lets the task run; a task that
already ended stays ended. A generation's request or deferred poll in flight
when the host died is a failed attempt under the retry policy (section 8.3)
first; the limit still bounds it, so a charge that itself keeps cutting the
task off (converting a huge partial, say) ends the run. At the limit a task
still does its usual cleanup, such as converting a partial or cancelling a
deferred response; past it, after that cleanup was cut off too, it ends
without. Every task running when a process dies is counted, not only the one
that killed it, so a long stream next to the culprit can end too. A nested
call its replay-safe caller awaits runs only while that caller runs, so a crash
counts both and the caller reaches the limit no later than its nested calls;
the caller's own `restart_limit` result is what the model sees. A caller parked
on its nested calls' tasks (section 7.3) is not running and counts nothing. An abort mark starts the count
over and still runs the abort handler; an abort handler cut off `restartLimit`
times is not run again, and the task ends `faulted` with detail
`{ reason: "restart_limit" }`, reported as `task_faulted` with reason
`restart_limit`. Someone aborted that task, so its conversation shows the
abort: a run ends with `runFailure` reason `aborted`, the cut-off as `detail`,
without converting its partial, and a compaction's status is removed without a
failure.

An abort invocation resolves the definition the same way. When the definition
can take the task, its abort handler runs; otherwise the task is orphaned as
described below.

A failed migration is reported once as `migration_failed` and retried only after
the registry resolves a different definition object for the task's kind.

The Harness never terminalizes a task merely because registry code is missing or
incompatible, neither at open nor later. A blocked task without an abort mark
keeps its durable record unchanged, remains live, still blocks ordinary idle
waits, and is reconsidered whenever the registry changes. The blocked reason is derived
runtime state, not a persisted task status. A blocked task is not active in
`wake()` (section 5.6): only a registry change can let it run, and it makes
`onWake` report it active, so a host need not poll it. The task graph shows the reason and follows registry changes
(section 9.4). Document migration remains
access-driven.

Aborting a blocked task cannot run its abort handler, because that code is
missing or cannot take the task. The Harness therefore settles it as terminal
`orphaned` instead of `aborted`: `aborted` means the task's own abort handler
ran and decided the outcome, while `orphaned` means no task code ran, so external
effects the task started may remain uncleaned. The orphaned `reason` is the
blocked reason (`missing_task`, `task_too_old`, or `migration_failed`). When
`abortTask()` finds no active invocation, no live ordinary owned work, and a
current snapshot that cannot take the task, the marking commit settles it
directly; otherwise the scheduler settles it when it would reserve the abort
invocation, which is after the owned work drained (section 5.5), so an orphaned
outcome never holds. Only an abort (direct, by
conversation, or by cascade) orphans a task; a missing definition alone never
does, and neither does a `restart` mark (below), whose task waits for its
definition, so its abort handler can still clean up.

A task created with `abandonOnRestart` is awaited by its creator only in
memory, and the creator does not resume after a restart, as a replay-unsafe
tool does not. When such a task is still live once another Harness starts
scheduling (`resume()`, or the first submission or wait), it is pointless: the
first reservation pass sets its abort mark with `abortReason: "restart"` and
reserves nothing, so the next pass sees the marks. Opening alone marks nothing,
so an inspection-only open marks no task. The owner's checkpoint wins over the
child's flag: a child whose owner is a tool task at checkpoint `call` or
`parked` (section 8.4) is not marked, whatever either one's status, since that
owner was not cut off while running and runs again; one whose owner is at
`execute` is marked. The cascade passes the `restart`
reason on to the ordinary owned work below; any other cancellation intent
marks without a reason, and replaces a `restart` mark below it. A request
(`abortTask()`, a conversation abort) replaces a `restart` mark too, so a
restart-marked task waiting for its definition is then orphaned; an owner's own
cleanup through `runtime.abortOwned()` keeps the mark. Abort handlers see the
reason on the task record and can tell an abandonment from a request.

No task below an owner with cancellation intent starts a run phase, even
before the cascade has marked it: reservation skips it, a running invocation
ends before its next phase, and both schedule the cascade again. Such work runs
only its abort handler. A reconciliation or reservation commit that fails fails
the Session (section 10.1).

The orphaning commit performs the cleanup the task's code cannot: affected
input submissions become unanswered with the reason, any matching active run
control is cleared, and task-scoped documents retire. The terminal task record
and unanswered submissions carry the reason; the only transcript entry written
is the conversion of a committed generation partial (below).
Faulting a run task performs the same control/submission cleanup with a
`faulted` outcome; a fault while ordinary owned work is live holds, and its
cleanup runs in the final commit (section 5.5, rule 4).

The scheduler knows nothing about runs or task kinds. The Harness, which owns
submissions, run control, and the built-in tasks, gives it one hook that the
scheduler calls in the commit that makes an outcome it wrote itself (`faulted`
and `orphaned`) terminal, which is the final commit after a hold. The hook ignores tasks whose kind is not a built-in
run, tool, or compaction kind, so it never creates `pi.live` elsewhere. It settles the run when
`pi.live.run` names the task (section 8): a committed generation partial becomes
an aborted `pi.assistant` entry, exactly as the generation abort handler converts
it, so the transcript keeps what the model produced and `pi.usage` counts its
spend (the scheduler's commit has no task scope, so the entry has no
`byTaskId`); its inputs become `unanswered` with reason `faulted` (detail: the error
message) or the blocked reason; and `run`, `generation`, and `tools` are
removed. Faults come from task bugs or malformed provider data, such as a
non-JSON value in a response. A storage failure fails the Session and writes no
outcome (section 10.1). For a `pi.tool` task it marks the task's tool slot `done`
without an entry; the run continues, and context derivation synthesizes the
missing result (section 2.1). For a `pi.compaction` task it removes the task's
compaction status (section 8.7). Outcomes a task commits for itself do their own settlement.
The Harness also supplies the per-phase agent resolution behind `runtime.hooks`
and `runtime.agent()` (section 7.1); the scheduler only passes each phase's
registry snapshot to it.

At every normal phase boundary (section 5.1, rule 5), the step refreshes the
invocation's registry snapshot. If the task definition resolved by name is a different object
than the one the invocation started with and the new definition can reserve the
task (same version, or a higher version with `migrate`), the invocation hands
over: the step commits the task back to `pending` with its checkpoint, memos,
and abort mark and ends the invocation, and the next reservation starts a fresh invocation under the new
definition, applying the reservation rules above. When the definition is missing
or cannot reserve the task, the invocation keeps running under its old
definition, reports once as `task_outdated` per resolved definition, and
reconsiders at its next boundary. A handler that
never settles never hands over.

### 5.5 Structured concurrency

Tasks and conversations form one ownership tree. Every task names its owner at
creation, `tx.createTask(task, input, { ownership })` with a required
`TaskOwnership`: its conversation (`{ kind: "conversation" }`, a top-level task)
or a task (`{ kind: "task", taskId }`, a child task). Every conversation is
ownerless or owned by a task (section 2.2). A child task always lives in its
owner's conversation; only owned conversations cross conversation boundaries.
Owner edges are immutable.

The **ordinary owned work** of a task `T` is every task that ordinary traversal
reaches below `T`: the tasks `T` owns, the tasks in the conversations `T` owns,
and, transitively, the same for each of those that is not background. A
background task and everything below it are excluded. A conversation-owned task
may be background; a child task may not. The tasks a generation creates for its
`afterTools`, `onYield`, and `afterRun` hooks (section 8.3) are such children, so Stop and idle waits include
them, and a cascade from the generation aborts them first.

Two rules follow from the tree.

**Abort flows down** (section 5.4). A live owner's cancellation intent (its abort
mark, or a held non-`completed` outcome) marks its ordinary owned work. Background
tasks are boundaries unless aborted directly or by `Conversation.abort(context,
{ background: true })`.

**Owned work does not outlive its owner's finish.** A task finishes only after
its ordinary owned work drained:

1. A terminal state a task commits, or a terminal outcome the scheduler writes
   (`faulted`, `orphaned`), while the task's ordinary owned work is live is
   stored as `{ status: "completing", outcome }` instead. The scheduler writes
   the final `terminal` record in a later commit once no ordinary owned work is
   live, evaluated after every commit, including work created after the hold.
   Whether work is live is judged on the commit's candidate records, so work the
   finishing commit itself creates, for example a task in a conversation the
   task owns, holds it. At open it re-evaluates every `completing` task.
2. A held outcome is final: no phase, runtime commit, or abort handler runs
   again, no definition is needed, the task is never reserved or migrated, and
   `abortTask()` on it only marks it and returns `marked`, which cancels the
   work below. The final record keeps the held outcome and the mark.
3. A held non-`completed` outcome is cancellation intent, so the work below is
   aborted, drains, and then the task becomes terminal. A held `completed`
   outcome waits for the work to finish normally.
4. Writes split at the hold. A task-written terminal commit lands all of its
   other writes, such as a tool's result entry and slot, at hold. Only the
   record's terminal state, task-document retirement, and task waiters are
   deferred to the final commit. A scheduler-written outcome writes only the
   record at hold; its Harness cleanup (section 5.4) runs in the final commit,
   so a faulted run task keeps `pi.live.run` until its tools drained.
5. Waiters, idle waits, inspection, and ordinary traversal see a `completing`
   task as live until its final commit.

New owned work needs a live owner: `createTask` with task ownership and
`createConversation` with task ownership reject an owner that is `completing`,
`terminal`, or abort-marked in the commit's final candidate (section 3.3).
Conversations stay usable after their owner finished: new runs
started there, for example to interrogate a finished subagent, are ordinary work
of that conversation, reached by traversal from above, and not part of any
finish.

**Waiting.** A phase may commit `{ status: "waiting", checkpoint, on, policy }`.
The task stops without an invocation and resumes at `checkpoint` once every task
in `on` is terminal, or with `policy: "any"` once at least one is, possibly
several; its `wake` names the terminal ones (section 5.6). `on` may name any
tasks, including already terminal ones; tasks the waiting task does not own,
whose `owner` is not the waiting task, require `allSettled` or `any`. `any`
follows `allSettled`'s rules: nothing is abort-marked for it, an empty `on`
resumes at the next scheduling pass, and the cycle check below applies
unchanged, which is conservative for it. `on` may not name a missing task or close a
cycle in the wait-for graph (section 5.1), whose edges run from each task to the
tasks it waits on and to its live ordinary owned work, which holds it as
`completing`. A task waiting on itself, or on an owner that holds it, closes the
shortest such cycles; a background task may wait on the owner of its
conversation, which it does not hold. The check follows both kinds of edge from
the tasks in `on`, visiting each task once, and the rejection names the cycle.
Only durable waits are edges: a wait held only in memory, such as
`runtime.waitForTask()` or a nested call's, is not checked. An abort-marked
task waits only for its owned work, so its `on` is no edge.
With `failFast`, the first
task in `on` that holds or ends with a non-`completed` outcome gives every other
live task in `on` an abort mark, in the scheduler's next reconcile commit. The waiting task itself is not marked:
it resumes once all of `on` is terminal and reads their outcomes with
`runtime.outcomes()`. A task may create children and keep running phases before
it waits, and may wait on any subset of its children in sequence.

**Abort order is bottom-up.** An abort invocation of a task starts only once its
ordinary owned work is no longer live, so an abort handler sees final outcomes
below it. An abort mark on a waiting task lets it leave the wait early for its
abort handler under this same rule; tasks in its `on` that it does not own are
not awaited. Ordering is judged on committed records: code a child runs after
its terminal commit is not ordered. An abort handler may not return `waiting`
and cannot create owned children, because its task is abort-marked (section
3.3): it compensates inline, or creates background conversation-owned tasks,
which no cascade reaches, and waits for them with `runtime.waitForTask()`,
which holds its invocation.

The cascade of the example `Checkout` task, which waits `failFast` on four
`Payment` children: an expired card fails its payment; the three live payments
get abort marks and refund in their own abort handlers; once all four are
terminal, `Checkout` resumes, reads `[aborted, failed, aborted, aborted]`
through `outcomes()`, and decides its own outcome. `abortTask(Checkout)` instead
marks `Checkout`, the cascade marks the live payments, their abort handlers run
first, then `Checkout.abort` runs and sees their final outcomes.

### 5.6 Sleeping, timers, and wakeups

**Sleeping.** A phase may commit `{ status: "sleeping", checkpoint, until?,
signals? }`, or call `runtime.sleepUntil(until, checkpoint, context)`, which
commits a sleep with `until` only. The task stops without an invocation and
resumes at `checkpoint` once the Harness clock reaches `until`, epoch
milliseconds on `HarnessOptions.now`, or once one of `signals` holds a value no
wake used (section 5.7), whichever comes first. A sleep needs `until`, a
non-empty `signals`, or both. `sleepUntil()` resolves when the sleep is stored,
not when the time comes; the phase returns right after. `until` must be a finite
number, `0` or more; an abort handler cannot sleep. A sleep adds no wait-for
edge. An abort mark ends it: the abort handler runs once the task's owned work
drains, without waiting for its signals or `until`. Open keeps sleeping tasks
asleep, and their deadlines survive any number of reopens. Code that reads
`until` of a sleeping task handles its absence.

There is no sleep inside a phase: a phase reruns from its top after a crash or
close, so an in-memory wait would hold an invocation, and a deadline computed
inside the phase would move on every rerun. Work after a wait belongs in the
next phase, with what it needs in the checkpoint:

```ts
work: async (task, runtime, context) => {
  const a = await stepA();
  await runtime.sleepUntil(runtime.now() + 10 * 60_000, { phase: "afterSleep", a }, context);
},
afterSleep: async (task, runtime, context) => {
  const b = await stepB(task.state.checkpoint.a);
  await runtime.commit(() => ({ status: "running", checkpoint: { phase: "next", b } }), context);
},
```

Work before the sleep is not exactly-once: a crash before the sleep is stored
reruns it (section 5.2). Before its `until`, a sleep is woken only by a value
under one of its `signals`, by an abort, and, for a tool call parked at its
gates, by a registry change or open (section 7.2). A
phase that runs before its time, as after an early wake of a built-in retry or
poll, sleeps again with the same checkpoint (section 8.3).

**Wakes.** The reservation commit that changes a parked task to `running`
writes its `wake` (section 5.1):

- a sleep with a listed key that holds a value no wake used gets `signal` for
  the first such key in the order of `signals`, and that key is marked consumed
  in the same commit (section 5.7). Its other keys stay open: a value delivered
  to them later is kept for a later sleep;
- otherwise a sleep whose `until` the clock reached gets `expired` when it
  lists signals, and the same commit marks every listed key that holds no value
  expired, so a later delivery to it returns `closed`; without signals it gets
  `time`;
- a wait gets `tasks`: with `any` the terminal tasks of `on` at the
  reservation, otherwise all of `on`.

An abort invocation gets no wake. Reconciliation at open and close, and
handover, write the task back as `pending` with its checkpoint and its `wake`,
which the next reservation keeps, so a phase that reruns after a crash or a
close reads the same wake. The wake stays until the task commits a different
checkpoint, parks, or ends. It is plain JSON and small: for a signal it names
the key, and the woken code reads the value with `readSignal()`.

**Timers.** Every timer of the Session and Harness is armed through
`HarnessOptions.setTimer` (default `setTimeout`). Background timers only free
memory: document eviction (section 4) and kept contexts (section 5.1). A host
may decline one by returning `undefined`; that memory is then freed at later
commits and task changes. The default declines them in Cloudflare Workers, since
a pending timer keeps a Durable Object from hibernating or being evicted even
when `nodejs_compat` gives it an `unref()`, and wherever timers cannot be
unreferenced. Foreground timers pace or resume work: throttled
progress commits through `TaskRuntime.setTimer()`, the deadline of deferred
commits (section 4.1), and, without `onWake`, the
timer for the earliest sleep while scheduling runs. That one keeps a Node.js
process alive, since a sleeping task is work left to do. A timer should not fire
early and may fire late; every caller checks its clock again when it fires. The
default waits out a delay beyond what `setTimeout` supports in steps. A host that throws on or declines a foreground
timer has it armed with `setTimeout` instead, and the first failure is reported.

**Wakeups.** `Harness.wake()` says, from memory and also while scheduling is
paused, when the Session next needs a running process:

- `active`: some task can run now or is running: a pending task that is not
  blocked, a running invocation, a waiting task whose `on` is settled (with
  `any`, one of whose tasks is terminal), a sleep that can wake (due, or a
  listed key holding a value no wake used), or an abort-marked task whose owned
  work drained; also while a
  reconcile pass (section 5.5) is scheduled or underway, such as open's
  recovery, since it may finalize held outcomes and mark cascades. A host keeps a
  recovery wakeup armed while it is set, so work cut off by a crash resumes.
- `at`: the earliest `until` of the sleeps not yet due.

Blocked tasks (section 5.4), `completing` tasks, waits on live tasks, and
sleeps without `until` waiting for signals count for neither; the work they
wait for does. A Session whose live work is all parked is therefore not active,
though idle waits still include that work: a host decides whether its process
must stay up from `wake()`. With `HarnessOptions.onWake`, the
Harness arms no timer for sleeps. It calls `onWake` with `wake()` after open and
whenever the value changes, in a microtask the line never waits for; a throw is reported. The host
arms its own wakeup and calls `resume()` when it fires, which makes due sleeps
runnable. A host whose process can be evicted, such as a Durable Object with
its one alarm, arms the alarm at `at`, or at `now + heartbeat` while `active`
if that is earlier, and deletes it when neither is set. `onWake` runs after the
commit that changes the value was adopted (section 4), so a host call that can make an idle Session
active arms the recovery wakeup first: `submit()`, `signal()`, `compact()`,
`abortTask()`, `Conversation.abort()`, a registry change, and `resume()` after
open. A host whose process exits when idle exits only after its next `at` is
handed to something that outlives it, since `onWake` runs after the commit and
is not awaited; a signal for a Session whose process is gone is delivered by
starting it and opening the Harness first. An early
wakeup is harmless; a missing one leaves work stranded. A failed alarm write
resets the object, which arms again when it next starts. Opening can fail too,
for example in reconciliation: a host arms a fallback wakeup before
`Harness.open`, unless an earlier one is set, so an object whose start throws is
started again.

### 5.7 Signals

A signal is a typed JSON value delivered to a live task from outside, under a
key that names one wait: a webhook's result, a person's answer, a
submission's settlement. Work waits for it by sleeping on its key (section 5.6)
and holds no invocation meanwhile.

```ts
function defineSignal<S extends object>(definition: {
  /** Unique like a task or document kind; non-empty, without "/". */
  readonly name: string;
  /** A positive integer. */
  readonly version: number;
  /** A pi-schema schema of a JSON value; the value type is `Static<S>`. */
  readonly schema: S;
  /** A value stored by an older version, to the current shape. */
  readonly migrate?: (value: JsonValue, fromVersion: number) => Static<S>;
}): SignalToken<Static<S>>;

interface SignalToken<T> {
  readonly name: string;
  readonly version: number;
  /** The key of one wait; throws for an empty key. */
  key(key: string): SignalKey<T>;
}

/** JSON: the token's name and the wait's key. `T` is a phantom type. */
type SignalKey<T> = { readonly signal: string; readonly key: string; readonly "~value"?: T };

/** A key's state: the value delivered under it, or expired because its sleep's deadline came first. */
type SignalState<T> = { readonly kind: "value"; readonly value: T } | { readonly kind: "expired" };

type SignalResult = "delivered" | "duplicate" | "invalid" | "closed" | "not_found";

/** Built in, named `pi.submission-settled`: what `Submission.wait()` resolves to, delivered to `notify`. */
declare const SubmissionSettled: SignalToken<SettledSubmissionRecord>;
```

`defineSignal()` throws for a name with `/`, a version that is not a positive
integer, and a schema that admits non-JSON values (pi-schema's `bigint()`,
`bytes()`).

**Delivery.** `tx.signal(taskId, token, key, value)` reads the task record and,
in order, returns:

1. `not_found` for no task; `closed` for a terminal, `completing`, or
   abort-marked task;
2. `invalid` for an empty key, or a value that is not JSON or does not match
   the token's schema;
3. `duplicate` when the key holds a value, consumed or not; `closed` when it is
   expired;
4. `closed` when the task sleeps on this key and its `until` has passed; the
   key is marked expired in the same commit;
5. otherwise `delivered`: it stores the value with the token's version.

The task need not sleep on the key yet: a value delivered while it runs, or
sleeps on other keys, is kept, and a later sleep on that key wakes at once.
`delivered` means durably accepted, not consumed: the task may end without
waiting on the key. Like `admit(tx)`, `tx.signal()` comes before the commit's
first table write and throws `ReadAfterWrite` after it, and its result is
provisional until the commit is stored. `Harness.signal()` runs it in a commit
of its own (section 2.2). Neither checks who calls it.

**Storage.** A key's state lives in the task's memos (section 5.2) under
`pi.signal.<signal name>/<key>`: `{ version, value }`, with `consumed: true`
once a wake used it, or `{ expired: true }`. Signal names contain no `/`, so
names never collide; the `pi.` memo prefix belongs to pi core (section 12, "Reserved `pi.` names"). Memos have
the lifetime a signal needs: kept through checkpoints, reconciliation,
handover, and migration, dropped with the terminal or `completing` state.
Within one transaction every write to a task record (a delivery, the consumed
and expired marks, a state change) keeps the memos of the transaction's latest
candidate of that record, so no write erases another; a terminal or
`completing` replacement drops them as before.

**Reading.** `readSignal(token, key, context)` of `TaskRuntime`, `HookApi`, and
`ToolExecutionApi` returns the key's committed state in the asking task, or
`undefined` while nothing came; it never waits. A value stored by an older
version is migrated with `migrate` and checked against the schema; a missing or
throwing `migrate`, an invalid result, or a stored version newer than the
token's throws, where any throw of that code lands: a task phase faults,
`execute()` ends with a `tool_error` result, a `beforeTool` hook blocks the
call. A value stays readable until the task ends.

**One wait per key.** The reservation that wakes a task on a key marks it
consumed, and a sleep on a consumed or expired key rejects (for a task the
commit throws; for a tool or a gate the call ends `invalid_park`, section 7.3).
Otherwise a phase that sleeps again on the key that woke it would wake at once,
forever, and the restart limit would not stop it. A value delivered early,
before any wake used it, is not consumed: the sleep wakes at once. A second
wait for the same kind of signal uses a new key (`ci-1`, `ci-2`); retries of
the first delivery get `duplicate`.

**Size.** Neither values nor keys per task are bounded. Nothing large goes into
the task record (a value, a checkpoint, a wake): the scheduler mirrors live
records in memory and rewrites them on every write. A large payload goes into a
document the sender writes first, or stays where it came from, and the signal
carries a reference.

**Submissions.** A submission with `notify: { taskId, key }` delivers
`SubmissionSettled` with its settled record to that task under that key, in the
commit that settles it. The delivery is assembly work of that commit, like
`tx.settleSubmission()`'s resolution (section 8.2): it runs against the
transaction's candidate records after the commit's table writes, for every
submission the commit settles (through `settleSubmission()`, a placement that
settles a write, or a record created settled), and follows `tx.signal()`'s
rules; a `closed` or `not_found` result fails nothing.

A task that asks a person and waits four hours:

```ts
const HOUR = 60 * 60 * 1000;
const Answer = defineSignal({ name: "app.answer", version: 1, schema: obj({ text: str() }) });

const AskPerson = defineTask<{ question: string }, { phase: "ask" } | { phase: "answered" }, { text?: string }>({
  name: "app.ask-person",
  version: 1,
  initial: () => ({ phase: "ask" }),
  phases: {
    ask: (_task, runtime, context) =>
      runtime.commit(
        () => ({
          status: "sleeping",
          signals: [Answer.key("answer")],
          until: runtime.now() + 4 * HOUR,
          checkpoint: { phase: "answered" },
        }),
        context,
      ),
    answered: async (_task, runtime, context) => {
      const state = await runtime.readSignal(Answer, "answer", context); // { value } when answered, { expired } after the deadline
      const text = state?.kind === "value" ? state.value.text : undefined;
      return runtime.commit(() => ({ status: "terminal", outcome: { status: "completed", result: { text } } }), context);
    },
  },
  abort: (_task, runtime, context) => runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});
```

Whatever shows the question (an inbox, a card, a chat bridge) keeps its own
record of it, keyed by task ID and key, and calls `harness.signal()` with the
answer. Durable stores no description of what a sleep waits for.

## 6. Submissions and inbox

Submission records back awaitable host objects. Admission is Harness-internal;
boundaries place queued submissions with `tx.placeSubmission()`, and run tasks
settle the inputs they answer with `tx.settleSubmission()`. Queued submissions
wait in the built-in inbox document, an ordered list of tagged items:

```ts
type InboxItem =
  /** `entry` is the input's `InputEntry` (`kind` and optional `data`), present when given; `onAbort` only as `keep`. */
  | { readonly id: SubmissionId; readonly mode: "steer" | "followUp"; readonly content: UserInput; readonly entry?: InputEntry; readonly onAbort?: "keep" }
  /** `entry` is the write's `EntryDraft`, stored as plain JSON. */
  | { readonly id: SubmissionId; readonly mode: "write"; readonly entry: JsonObject };

type InboxState = { items: InboxItem[] };

/** A queued input `Conversation.abort()` withdrew, with its conversation. */
type WithdrawnInput = Exclude<InboxItem, { mode: "write" }> & { readonly conversationId: ConversationId };

/** What `Conversation.abort()` resolves with: the queued inputs it withdrew in its commit. */
type ConversationAbortResult = { readonly withdrawn: readonly WithdrawnInput[] };
```

| field | value |
|---|---|
| kind | `pi.inbox` |
| version | `1` |
| scope/history/fork | conversation, `latest`, `initial` |
| `initial()` | `{ items: [] }` |
| checkpoint | complete base whenever `items` is empty |
| view mount | `docs["pi.inbox"]` |
| created | with every Harness conversation (section 2.2) |

Items are in ID order. A queued input stores its content and its entry's kind
and data; its entry gets the Harness clock's timestamp at placement.

An input is placed as one entry whose `model` is the user message of its
`content`: a `pi.user` entry, or, with `entry: { kind, data }`, an entry of that
kind carrying that data. Only `kind` and `data` are taken from `entry`; admission
rejects a kind that is not a non-empty string; `pi.` kinds are reserved for pi
core by convention (section 12, "Reserved `pi.` names"). Nothing in
the Harness reads input entries by kind; context, compaction, and run
accounting go by `model` and the submission records.

A write of only `kind` and `data`, with no `model`, `head`, or `edits` (present
counts, even if empty), is display-only: it changes no model context, so admission
appends it and settles it `done` in the same commit, busy or idle, ahead of
earlier submissions still queued. Between a tool call and its result it changes
nothing, because results are ordered by message. The one exception is a queued
reset: appended before it, the entry would fall out of the context the reset
starts, so a display-only write queues behind a queued reset and is placed after
it at the same boundary. Queued submissions belong to
their conversation, so a fork starts with an empty inbox.

Run control lives in the built-in live document `pi.live` (section 8). Its
optional `run` value names the task currently responsible for the run and its
placed input-submission IDs. `run !== undefined` defines `busy`; get-or-create
of the idle document does not. The value remains while generation, tools, and
tools hand work to one another: `taskId` names the generation that settles the
inputs, including while its tool round runs, then the next
generation. Tool tasks never own the run; the current round's tool tasks are
listed in `pi.live.tools`. The ID list is mutable state because a
boundary adds placed steering inputs to an active run; every terminal path
settles exactly the listed inputs. A run that answered while `afterRun` hooks
are selected (section 8.3) settles its inputs `done` at the answer and keeps
`run`, with an empty ID list and `run.afterRun` set, until the tasks the hooks
asked for are terminal: the conversation stays busy, and `Submission.wait()`
has already resolved.

Admission and terminal transitions:

| action | submission state | other writes |
|---|---|---|
| input, idle with empty inbox | `placed`, with user entry | create run and generation |
| continue, idle | `placed`, no entry | place queued items (final boundary); create run and generation with them and itself |
| continue, busy | none | reject with `ConversationBusy` |
| input with `whenIdle: "reject"`, idle | none | reject with `ConversationIdle` |
| display-only write, no queued reset | `done`, with entry | append entry; no run |
| write, idle with empty inbox | `done`, with entry | append entry; no run |
| input or other write, busy or non-empty inbox | `queued` | append inbox item |
| boundary places user item | `placed`, with entry | add ID to current or successor run |
| boundary places write | `done`, with entry | append entry |
| run answers | input or continue `done`, with required answer entry | remove `run`, or hand it to a successor; with `afterRun` hooks selected, keep `run` until the tasks they ask for are terminal |
| run answers with `onYield` tasks | stays `placed` until they are terminal, then as above or a continuation | keep `run` with `run.yield` (section 8.3) |
| run fails or its task aborts | input `unanswered`, with reason; `done` with the answer when it ends in `yield` | remove `run`; inbox per `afterFailedRun` below |
| tool round reaches `maxTurns` | input `unanswered`, reason `turn_limit` | as a failed run |
| withdraw queued item | `unanswered`, reason `aborted` | remove inbox item |
| stale head write | `unanswered`, reason `stale` | remove inbox item |

`requestId` deduplicates within one conversation before any write; reusing one
for the other submission type rejects. A busy input with `whenBusy: "reject"`
writes no record and reports `ConversationBusy`. An idle input with
`whenIdle: "reject"` writes no record and reports `ConversationIdle`, also when
the inbox holds queued items, so the input never starts a run of its own: with
`whenBusy: "steer"` it steers the current run or is refused, except as below. Idle means
`run === undefined`, the inverse of `busy` above. A run that answered and waits
for its after-run tasks is busy, so such an input queues there; it starts the
next run when that run ends, as every item queued behind a final answer does. An idle input queues with
mode `steer` when `whenBusy` is `steer` and `followUp` otherwise.

`Conversation.admit(tx, draft)` runs the same admission inside the caller's
commit instead of one of its own and returns the submission's ID; a task or tool
does so through `ConversationHandle.admit(tx, draft)` in its own commit. The
Harness supplies the clock, queue modes, the `pi.durable.submit` span (same
parent, links, and trace carrier as `submit(draft, context)`), and the request
for progress a started run needs. The admission's writes, a started run
included, are stored with the caller's other writes in that commit, or not at
all: a host can check its own documents and `pi.live`, admit, and record the
submission in one commit. A rejection throws before any write. Admission must
precede the commit's first table write, another admission's included: it throws
`ReadAfterWrite` otherwise, on every path, also where it would read no table (a
busy input without request ID or trace). Entries it appends inside a task's or
tool's commit carry that task's `byTaskId`, as the commit's own appends do. The
span covers the admission only: it ends before the caller's commit is stored,
its `result` is provisional (a later throw in the callback or a storage failure
leaves no submission), and the commit's events (`pi.durable.entry`,
`pi.durable.submission`) go to the caller's commit context. A first argument
that is not a draft is taken as a transaction; one of another Session throws.

A continue starts a run on the context as it is, without a user message, for
example after a run that ended without an answer. It is admitted only while the
conversation is idle and never queues: whether a run can continue depends on how
the current one ends, so a busy conversation rejects it with `ConversationBusy`
before any write. Its record is `placed` without an entry; an idle conversation's
queued items are placed first by a final boundary in the same commit, and its
selected user items join the run, ahead of the continue. Whether the context has
anything to answer is checked when the run's generation prepares (section 8.3),
not at admission: a context that does not end in a user message or tool results,
system messages aside, ends the run without a request, `unanswered` with
`nothing_to_answer`. An answer cut off at its output limit (`length`) is an
answer, so a text answer is not continued; one with tool calls is, because its
calls never ran and the context ends in their synthesized `missing_result`
error results (section 2.1). A host offers continue while the conversation is
idle and `pi.live.runFailure` is set (section 8.2); a stale failure (one a later
run started in its commit kept) settles `nothing_to_answer`. Each continue starts
a run with its own turn budget.

`settings.afterFailedRun` decides what a run that fails with `model_error`,
`no_model`, `interrupted`, `restart_limit`, `nothing_to_answer`, or
`turn_limit` does with the inputs queued behind it, in the commit that settles its
own inputs: `keep` (the default) leaves them queued; `continue` applies the
final boundary, so the next run starts with them, as after an answer;
`withdraw` settles them `unanswered` with reason `run_failed`, keeping queued
writes. A run whose task is aborted, faults, or is orphaned keeps its inbox.
With `continue`, a cause that persists, such as a missing model, fails the next
run too, so the queue drains one failed run per input.

An idle conversation with a non-empty inbox, for example after a failed run,
queues every new input and every write that is not display-only behind the
waiting items and runs a final boundary in the same commit. A display-only write
is appended without one, so a chat message never restarts failed work. Order is preserved: a follow-up queued before the failure is
selected before the new input.

A `Submission` waits until `done` or `unanswered`; abort withdraws only a still-
queued submission, reports `already_placed` for a placed input, and reports
`settled` for any terminal submission. Conversation abort withdraws queued
steer/follow-up submissions but keeps writes for later placement, and keeps
inputs submitted with `onAbort: "keep"`: they stay queued as after a failed run
under `afterFailedRun: "keep"`, so the next input or queued write places them
and its run answers them. It is for input its sender cannot take back, such as
another agent's message, which a person's Stop must not drop. `Submission.abort()`
withdraws a kept input too: it is the explicit withdrawal, and a host that must
empty the queue withdraws kept inputs with it. Run failures follow
`afterFailedRun` alone.

Boundary selection is deterministic by item ID, with the settings'
`steeringMode` and `followUpMode` (section 2.2), read at each boundary on the
Session line: `one-at-a-time` selects the first item of that mode, `all` every
item of that mode.

| boundary | write | steer | follow-up |
|---|---|---|---|
| `postTools` | all | first/all by mode | none |
| `final` | all | first/all by mode | first/all by mode |

A boundary places its selected writes first, in ID order, and then its selected
user items, in ID order. A user item queued before a reset or compaction summary
therefore lands after it and runs in the new context. Queued user items never
become stale because of a head.

A head write, queued or placed at once, whose target is older than the start of
the active range, the newest head marker's `head`, is stale: placing it would bring back history that
head cut. Heads placed earlier in the same boundary count: after a queued reset,
a queued summary targeting an older entry is stale. A `head: "self"` write is
never stale.

Compaction summaries are head writes (section 8.7), so this rule alone orders
compactions by cut position: a summary cutting before the active range start is
stale, and one cutting at or after it is placed, whenever it was selected.
Example: background compaction B selects at tail 100 and cuts at 70. While it
summarizes, a blocking compaction A cuts at 150 and appends its summary. B's
summary then settles `stale`, because 70 is older than 150. Had A cut at 60
instead, B would be placed after it: B summarized the context at its selection,
the then-newest summary plus the entries before 70, which covers everything A's
summary covers. That holds while the only heads are compaction summaries and
resets, which make older cuts stale; an application edit placed while a
compaction summarizes is lost, and an application head can be undone (section
12).

A `postTools` boundary that selects a `head: "self"` write (a reset) behaves as
`final`: it also selects follow-ups, and the current run ends with its inputs
`unanswered` with reason `reset`, because its context was cut before an answer.
A reset placed at a `final` boundary follows the answer, so the inputs are
already `done`.

At ordinary `postTools`, generation continues even with no queued trigger;
selected steer IDs join that continuation. A handoff tool round (section 8.5)
first appends its reset and then applies this ordinary `postTools` boundary, so
queued writes and selected steers land in the new context and follow-ups wait
for the run's final boundary. A terminating tool round uses final behavior
instead. At `final`, the current run's placed
input submissions settle first, unless an `onYield` continuation keeps them open
(below); selected user IDs start one successor generation with those IDs as the
new run's inputs. Writes never trigger generation by
themselves. A final boundary without user triggers leaves the conversation idle,
except for an `onYield` continuation (section 8.3), which applies only when the
boundary selected no user item and no reset.

Only successful run ends apply the final boundary: an answer or `terminate`.
With `afterRun` hooks selected, it applies when the run ends after its
after-run tasks, not with the answer, so whether items queued before the answer
land right after it depends on the conversation's extension selection. Items
queued meanwhile wait as well, steers included: there is no next model request
in the run for them to join. A run whose after-run phase was cut off
`settings.restartLimit` times ends without this boundary, as a failed run does.
Failure, a run task's abort handler, fault, and orphan settle the run's inputs
`unanswered`, unless the run answered already: while it waits for its
after-run tasks its inputs are `done`, and while its `onYield` tasks run
(`yield`) they stay `placed`, and an abort, fault, orphaning, or the restart
limit settles them `done` with that answer. These paths leave the inbox alone (`Conversation.abort()` separately withdraws queued user items); the queued items stay visible in
`pi.inbox` until the next input or queued write runs a boundary, or their withdrawal.

Selected and stale items are removed positionally while retained item order is
preserved. Chord's Astra operation generator must express scattered removals
without carrying retained values; IDs are not substituted for positional inbox
semantics.

## 7. Extensions, hooks, tools, and system prompt

### 7.1 Extensions, registry, and agent resolution

Extension code reaches the Harness through one application-owned registry of
extensions. An extension is a named bundle of tools, prompt sections, hooks,
tool and section wrappers, and task definitions. The registry is process-local,
may outlive a Harness, and is not persisted; durable state stays in
conversations, entries, tasks, and documents. A conversation selects extensions
by name in its `pi.agent` document (section 2.2).

```ts
type DocumentReader = Pick<Session, "snapshot" | "snapshotAsOf">;

type PromptInput<Tool extends ToolRegistration = ToolRegistration> = {
  readonly conversationId: ConversationId;
  /** The request's resolution; `agent.tools` are the tools offered in this request. */
  readonly agent: Agent<Tool>;
  /** Built by `HarnessOptions.env` for this preparation (section 2.2). */
  readonly env: ExecutionEnv | undefined;
  /** Sections already in effect after replaying the active transcript. */
  readonly shown: Readonly<Record<string, string>>;
  /** Committed document reads. */
  readonly read: DocumentReader;
};

type PromptSection<Tool extends ToolRegistration = ToolRegistration> = {
  /** Unique in its extension, never empty; a tagged section's key is its tag, an untagged one's any text. */
  readonly key: string;
  render(input: PromptInput<Tool>, context: Context): string | undefined | Promise<string | undefined>;
  /** Default true: wrap the text as `<key>\n...\n</key>`. */
  readonly tag?: boolean;
};

/** Built by `hook()`; matches tasks by name. */
type HookRegistration = { readonly task: string; readonly handlers: object };

/** Built by `wrapTool()` and `wrapSection()`; targets a tool name or a section key. */
type Wrap<Tool extends ToolRegistration = ToolRegistration> =
  | { readonly kind: "tool"; readonly tool: string; wrap(tool: Tool): Tool }
  | { readonly kind: "section"; readonly section: string; wrap(section: PromptSection<Tool>): PromptSection<Tool> };

interface Extension<Tool extends ToolRegistration = ToolRegistration> {
  readonly name: string;
  readonly tools?: readonly Tool[];
  readonly sections?: readonly PromptSection<Tool>[];
  readonly hooks?: readonly HookRegistration[];
  /** Apply where this extension is selected, in order. */
  readonly wraps?: readonly Wrap<Tool>[];
  /** Resolved by name for every task, whichever conversations select this extension. */
  readonly tasks?: readonly AnyTask[];
}

function defineExtension<Tool extends ToolRegistration = ToolRegistration>(extension: Extension<Tool>): Extension<Tool>;
function section<Tool extends ToolRegistration = ToolRegistration>(
  key: string,
  render: PromptSection<Tool>["render"],
  options?: { readonly tag?: boolean },
): PromptSection<Tool>;
function hook<K extends AnyTask>(task: K, handlers: Partial<HooksOf<K>>): HookRegistration;
function wrapTool<Tool extends ToolRegistration>(tool: Tool, wrapper: (tool: Tool) => Tool): Wrap<Tool>;
function wrapSection<Tool extends ToolRegistration = ToolRegistration>(
  key: string,
  wrapper: (section: PromptSection<Tool>) => PromptSection<Tool>,
): Wrap<Tool>;

interface RegistryReader<Tool extends ToolRegistration = ToolRegistration> {
  /** Immutable view of the whole current registry. */
  snapshot(): RegistrySnapshot<Tool>;
  /** Called synchronously after every publication; wakes the scheduler to reconsider blocked tasks. */
  subscribe(listener: () => void): () => void;
}

interface RegistrySnapshot<Tool extends ToolRegistration = ToolRegistration> {
  installed(): readonly Extension<Tool>[];
  extension(name: string): Extension<Tool> | undefined;
  /** Every installed tool with its extension, in install order. Names may repeat across extensions. */
  tools(): readonly { readonly extension: Extension<Tool>; readonly tool: Tool }[];
  sections(): readonly { readonly extension: Extension<Tool>; readonly section: PromptSection<Tool> }[];
  /** Built-in and installed task definitions. */
  tasks(): readonly AnyTask[];
  task(name: string): AnyTask | undefined;
}

interface Registry<Tool extends ToolRegistration = ToolRegistration> extends RegistryReader<Tool> {
  /** Installs `extension`, or replaces the installed extension with its name in place. Publishes at once. */
  install(extension: Extension<Tool>): void;
  /** Removes the installed extension with `extension.name`, whichever object it is. A later install appends. */
  uninstall(extension: Extension): void;
}

function createRegistry<Tool extends ToolRegistration = ToolRegistration>(): Registry<Tool>;
```

The `Tool` parameter lets an application attach metadata, such as prompt
snippets, to its tools and read it typed in its section renderers. The Harness
only relies on `ToolRegistration`; its own surfaces, such as `runtime.agent()`,
use the default. Metadata fields must be optional: the registry does not check
them, and a default-typed extension may be installed. Pi-ai declarations derived from a tool keep only pi-ai `Tool`
fields (`toToolDeclaration`), so application metadata never enters the
transcript.

```ts
type CodingAgentTool = ToolRegistration & { readonly promptSnippet?: string };
// The renderer sees CodingAgentTool: no cast needed to read promptSnippet.
export const ToolList = defineExtension<CodingAgentTool>({
  name: "tool-list",
  sections: [section("tools", ({ agent }) => agent.tools.map((tool) => `- ${tool.name}: ${tool.promptSnippet ?? tool.description}`).join("\n") || undefined)],
});
const registry = createRegistry<CodingAgentTool>();
```

Rules:

- The built-in tasks of section 8 are always present and are not an extension:
  `tasks()` includes them, and nothing uninstalls or replaces them. Any
  extension registers hooks against them.
- Tool names and section keys are unique within one extension; across
  extensions they may repeat. A section key is never empty; a tagged section's
  key matches `^[a-z][a-z0-9_-]*$` (it becomes the tag), an untagged one's
  (`tag: false`) is any text, such as a file's path. The key `instructions` is
  reserved for the agent's instructions (below).
- Task names are unique across the built-in tasks and every installed
  extension. `install()` validates the registry as it would be after the
  replacement, including the rules above, and throws without publishing
  anything when it is invalid. `defineExtension()` and `section()` check
  nothing.
- Publication is synchronous, invokes no extension callback, and notifies
  subscribers. There is no batch: an extension is the unit of reload, and
  installing it again replaces its tools, sections, hooks, wrappers, and tasks
  in one publication at its install position.
- Extensions, tools, and task definitions are immutable, and wrappers are pure:
  a wrapper returns a new object and never mutates its input.
- An extension or tool object passed as a selection or wrapper target stands
  for its name: `settings.extensions` holding an old `Skills` object resolves to
  the installed `skills` extension.

A snapshot is a plain immutable value; nothing is released. The scheduler takes
one per phase-handler invocation and passes it through the runtime; handlers and
hooks read that snapshot and never take their own. At every normal phase
boundary the scheduler takes a fresh one, and task definitions hand over as in
section 5.4. Different phases may observe different registry states; nothing
requires one run to see a single registry state across its generation and tool
tasks.

```ts
export const ContextFiles = defineExtension({ name: "context-files", sections: [section("agents-md", renderAgentsMd)] });
export const Skills = defineExtension({ name: "skills", sections: [section("skills", renderSkills)] });
export const Coding = defineExtension({
  name: "coding",
  sections: [
    section("preamble", () => "You are an expert coding assistant.", { tag: false }),
    // The environment the host built for this conversation, in the conversation's directory.
    section("cwd", (input) => input.env && `Working directory: ${input.env.cwd}`),
  ],
});
export const Permissions = defineExtension({
  name: "permissions",
  hooks: [hook(ToolTask, { beforeTool: async (call) => (isDangerous(call) ? { block: "Needs approval" } : undefined) })],
});
// A role and a review loop, for conversations that select it.
export const Reviewer = defineExtension({
  name: "reviewer",
  sections: [section("role", () => "You review diffs. Report problems as a list. Never edit files.")],
  hooks: [hook(GenerationTask, { onYield: requestSecondPass })],
});

const registry = createRegistry();
for (const extension of [CodingTools, Coding, ContextFiles, Skills, Permissions, Reviewer]) registry.install(extension);
const harness = await Harness.open(storage, {
  models,
  registry,
  // Reviewer is installed but not selected by default: only conversations that select it get its role and hooks.
  settings: { extensions: [CodingTools, Coding, ContextFiles, Skills, Permissions] },
  env: ({ cwd }) => localEnv(cwd ?? process.cwd()), // cached NodeExecutionEnv per directory
}, context);
// The conversation remembers its model and directory; a restart elsewhere keeps both.
const root = await harness.root(context, { agent: { model: sonnet, cwd: process.cwd() } });
```

The registry does not track which running work still uses a replaced or
uninstalled extension. Work that already started keeps using the code it took,
so an extension that frees resources right after `uninstall()` can make a
still-running call fail with an ordinary error result. Extensions that need
graceful disposal manage their resources' lifetime themselves, for example by
reference counting.

**Resolution.** A conversation's `Agent` is resolved from its stored `pi.agent`
(absent: every field unset), a registry snapshot, and the resolved settings:

```text
extensions  base = settings.extensions ?? every installed extension; in that order
            array: exactly these, in array order; { add, remove }: base, then add appended, minus remove
            duplicates keep their first position; names not installed are skipped
tools       the selected extensions' tools in extension order; a later same-name tool replaces an earlier one in place
            then every selected extension's tool wrappers, in extension order, then in each extension's order
            then the `tools` filter, which yields the enabled tools: an array keeps exactly these names in its order,
            a repeated name at its first position; { remove } drops these names
            `tools`: the enabled tools whose `callers` include "model" (default both), through the `modelTools`
            filter, the same way; `callable`: the enabled tools whose `callers` include "tools"
sections    the selected extensions' sections, same-key replacement in place, then their section wrappers,
            then `instructions` when set
hooks       the selected extensions' hooks for the task's name, in extension order
model       stored, else none: the request fails no_model
thinking    stored, else "off"
cwd         stored, else undefined
compaction  stored, else undefined; readers resolve the policy from it and the settings (section 8.7)
```

A wrapper that throws or returns a tool or section with a different name drops
its target for that resolution: the tool is not offered, and calls to it produce
`tool_unavailable`; the failure is reported through `onReport`. A wrapper that
finds no target does nothing, so `Timing` below may be selected where no `bash`
is. When `instructions` is set, `Agent.sections` ends
with the tagged section `instructions` rendering that text; wrappers do not
apply to it.

A later extension's same-name tool overrides an earlier one for the
conversations that select both, and wrappers apply to whichever tool won:

```ts
export const Timing = defineExtension({
  name: "timing",
  wraps: [wrapTool(bashTool, (tool) => ({
    ...tool,
    execute: async (args, api, context) => {
      const start = Date.now();
      try {
        return await tool.execute(args, api, context);
      } finally {
        metrics.record("bash", Date.now() - start);
      }
    },
  }))],
});
// A bash inside a Python virtualenv for one conversation: it replaces CodingTools' bash in place,
// and Timing, if selected, wraps it.
export const Venv = defineExtension({
  name: "venv",
  tools: [createBashTool({ commandPrefix: "source .venv/bin/activate" })],
});
registry.install(Venv); // installed, but not in the default selection
await conversation.configure({ extensions: { add: [Venv] } }, context);
```

**Who resolves what, and when.** Each reader resolves once per decision:

| reader | resolves | when |
|---|---|---|
| generation `prepare` | agent (tools, sections, model, thinking level), stream options, compaction thresholds for that conversation and model | once per request; model, stream options, and offered tools are fixed in the request checkpoint (section 8.3) |
| every task phase | extension selection for hooks; `runtime.agent()` | at most once per phase handler, at its first hook dispatch or `agent()` call, from that phase's snapshot and the committed `pi.agent`, off the Session line, with the invocation's context; fixed for the rest of the phase |
| tool task | the implementation of an accepted call | at `call` and `execute`: the name among the phase agent's `tools`, the current selection after the tools filter; no such tool, for example one removed after preparation, or a call flagged `unoffered` (section 8.3): `tool_unavailable`. Replay policy on reopen uses the same lookup (section 7.3) |
| generation, when a tool round starts | tool execution mode | once per round (section 8.3) |
| generation, compaction | retry policy | at each attempt's classification |
| generation, on a context overflow | compaction policy for the conversation and the request's model, from that phase's agent | at classification |
| compaction `select` | model, thinking level, stream options, compaction thresholds for that conversation and model | once; the summary request stays pinned across its retries (section 8.7) |
| boundaries and idle admission, on the Session line | queue modes | per boundary (section 6) |
| tool task, `prepare`, `runtime.env()` | environment | at each call (section 2.2) |

Registry installs and settings changes make no commit, so no view changes
(section 9.3). A conversation on the default selection changes when the
settings or the installed extensions change; its next preparation appends the
system delta (section 7.4). A UI showing resolved tools or a resolved model
resolves again through `Conversation.agent()`.

### 7.2 Hooks

A hook is a typed question asked by a task before it commits a decision. Hooks
are declared by task definition and come with an extension, built by
`hook(task, handlers)` (section 7.1). A task asks the hooks of the extensions
its conversation selects. `hook()` is typed by the task token, but dispatch
matches the task's name, so hooks survive a reload of their task; keeping hook
signatures compatible across task versions is the task author's
responsibility. Hooks run in extension order off the line; a crash before the
consuming commit may rerun them. Abort errors always propagate.

`onRunEnd` is the exception: an observer the Harness calls after the commit
that ended a run, with a `RunEndApi`, never rerun and never awaited (section
8.8). The rest of this section is about the hooks a task asks.

| hook | composition | ordinary throw |
|---|---|---|
| `beforeRequest` | replacement chain | report, continue |
| `beforeProviderRequest` | replacement chain | report, continue |
| `afterResponse` | all observers | report, continue |
| `onYield` | first result wins: a continuation or tasks | report, continue |
| `beforeTool` | argument replacement chain; first block or sleep wins | block tool with error text |
| `afterTool` | result replacement chain | report, continue |
| `afterTools` | all run; requested tasks concatenated in extension order | report, continue |
| `afterRun` | all observers; requested tasks concatenated in extension order | report, continue |
| `onRunEnd` | all observers, called by no task after the run's end (section 8.8) | report, continue |
| `beforeCompact` | first decision wins | report, continue |

Hooks use task memos for durable first-writer-wins decisions. There is no public
semantic event channel; current UI status is document state.

```ts
type HookResult<T> = T | undefined | Promise<T | undefined>;

/** What a hook may use: committed reads and the asking task's memos. */
interface HookApi extends DocumentReader {
  readonly taskId: TaskId;
  readonly conversationId: ConversationId;
  /** The current `HarnessOptions.models`, read at each access. */
  readonly models: Models;
  /** As `TaskRuntime.agent()` (section 5.1): the conversation's agent as the asking task's phase resolved it. */
  agent(context: Context): Promise<Agent>;
  memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
  memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
  /** As `TaskRuntime.readSignal()` (section 5.7), in the asking task. */
  readSignal<T>(token: SignalToken<T>, key: string, context: Context): Promise<SignalState<T> | undefined>;
  /** The Harness clock. */
  now(): number;
  /** As `TaskRuntime.entry()` (section 5.1). */
  entry(id: EntryId, context: Context): Promise<EntryRecord | undefined>;
  entry<D extends JsonValue>(token: Entry<D>, id: EntryId, context: Context): Promise<TypedEntry<D> | undefined>;
  /** As `TaskRuntime.entries()` (section 5.1). */
  entries(
    query: Omit<EntryQuery, "conversationId">,
    limit: number,
    cursor: Cursor | undefined,
    context: Context,
  ): Promise<Page<EntryRecord, Cursor>>;
}

interface GenerationHooks {
  /** Before every request attempt, including recovery; the result is used for that request only. */
  beforeRequest(
    request: { readonly messages: readonly Message[] },
    api: HookApi,
    context: Context,
  ): HookResult<{ readonly messages: readonly Message[] }>;
  /** After pi-ai builds the provider request body, before it is sent; replaces the body for that request only. */
  beforeProviderRequest(
    request: { readonly model: Model<Api>; readonly payload: unknown },
    api: HookApi,
    context: Context,
  ): HookResult<{ readonly payload: unknown }>;
  /** Every terminal provider message, before classification. */
  afterResponse(message: AssistantMessage, api: HookApi, context: Context): void | Promise<void>;
  /** A final answer; the first result wins: a continuation now, or tasks that decide whether it stands (section 8.3). */
  onYield(
    answer: AssistantMessage,
    api: HookApi,
    context: Context,
  ): HookResult<
    | { readonly kind: "continue"; readonly continue: UserInput }
    | { readonly kind: "tasks"; readonly tasks: readonly HookTask[] }
  >;
  /** After every tool of the round is terminal; `results` are its result entries in call order. Tasks run before the round ends. */
  afterTools(
    assistant: EntryId,
    results: readonly EntryId[],
    api: HookApi,
    context: Context,
  ): HookResult<{ readonly tasks: readonly HookTask[] }>;
  /** After a run answered: the tasks to run before it ends (section 8.3). */
  afterRun(run: RunSummary, api: HookApi, context: Context): HookResult<{ readonly tasks: readonly HookTask[] }>;
  /** Observe-only: every run's end, once, after the commit that ended it; never awaited (section 8.8). */
  onRunEnd(end: RunEnd, api: RunEndApi, context: Context): void | Promise<void>;
}

/** What an `onYield` task completes with to continue the run. */
type YieldDecision = { readonly continue?: UserInput };
/** What an `afterTools` task completes with to end the run after this round. */
type AfterToolsDecision = { readonly terminate?: true };

/** How a run ended, for `afterRun`. */
type RunSummary = {
  /** A final answer, or a tool round whose every call asked to `terminate`. */
  readonly reason: "answer" | "terminate";
  /** The run's first entry (`pi.live.run.first`, section 8.2), or the answer for a run without one. */
  readonly first: EntryId;
  /** The answer, or the terminating round's tool-calling answer. */
  readonly answer: EntryId;
  /** The run's last entry: the answer; for a `terminate` round its newest result, or the reset of its handoff. */
  readonly last: EntryId;
};

/** How a run ended, for `onRunEnd` (section 8.8). */
type RunEnd =
  /** It answered, and its inputs settled `done`: how, as for `afterRun`. */
  | (RunSummary & {
      readonly kind: "answered";
      /** The generation whose commit ended the run; unique per run end. */
      readonly taskId: TaskId;
      /** Set when the run answered and the tasks it then waited for (`onYield`, `afterRun`) did not finish. */
      readonly cut?: RunCut;
    })
  | {
      /** It ended without an answer; `reason` and `detail` are those of `pi.live.runFailure` (section 8.2). */
      readonly kind: "unanswered";
      readonly reason: RunFailureReason;
      readonly detail?: string;
      readonly taskId: TaskId;
      /** `pi.live.run.first`; absent for a run that has none. */
      readonly first?: EntryId;
      /**
       * The conversation's newest entry when the run ended: what the ending commit appended for the run included,
       * what it placed for a later run not. Absent only in a conversation without entries.
       */
      readonly last?: EntryId;
    };

/** How the after-answer tasks of a run that answered were cut short: aborted, its task faulted or orphaned, or cut off. */
type RunCut = "aborted" | "faulted" | "orphaned" | "restart_limit";

/** What an `onRunEnd` hook may use: committed reads of the run's conversation; no task runs it. */
interface RunEndApi extends DocumentReader {
  readonly conversationId: ConversationId;
  readonly models: Models;
  now(): number;
  entry(id: EntryId, context: Context): Promise<EntryRecord | undefined>;
  entry<D extends JsonValue>(token: Entry<D>, id: EntryId, context: Context): Promise<TypedEntry<D> | undefined>;
  entries(
    query: Omit<EntryQuery, "conversationId">,
    limit: number,
    cursor: Cursor | undefined,
    context: Context,
  ): Promise<Page<EntryRecord, Cursor>>;
}

/** A task a hook asks for, built by `hookTask(task, input)`, which types `input` by the task. */
type HookTask = { readonly task: AnyTask; readonly input: JsonValue };

/** What a `beforeTool` hook sleeps for. */
type GateSleep = { readonly until?: number; readonly signals?: readonly SignalKey<unknown>[] };

/** `parent` is set for a nested call (section 7.3). */
type ToolHookCall = ToolCall & { readonly parent?: { readonly taskId: TaskId; readonly callId: string } };

interface ToolHooks {
  /** Before intent; replaces the arguments, blocks the call with error text, or parks it at its gates (below). */
  beforeTool(
    call: ToolHookCall,
    api: HookApi,
    context: Context,
  ): HookResult<{ readonly arguments?: JsonObject; readonly block?: string; readonly sleep?: GateSleep }>;
  /**
   * Before the result is committed; replaces the result. Runs on every result the tool task writes, also the error
   * results the Harness writes itself (section 8.4), except past the restart limit.
   */
  afterTool(
    call: ToolHookCall,
    result: ToolExecutionResult,
    api: HookApi,
    context: Context,
  ): HookResult<ToolExecutionResult>;
}

interface CompactionHooks {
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
```

`GenerationTask`, `ToolTask`, and `CompactionTask` are the exported built-in task
tokens whose `H` parameters are these interfaces. `runtime.hooks.each(name,
invoke)` calls `invoke` with every handler under `name` among the phase's
resolved hooks: those of the extensions the task's conversation selects, for the
task's name, in extension order (section 7.1). An ordinary throw from
`invoke` is reported through `onReport` and `each` continues with the next
handler; once the invocation is signalled, the error propagates. A task that
composes differently, such as `beforeTool` turning a throw into a block, or stops
after a first decision, does so inside its own `invoke`. Hooks receive the task's
runtime as their `HookApi`; hook memos and the task's own memos share one
namespace, so hook authors prefix their memo names.

Hooks read committed state as it is when they run, off the line, so a hook a
crash reruns may see more. Entries never change and compaction never removes
them (section 8.7): a range bounded by entry IDs, such as an `afterRun` hook's
`entries({ minEntryId: run.first, maxEntryId: run.last })`, reads the same
before and after a compaction and in a rerun. `HookApi` has no `context()`:
the active transcript changes in the middle of a run, when a compaction summary
or a handoff's reset lands, so a hook asking what a run did reads its history
instead. A range also holds entries of others, such as display-only writes,
compaction summaries, and entries of other tasks; hooks filter by `kind`.

Selection decides which behavior a conversation has; the extension's own
document holds that behavior's state:

```ts
const PlanModeDoc = defineDoc<{ enabled: boolean }>({
  kind: "app.plan-mode", version: 1, scope: "conversation", history: "latest", fork: "current",
  initial: () => ({ enabled: false }),
  checkpointWhen: () => false,
});
export const PlanMode = defineExtension({
  name: "plan-mode",
  hooks: [hook(ToolTask, {
    // An absent document means plan mode is off.
    beforeTool: async (call, api, context) =>
      (await api.snapshot(PlanModeDoc, api.conversationId, context))?.enabled && writes(call)
        ? { block: "Plan mode: read-only" }
        : undefined,
  })],
});
// PlanMode is in the default selection; /plan toggles this conversation's state.
await root.commit(async (tx) => {
  (await tx.doc(PlanModeDoc, root.id)).enabled = true;
}, context);
```

An `afterRun` hook starts durable work at the end of a run, without a tool
call, and the run waits for it (section 8.3). Here the project's tests run after
every run that edited files, and a failure starts a fix run:

```ts
const RunTests = defineTask<{ command: string }, { phase: "run" }, string>({
  name: "app.run-tests", version: 1,
  initial: () => ({ phase: "run" }),
  phases: {
    run: async (task, runtime, context) => {
      // The app's helper over `ExecutionEnv.exec()`: { passed: boolean; output: string }. A rerun after a crash runs it again.
      const result = await runTests(await runtime.env(context), task.input.command, context);
      const handle = (await runtime.conversation(runtime.conversationId, context))!;
      await runtime.commit(async (tx) => {
        // Admitted in this commit, before its table writes; placed when the run ends, in queue order with other input.
        if (!result.passed) {
          await handle.admit(tx, { type: "input", content: `Tests failed:\n${result.output}`, whenBusy: "followUp" });
        }
        await tx.appendEntry(runtime.conversationId, { kind: "app.tests", data: { passed: result.passed } });
        return { status: "terminal", outcome: { status: "completed", result: result.output } };
      }, context);
    },
  },
  abort: async (_task, runtime, context) =>
    runtime.commit(() => ({ status: "terminal", outcome: { status: "aborted" } }), context),
});
export const TestsAfterEdits = defineExtension({
  name: "tests-after-edits",
  tasks: [RunTests],
  hooks: [hook(GenerationTask, {
    afterRun: async (run, api, context) => {
      const range = { minEntryId: run.first, maxEntryId: run.last, order: "ascending" } as const;
      const { items } = await api.entries(range, 1000, undefined, context);
      const edited = items.some((entry) => {
        const message = entry.model?.[0];
        return ToolResultEntry.is(entry) && message?.role === "toolResult" && ["edit", "write"].includes(message.toolName);
      });
      return edited ? { tasks: [hookTask(RunTests, { command: "npm test" })] } : undefined;
    },
  })],
});
```

A fix run starts another run, which asks `afterRun` again, with a fresh turn
budget (`AgentState.maxTurns`); the extension caps such a loop itself, for
example with a counter in its own document.

`afterTools` and `onYield` hooks may return tasks too, built with `hookTask()`
and checked like `afterRun`'s (section 8.3). An `afterTools` task runs before
the round ends and may end the run with `{ terminate: true }`
(`AfterToolsDecision`) or answer it with a steer in its terminal commit. An
`onYield` task decides whether the answer stands while the run's inputs are
still open, so `Submission.wait()`, `notify`, and every caller see only an
answer that passed it, and may send the agent back to work with
`{ continue }` (`YieldDecision`). `afterRun` tasks act on an answer that
stands: they run after the inputs settled, and start only new work. A review
is therefore an `onYield` task; delivering the answer to a chat or a
notification is `afterRun` work. Hooks never park the generation: its hooks sit
in the middle of its phases, where a rerun would repeat a model request.

**Gates.** Only `beforeTool` parks its task, because the tool task's `call`
phase is before intent and reruns whole on every wake. The chain is the one
above: argument replacements in extension order, and the first `block` or
`sleep` stops it. A `sleep` commits the tool task `sleeping` at checkpoint
`{ phase: "call" }`, its slot `sleeping`. Every wake before intent runs the
whole phase again from the top: resolve, repair, validate, every `beforeTool`
in extension order, validate again. A hook that waited reads its key with
`api.readSignal()` (a value, expired, or nothing yet) and passes, blocks, or
sleeps on a new key. The call executes only when a whole pass ends without a
block or sleep; once intent is committed, `beforeTool` never runs again. The
sleep rules of sections 5.6 and 5.7 apply; a sleep that breaks one ends the
call with an `invalid_park` error result through the `afterTool` chain, and
the tool task completes, as for a block.

The gates installed now decide, so a call parked at its gates is woken, with
no `wake`, when a registry publication occurs while it sleeps, when its sleep
commits under a snapshot the registry has since replaced, and at the first
scheduling pass after open. When its `until` has already passed, such a wake
takes the deadline path instead (`expired`, section 5.6), so a gate that sleeps
with a deadline fixes it once, for example in a memo:

```ts
const Approval = defineSignal({ name: "approvals.decision", version: 1, schema: obj({ allow: bool() }) });
const DAY = 24 * 60 * 60 * 1000;

export const Approvals = defineExtension({
  name: "approvals",
  hooks: [hook(ToolTask, {
    beforeTool: async (call, api, context) => {
      if (call.name !== "bash" || !isRisky(call.arguments)) return undefined;
      const key = canonicalDigest(call.arguments); // other arguments, another question
      const state = await api.readSignal(Approval, key, context);
      // One deadline per question, fixed at the first pass: later passes (wakes, registry changes) keep it.
      const until = await api.memo(`approvals.until.${key}`, api.now() + DAY, context);
      if (state === undefined) return { sleep: { signals: [Approval.key(key)], until } };
      if (state.kind === "expired") return { block: "No approval within a day" };
      return state.value.allow ? undefined : { block: "Not approved" };
    },
  })],
});
```

Whatever shows the question keeps its own record and calls `harness.signal()`
with the task ID from the call's slot. An approval binds to the arguments it
saw: a later `beforeTool` that replaces them can make a call run with arguments
nobody approved. Ordering argument changes before approvals, merging several
gates' answers, and similar policies are the host's composition of extensions.

Hooks get no `commit`: a hook answers a question, and the asking task commits
the decision. A hook that writes elsewhere performs an external effect: it is
not atomic with the task's commit and reruns with the phase, on every wake
before intent and after a crash, so it is idempotent by a key derived from the
task, and what it reserves is released from the call's outcome, which
`afterTool` sees on every result (section 8.4).

### 7.3 Tools

```ts
type ToolControl = {
  readonly addTools?: readonly string[];
  readonly terminate?: true;
  readonly handoff?: string;
};

/** Remark about a call for the model and the UI; never part of the tool's data. */
type ToolDiagnostic = {
  readonly severity: "info" | "warn" | "error";
  readonly message: string;
  readonly code?: string;
};

/** Three channels: `output` for the model, `structuredOutput` for programs that call the tool, `details` for UIs. */
type ToolExecutionResult<TDetails extends JsonValue = JsonValue> = {
  readonly output?: ToolResultMessage["content"];
  readonly structuredOutput?: JsonValue;
  readonly isError?: boolean;
  readonly details?: TDetails;
  readonly diagnostics?: readonly ToolDiagnostic[];
  /** Spend of the execution itself, such as a model call; stored on the result and in `pi.usage.tools`. */
  readonly usage?: Usage;
  readonly control?: ToolControl;
  /** A result is no park: only parks have a `kind`. */
  readonly kind?: never;
};

/** What `execute()` returns instead of a result to park the call; it carries no result field. */
type ToolPark<C extends JsonValue = JsonValue> =
  | {
      readonly kind: "sleep";
      readonly checkpoint?: C;
      readonly until?: number;
      readonly signals?: readonly SignalKey<unknown>[];
    }
  | { readonly kind: "wait"; readonly checkpoint?: C; readonly on: readonly TaskId[]; readonly policy: JoinPolicy };

interface ConversationHandle {
  readonly id: ConversationId;
  /** Any submission, as `Conversation.submit()` takes: a task may also continue a conversation it owns. */
  submit(submission: SubmissionDraft, context: Context): Promise<Submission>;
  /**
   * Inside the invocation's commit (`runtime.commit()`, a tool's `api.commit()`), as `Conversation.admit(tx, ...)`;
   * appended entries carry the task's `byTaskId`. Rejects once the invocation is aborted or ended.
   */
  admit(tx: Tx, submission: SubmissionDraft): Promise<SubmissionId>;
  abort(context: Context): Promise<ConversationAbortResult>;
  waitForIdle(context: Context): Promise<void>;
}

interface ToolExecutionApi<TDetails extends JsonValue = JsonValue, C extends JsonValue = JsonValue>
  extends DocumentObserver, DocumentReader {
  readonly taskId: TaskId;
  readonly conversationId: ConversationId;
  readonly callId: string;
  /** Who made the call: the model, or another tool through `executeTool()`. */
  readonly caller: "model" | "tools";
  /** Why this run started after a park; undefined on a fresh call and in `cancel`. */
  readonly wake: WakeReason | undefined;
  /** What the call last parked with; undefined on a fresh call or after a park without one. */
  readonly checkpoint: C | undefined;
  /** The tool task's phase snapshot. */
  readonly registry: RegistrySnapshot;
  /** The calling conversation's agent, as the tool task's phase resolved it. */
  agent(context: Context): Promise<Agent>;
  /** `HarnessOptions.models`: the catalog, credentials, and request transforms generation uses. */
  /** The current `HarnessOptions.models`, read at each access. */
  readonly models: Models;
  /** Built by `HarnessOptions.env` for this call. */
  readonly env: ExecutionEnv | undefined;
  /** The Harness clock, for times a rerun after a restart compares against. */
  now(): number;
  output(chunk: string | Uint8Array): void;
  /** The output retained so far, as the model will see it, and whether earlier output was dropped. */
  retainedOutput(): { readonly text: string; readonly truncated: boolean };
  diagnostic(diagnostic: ToolDiagnostic): void;
  details(value: TDetails, context: Context): Promise<void>;
  /** A commit of the call's task; `options` may defer storing it (section 4.1). */
  commit<T>(change: (tx: Tx) => T | Promise<T>, context: Context, options?: CommitOptions): Promise<T>;
  memo<T extends JsonValue>(name: string, context: Context): Promise<T | undefined>;
  memo<T extends JsonValue>(name: string, candidate: T, context: Context): Promise<T>;
  /** As `TaskRuntime.readSignal()` (section 5.7), in the call's task. */
  readSignal<T>(token: SignalToken<T>, key: string, context: Context): Promise<SignalState<T> | undefined>;
  /** With `key`, a later call with the same key returns the task created under it (below). */
  createTask<I, S extends { phase: string }, R, H extends object>(
    task: Task<I, S, R, H>,
    input: I,
    options: Omit<TaskOptions, "conversationId"> & { readonly key?: string },
    context: Context,
  ): Promise<TaskId<R>>;
  getTask<R>(id: TaskId<R>, context: Context): Promise<TaskRecord<JsonValue, JsonValue, R> | undefined>;
  waitForTask<R>(id: TaskId<R>, context: Context): Promise<SettledTask<R>>;
  conversation(id: ConversationId, context: Context): Promise<ConversationHandle | undefined>;
  /** Run another tool as a nested call of this one (below) and wait for its result. */
  executeTool(
    name: string,
    args: JsonObject,
    context: Context,
    options?: { readonly key?: string; readonly progress?: boolean; readonly wait?: true },
  ): Promise<NestedToolExecutionResult>;
  /** Start or find the nested call and return a handle at once. */
  executeTool(
    name: string,
    args: JsonObject,
    context: Context,
    options: { readonly key?: string; readonly progress?: boolean; readonly wait: false },
  ): Promise<NestedToolCall>;
}

type NestedToolCall = {
  /** The nested call's tool task, for a park's `wait.on`. */
  readonly taskId: TaskId;
  /** The stored result once the nested call is terminal; otherwise waits for it. */
  result(context: Context): Promise<NestedToolExecutionResult>;
};

/** A nested call's result, for programs: no output for the model, and `control` does not apply. */
type NestedToolExecutionResult = {
  /** The nested call's tool task. */
  readonly taskId: TaskId;
  /** The tool's own value: a schema tool's validated `structuredOutput` (absent on an error result without one, whose text is then a `tool_error` diagnostic); a schema-less tool's bounded output, collapsed (below). */
  readonly structuredOutput?: JsonValue;
  readonly isError: boolean;
  readonly details?: JsonValue;
  readonly diagnostics: readonly ToolDiagnostic[];
  readonly usage?: Usage;
  readonly durationMs?: number;
  /** What the call acted on: its tool's `subject()` of its recorded final arguments, for callers that list calls (below). */
  readonly subject?: JsonObject;
};

type ToolRegistration<
  TParameters extends object = object,
  TDetails extends JsonValue = JsonValue,
  C extends JsonValue = JsonValue,
> = Tool<TParameters> & {
  readonly replay?: "safe" | "unsafe";
  readonly executionMode?: ToolExecutionMode;
  /** Pure repair of commonly malformed arguments; runs before validation, which still checks its result. */
  prepareArguments?(args: unknown): Static<TParameters>;
  /** Schema of `structuredOutput`; omitted, programs get the bounded output, collapsed (section 7.3). */
  readonly structuredOutputSchema?: object;
  /** What a call acts on, for a caller listing its nested calls: a small object from its final arguments (below). */
  subject?(args: Static<TParameters>): JsonObject;
  /** Who may call the tool; default both. */
  readonly callers?: readonly ("model" | "tools")[];
  readonly outputLimits?: {
    readonly maxBytes?: number;
    readonly maxLines?: number;
    readonly retain?: "head" | "tail";
  };
  /** A result, or a park: the call runs `execute()` again once woken. */
  execute(
    args: Static<TParameters>,
    api: ToolExecutionApi<TDetails, C>,
    context: Context,
  ): Promise<ToolExecutionResult<TDetails> | ToolPark<C>>;
  /** Clean up the external work of a call that parked while no code of the tool runs (section 8.4). */
  cancel?(args: Static<TParameters>, api: ToolExecutionApi<TDetails, C>, context: Context): Promise<void>;
};

/** Identity function that infers `TParameters` from `parameters`, `TDetails` from the reported details; `C` types parks. */
function defineTool<TParameters extends object, TDetails extends JsonValue = JsonValue, C extends JsonValue = JsonValue>(
  tool: ToolRegistration<TParameters, TDetails, C>,
): ToolRegistration<TParameters, TDetails, C>;
```

`execute()` receives `args` typed by `parameters`: the Harness validates the
call's arguments against that schema before it runs. `defineTool()` makes an
inline tool literal infer its types, as in `tools: [defineTool({ ... })]`.
`execute` is a method, so differently typed tools share one `tools` array.

Omitted `replay` is `unsafe`. Omitted `outputLimits` are 50 KiB, 2,000 lines,
and `retain: "head"`. Omitted `executionMode` follows the settings'
`toolExecution`; one `sequential` call makes its whole round sequential
(section 8.3).

A running tool calls another tool with `api.executeTool()`, as a codemode
script or an MCP bridge does. The nested call is its own `pi.tool` task, owned
by the calling tool's task, so it has its own task ID for idempotence and
ownership, runs the whole tool pipeline (section 8.4) including the `ToolTask`
hooks, which see `call.parent`, and reports progress in `pi.live.nestedTools`
(section 8.2). Its result returns to the caller as a `NestedToolExecutionResult` and
never enters the transcript; the model sees only what the caller puts in its
own result. Its tool resolves among the agent's `callable` tools: the enabled
tools whose `callers` include `tools` (section 7.1). A call that is
unavailable, invalid, blocked, throws, is interrupted, or is aborted returns
an `isError` result; a nested task the scheduler faulted or orphaned returns a
synthesized one.

The nested call's key names it within its caller; the nested call ID is
`<callId>/<key>`. By default the key is the call's position among the
invocation's nested calls, `1`, `2`, ... An explicit `key` must be non-empty,
without `/`, not `__proto__`, and not a positive integer, so call IDs never
collide. After a wake (`api.wake` set) the same position may mean another call,
so a key is required there. One commit creates the nested task, its slot, and its member of
`NestedCallDoc` (`pi.tool.nested-call`), a task-scoped document family of the
caller keyed by the call's key, holding `{ kind: "nested", taskId }` (a member
without `kind` is a nested call's); it retires with the caller. One document per call, so admitting a call rewrites no other call's. A caller that is not replay-safe creates its nested
calls, and the child tasks it creates through `api.createTask()` unless the
options say otherwise, with `abandonOnRestart` (section 5.4): it is never
recovered when a restart cuts off its execution, so neither are they. A
replay-unsafe call parked or not started yet when the restart came wakes as
usual and keeps them (section 5.4's owner rule). With `progress: false`, a nested call
commits only its status to its slot, no running output, details, or
diagnostics; its result still carries its details and diagnostics, and a
schema-less tool's output as `structuredOutput`, but an interrupted or aborted
call, whose result is built from its slot, then has none of them. Programs
never get the partial output of an interrupted or aborted call. Nothing bounds how
deeply calls nest; `callers` keeps a tool from being called by tools at all.

**Subjects.** A caller that lists its nested calls, as code mode does in its
result's `details`, keeps each call's arguments only cut for display (code mode:
200 characters of their JSON), so a call whose arguments start with a long
value (`write`'s content before its path) loses what it acted on; and even whole,
the listed arguments are the request, which `prepareArguments` and `beforeTool`
may change. A tool says what such a list should keep by declaring
`subject(args)`: a small object from the call's recorded final arguments (after
`prepareArguments`, validation, and `beforeTool`, as the intent stores them,
whatever `execute` or `cancel` later does to the object it gets; a park of such
a tool stores that copy, so the woken run gets it too), such as the path a file
tool acts on; `write` and `edit` declare `{ path }`. For a call that completed
without error it also gets the call's outcome, `subject(args, outcome)` with
`outcome` its result's `structuredOutput` and `details` (`ToolOutcome`), so a
subject can name what the call made, which no argument names (a terminal it
opened); any other ending gets none and keeps the recorded intent alone. It must be pure
and fast. It is called outside the result commit when a nested call that reached
intent settles, whatever its ending (done, an error result, a throw, an invalid
park, interrupted, cut off `restartLimit` times, aborted while running or
parked), once per settling attempt: an abort that wins before the result commit,
or a crash between the call and the commit, settles again and calls it again.
Only the committed result keeps a value, as the nested result's `subject`,
stored with it and kept whole, and a stored result is never computed again (a
keyed replay reads it). A call that never reached intent (unavailable, invalid,
blocked, aborted at its gate) has none, and neither does a model-issued call,
whose arguments its assistant entry keeps whole; none is computed when the tool
no longer resolves or on an attempt that skips the hooks (past `restartLimit`,
the last abort attempt), and a result synthesized for a faulted or orphaned task
has none. Its compact JSON may have at most 1,024 characters (characters, not
bytes): every listed call of a script keeps its subject whole and a script's
calls are not bounded in number, so each stays small, with room for a long file
path (1,024 is macOS's `PATH_MAX`) and its JSON quoting. A longer subject, a
value that is not strict JSON, or a throw is dropped, never cut (a cut would not
be JSON): the nested result gets a `warn` diagnostic `subject_dropped` saying
why, and the Harness reports the tool's bug as an `extension_error` naming the
tool's extension (section 10.1), as it does a tool's invalid
`structuredOutput`. A stored result written before
subjects existed has none; readers treat it as absent.

The nested call's result does not go into its receipt, which stays
`{ kind: "nested" }`. Its terminal commit writes the result as `result` into
its `NestedCallDoc` member and sets its
slot's `summary` (`isError`, `durationMs`, `usage`, bounded error text). The
stored result is exactly what `executeTool()` returns: it keeps no `output`,
which only the model reads, so each result, an image or a `bash` output, is stored
once. The caller is
never terminal before its owned nested calls, so the write always finds its
documents open; a member that names another task throws. The
caller reads the result after the wait, and every nested result is gone from
storage once its caller is terminal. A nested call the scheduler faulted or
orphaned has no stored result; the caller gets a synthesized `isError` one.

A later `executeTool()` with a used key, from the same invocation or from a
replay-safe rerun after recovery that calls in the same order or passes the
same `key`, waits for that task again, finished or still running, instead of
creating another; a different tool name or arguments that
are not structurally equal throws. So a replay-safe caller admits each nested
call once and reuses its committed result. This is not exactly-once execution:
a nested call interrupted by a crash before its result commits follows its own
replay policy, rerunning when safe and returning `interrupted` otherwise, so a
replay-safe tool with external effects still needs its own idempotency. Nested calls start when
made, whatever their `executionMode`; the caller decides what runs at once by
what it awaits. A nested result's `usage` is counted under its tool when it
settles (section 8.6); a caller that passes it on in its own result counts it
again.

Before a caller settles, by any path, it lets nested call admissions its
invocation started commit, then aborts every live nested call it owns, found
with `runtime.ownedTasks()`, so also one an earlier attempt made and a rerun
never made again, with `runtime.abortOwned()`, all at once, and waits for them, so they settle into
their slots before the caller's settlement removes them. `executeTool()` throws
once `execute()` has returned, and rejects when the caller is aborted or the
Harness closes; cancelling its `context` stops only the wait. An abort that
arrives during this cleanup still aborts the caller, whose finished result is
then replaced by the `aborted` one. The caller's result message lists none
of its nested calls (no pi-ai `nestedCalls`): their task records keep every
call and its arguments, and a tool that wants a list in its result, as code
mode does, writes one into its own `details`. A crash between the
caller's return and its result commit leaves it in `execute`: a replay-safe
caller runs again and finds its nested calls by key; any other caller settles
`interrupted`, and its nested calls were abandoned before they could run.

`executeTool()` with `wait: false` starts or finds the nested call under the
same key rules and returns a `NestedToolCall` at once; its `result()` waits for
the stored result. A keyed `createTask()` records its task in the same
`NestedCallDoc` member map, as `{ kind: "task", taskId }`, in the creating
commit, with the same key validation: a later call with the key, in the same
run, a rerun, or a run after a wake, returns that task; another task kind,
other input, or a key a nested call uses throws, and the other way round. An
unkeyed `createTask()` creates a task as before, and throws after a wake.

**Parking.** A tool parks by returning a `ToolPark` instead of a result:
`sleep` for a deadline, signals (section 5.7), or both; `wait` for tasks the
call's task owns, such as its nested calls and keyed children. The call then
holds no invocation and is not active in `wake()`. Once woken, `execute()`
runs again with the same arguments, `api.wake` saying why, and `api.checkpoint`
set to the park's `checkpoint`; on a fresh call both are `undefined`. Each run
starts with empty running output and adds to the details and diagnostics
earlier runs left. A park that breaks a rule (both `sleep` and `wait`, a result
field beside either, the sleep rules of sections 5.6 and 5.7, `on` naming a
task the call's task does not own, a wait cycle) becomes an error result with
code `invalid_park` through the `afterTool` chain, and the task ends `failed`
like a throw. Parking closes the call's nested-call admission and lets
admitted commits land, as before a caller settles, but does not abort the
call's live nested calls: parking is not settling. Neither `beforeTool` nor
`afterTool` sees a park; section 8.4 gives the tool task's phases. A
replay-unsafe tool may park: a restart while it is parked interrupts nothing,
and its children are kept (section 5.4).

A tool awaiting `executeTool()` with `wait: true` holds its invocation for as
long as the nested call takes, also while that call is parked. Only a tool
that parks on its handles lets the Session go idle, as code mode does for a
script waiting on parked calls (section 7.6):

```ts
type ResearchCheckpoint = { done: TaskId[] };
const ResearchParameters = obj({ x: str(), y: str() });

const research = defineTool<typeof ResearchParameters, JsonValue, ResearchCheckpoint>({
  name: "research_both",
  description: "Research two topics in parallel",
  parameters: ResearchParameters,
  replay: "safe",
  async execute({ x, y }, api, context) {
    const a = await api.executeTool("research", { topic: x }, context, { key: "a", wait: false });
    const b = await api.executeTool("research", { topic: y }, context, { key: "b", wait: false });
    const done = new Set(api.checkpoint?.done ?? []);
    if (api.wake?.reason === "tasks") for (const id of api.wake.ended) done.add(id);
    const open = [a, b].filter((call) => !done.has(call.taskId));
    if (open.length > 0) return { kind: "wait", checkpoint: { done: [...done] }, on: open.map((call) => call.taskId), policy: "any" };
    const [ra, rb] = await Promise.all([a.result(context), b.result(context)]);
    return { output: [{ type: "text", text: `${String(ra.structuredOutput)}\n${String(rb.structuredOutput)}` }] };
  },
});
```

`cancel` cleans up the external work of a call that parked while no code of
the tool runs: the abort handler runs it for a call parked, or woken and cut
off before it parked again, and recovery runs it before an `interrupted`
result of a woken run (section 8.4). In `cancel`, `api.wake` is undefined,
`api.checkpoint` is the last park's, and `executeTool()` and `createTask()`
throw. It may run more than once (after the tool's own abort handling, on
every abort attempt), so it is idempotent; a throw is reported, and the call
still ends. It does not run for a call parked at its gates, which ran no tool
code, nor for a first run cut off before it parked: that work is found only
through the tool's own idempotency key, memoized before the external call.

```ts
const HOUR = 60 * 60 * 1000;
const CiResult = defineSignal({
  name: "app.ci-result",
  version: 1,
  schema: obj({ status: oneOf(["passed", "failed"]), logUrl: str() }),
});
const CiParameters = obj({ ref: str() });

const runCi = defineTool<typeof CiParameters, JsonValue, { buildId: string }>({
  name: "run_ci",
  description: "Run CI on a git ref and report the result",
  parameters: CiParameters,
  replay: "safe",
  async execute({ ref }, api, context) {
    // The result, the deadline's expiry, or nothing yet (a fresh call).
    const state = await api.readSignal(CiResult, "done", context);
    if (state?.kind === "value") {
      const { status, logUrl } = state.value;
      return { output: [{ type: "text", text: `CI ${status}: ${logUrl}` }], isError: status !== "passed" };
    }
    if (state !== undefined) {
      return { output: [{ type: "text", text: `CI build ${api.checkpoint?.buildId} never reported` }], isError: true };
    }
    // The tool's own idempotency key with CI, stable across reruns (memos are first-writer-wins).
    const runId = await api.memo("ci.run", crypto.randomUUID(), context);
    // Registered before triggering, so a fast webhook already finds this task.
    await webhooks.expect(runId, api.taskId, CiResult, "done", context);
    const build = await ci.trigger({ ref, correlationId: runId, idempotencyKey: runId }, context);
    return { kind: "sleep", checkpoint: { buildId: build.id }, signals: [CiResult.key("done")], until: api.now() + 2 * HOUR };
  },
  async cancel(_args, api, context) {
    if (api.checkpoint !== undefined) await ci.cancel(api.checkpoint.buildId, context);
    else await ci.cancelByKey((await api.memo<string>("ci.run", context))!, context);
  },
});
```

Here `webhooks` is the host's durable registry ("when the webhook for `match`
arrives, signal this key to this task") and `ci` the CI service's client.

Programs that call a tool get its `structuredOutput`. A tool that declares
`structuredOutputSchema` must return a `structuredOutput` matching it, except
on an error result, where it may omit it; the Harness validates it after the
`afterTool` chain, like arguments. A tool without a schema must not return one;
programs get its bounded output, the content the model sees without the
rendered diagnostics, for a success and for an error alike: one text item as
its string, one image as its `ImageContent`, no items as `""`, and anything
else as the content list. `structuredOutput` is always the tool's own value,
never text the Harness makes: a schema tool's error result keeps the value it
returned, and one without gives programs no `structuredOutput`; the text of its
output becomes a `tool_error` diagnostic of the nested result instead, unless an
error diagnostic already says what went wrong, so programs get it, for example
`"permission denied: /etc"`. A thrown error's message is in its `tool_error`
diagnostic too. So a hook that redacts a schema-less tool's output redacts
what programs get. An
error result the Harness writes itself (unavailable, invalid arguments,
blocked, interrupted, aborted, abandoned, ended at the restart limit, or a
scheduler fault) has no
`structuredOutput`; its diagnostics say what went wrong. When an `afterTool`
hook turns such a result into a success, programs get its bounded output for a
schema-less tool, or one that did not resolve, and no value for a schema tool;
the hook's own `structuredOutput` is dropped. A thrown error
becomes a `tool_error` diagnostic with its message. A nested call whose result breaks this gets an error result
with an `invalid_structured_output` diagnostic, without the broken value: a
schema tool's then has no `structuredOutput`, a schema-less tool's its output;
a model-issued call, whose `structuredOutput` the model never sees, only loses
it, and the break is reported through `HarnessOptions.onReport`. `structuredOutput` has no size bound;
keeping it small is the tool's job, as `bash` bounds its value and
gives the spill path. No program reads the value of a model's call, so a tool can
check `api.caller` before costly work for it. A model-issued call's result entry
does not store it, and the Harness does not build a schema-less one for it; a
nested call's result does, until its caller settles. A
tool that returns the text it streamed in its `structuredOutput` reads it with
`api.retainedOutput()`, the bounded text the model sees when the result omits
`output`.

`callers` says who may call a tool: the model, other tools through
`executeTool()`, or both (the default). A code mode tool is `["model"]`, so
scripts cannot start scripts; tools behind code mode, such as MCP tools, can be
`["tools"]`, so the model is never offered them. A conversation's `modelTools`
narrows which of its model-callable tools the model is offered, for example
only the code mode tool, while the others stay callable by tools. Neither can
widen what `tools` enables.

A `deferred` tool is not offered to the model until it is loaded: `modelTools`
must name it, in its array or its `add`. Other tools can call it any time. A
tool loads deferred tools with `control.addTools`, which writes their names to
`modelTools` (section 8.5); since `pi.agent` is rewindable and forks as of the
fork's entry, loaded tools are per branch, and a baseline after a head marker
declares them, built from the resolved tools. Loaded tools follow the other
tools in load order, so a load appends declarations to the transcript and the
cached prefix holds. `@earendil-works/pi-durable/tool-search` provides the
coding agent's `tool_search` (`createToolSearchExtension()`): it ranks
`Agent.deferred` with the coding agent's tool ranking and loads the matches.
The ranking is BM25 over the tools' descriptions and parameter names and
descriptions, with the name as a separate field: a tool matching more of the
query's terms ranks above one matching fewer, a query term in the name
outweighs any number of mentions in the description, a tool whose whole name
after its last `__` is in the query gets a large bonus, and a query that is
exactly a tool's name ranks it first. Code mode's `searchTools()` ranks the
same way, with each tool's namespace text as a further, low-weight field. The `codemode` section does not
list deferred tools; scripts find them with `searchTools()`.

Tools reach files and processes only through `api.env`, never through an
environment captured when the tool was built. The tool task builds it for each
call with `HarnessOptions.env` from the conversation's ID and `cwd` (section
2.2), so a conversation's directory or sandbox needs no wrapper. A throw from
`env` becomes an ordinary error result of the call. A rerun after recovery gets
the conversation's environment at that time. `api` is a plain object so
wrappers can spread it. A tool that needs an environment and receives none
throws, which produces an ordinary error result.

A running tool reports output and details to the UI, mirroring the two halves of
its final result, plus diagnostics (below):

- `output(chunk)` appends running text output, like stdout. If `execute()` omits
  `output`, the final retained output becomes one text content item; no output
  becomes an empty content list. Retained output is an exact slice of whole lines
  of the stream (the first lines for `head`, the last for `tail`), trailing
  newline included; a single line longer than `maxBytes` is cut at the byte limit
  on a character boundary. Control characters other than tab and newline are
  removed from the retained text; accepting a chunk does no per-chunk sanitizing.
- `details(value)` replaces the running details with a complete JSON value; it
  does not merge keys. If `execute()` omits `details`, the last value becomes the
  final `details`, so a renderer handles one details shape from the first
  update through the final result.

Neither is sent to the model while the tool runs. `output()` synchronously
accepts UTF-8 output into that invocation-owned bounded buffer and throws after
invocation end. Throttled commits publish the retained output, dropped
byte/line counts, and the current details and diagnostics in its `pi.live.tools`
slot. The throttle is adaptive, like the environment's shell output capture: the
first change after an idle period commits at once; each commit then delays the
next by at least `settings.progress.outputIntervalMs` (default 100 ms) and by
its written size at 100 KiB/s, so a large rewrite buys a proportionally longer
pause. Changes made during the delay
coalesce into the next commit. The throttle is Harness policy, not part of
`outputLimits`, which only bounds what is retained. Explicit
text in explicit result content is bounded by the same limits before transcript
persistence; non-text content is retained as declared by its pi-ai type. When
bounding drops text, the Harness adds a `warn` diagnostic with code `truncated`
stating the dropped lines and bytes.

Diagnostics are a channel, not text. Remarks about a call, such as truncated
output, a spill path, a corrected path, a file changed on disk, or a capped
search, go through `api.diagnostic()` or `ToolExecutionResult.diagnostics`,
never into the content the model reads as the tool's data. The Harness adds the
ones it owns, and a tool adds only what it alone knows. Every diagnostic is
model-visible; information only for UIs belongs in `details`. `diagnostic()`
synchronously records the diagnostic in the tool's slot with the next throttled
commit and throws after invocation end. At settlement the result's diagnostics
are those recorded through `api`, then those in the result, then the Harness's.
When there are any, the result content ends with one text item:

```text
<harness>
[warn] output truncated: 51,204 lines, 2,301,112 bytes dropped
</harness>
```

with one `[severity] message` line per diagnostic, and the `pi.tool-result`
entry stores the structured list, possibly empty, as `data: { diagnostics }`
(section 8.1). The
stored message is exactly what the model saw, while UIs and code read the list.
A `warn` diagnostic does not set `isError`.

`output()` never spills complete output to a file because spilling requires a
filesystem, which may be remote or unavailable. A tool that must preserve
complete output spills through the `ExecutionEnv` or `FileSystem` it was given,
and reports the resulting path in a diagnostic, and in its details when a
renderer needs it. The environment's shell streams raw output chunks and spills
the complete output to a file once it crosses byte or line thresholds; it keeps
no bounded view of its own, so `output()` is the one place output is bounded,
sanitized, and throttled. The `bash` tool pipes those chunks into `output()`,
reports the spill path as a diagnostic, returns `structuredOutput: { output,
truncated, fullOutputPath?, exitCode }`, answers a
nonzero exit with an error result carrying an `exit_code` diagnostic, and
throws on a timeout; either error result still carries the retained output and
diagnostics.

The limits on what the model reads would silently corrupt a value a program
computes with: base64 cut to its last 50 KB has lost the file's header. So when
the retained tail dropped something and another tool made the call,
`structuredOutput.output` comes from the spill file, sanitized like the retained
output: whole up to 1 MiB (or the tool's `maxBytes`, when higher), else the first
and last half of that around `[... N bytes omitted ...]`; the bytes are the
file's, before decoding and sanitizing. `truncated` says whether
that value omits something, which the Harness's `truncated` diagnostic, about the
retained output, does not. Only this value grows: the model's output and the
progress commits keep the tool's limits. The retained tail stands when the model
made the call, when the file cannot be read in full, and when `outputWindow` is
`undefined` (below): the file holds the text before a wrapper's transform.

An environment that moves output over a slow link, such as one on another host,
need not move all of it. `api.outputWindow` names the tail a tail-retaining
call keeps and the pace of its progress commits; the `bash` tool passes it as
`ShellExecOptions.window`. The environment may then omit output and report
the omission as `info.skipped` on the chunk that follows: the decoded byte
count, the newline count, and whether the omitted text ended with a newline.
It may omit only output followed by more than the window, by at least one byte
or one line, and delivers all of that following output in the same chunk, so
the omitted text can never be part of the kept tail and no progress commit sees
a gap. `output(chunk, skipped)` adds the omission to the dropped counts, so
the retained tail, the dropped counts, and the `truncated` diagnostic are the
same as if every byte had arrived; only the moments at which progress is
sampled differ. The environment should deliver no faster than the pace, since
progress commits sample no faster. A head-retaining call has no window. A
wrapper that replaces `output` to transform text sets `outputWindow` to
`undefined`, so no omitted text, and no complete output read back from the spill
file, bypasses its transform.

`exec` takes a string or an argv array. A string runs through the
environment's shell. An array runs its first element directly with the rest as
arguments, without a shell, so a host that builds a command from data, such as
a file name, never quotes it for a particular shell. Each `onOutput` chunk names
the stream it came from; the `bash` tool ignores it, while a host that needs
stdout and stderr apart collects them separately, bounds them itself, and
aborts the call when it has enough. `openBinaryReader` opens one regular file
for positional reads, so a host reads a bounded range instead of the whole
file, and every read sees the file it opened even if the path is renamed;
`noFollow` refuses a symbolic link as the final path component. Its
`scanLines` makes one pass over the file inside the environment and reports
the newline count, the byte range of a span of lines, and the decoded sizes of
that span and its first line, so a caller can count and locate lines without
moving the file. `openDirReader`
pages a directory in file-system order, reading metadata only for the entries
it returns and skipping entries removed meanwhile. The optional `listFiles`
lists a whole tree for indexes such as file completion: files, directories and
symbolic links (not followed), relative with `/` separators, depth first in
byte order of names, without `.git` and, inside git work trees, without what
git ignores; `maxEntries`, `maxBytes` and `timeoutMs` end it early with
`truncated`. An environment that cannot list right now fails with
`not_supported`, and callers fall back to their own walk. All operations stop when
their context is aborted, and only that call's work stops: a timeout or abort
kills only that command's processes. `cleanup()` kills every command the
environment still runs and belongs to its owner's shutdown, never to a single
request. `watch` reports changes to files and directories for hosts that load
resources, such as instructions or skills, from the environment; Durable
itself never calls it. A target may be missing, and creating it is a change; a
recursive target covers its subtree except excluded entries, without following
symbolic links below it. When `watch` resolves, coverage is established, so a
host that watches before it loads cannot lose a change made during the load. A
change arrives as reported paths (each covering its subtree; calls may be
spurious), as `overflow` when coverage was uncertain for a while and everything
must be rescanned, or as a final `error`. A `native` watcher reports changes
within about two seconds; a `polling` one compares snapshots because its file
system, for example a network or FUSE file system, does not report changes made
elsewhere, and can miss a change undone between two snapshots. `NodeExecutionEnv`
uses events only to trigger rescans and reports differences between snapshots,
so replaced files, renamed parents, and directories created with their contents
are reported whatever events the platform sends. An environment is trusted, not
a confinement boundary: checking a
canonical path before opening it does not prevent a concurrent rename or
symlink swap, so callers that restrict paths do so for hygiene, not security.

The `details()` promise resolves after the corresponding or coalesced document
commit, which memory adopts at once and Storage gets with the next commit that
reads `pi.live` or within `settings.progress.persistWithinMs` (section 4.1). During normal settlement the tool task stops its throttle and awaits the
commit in flight; the terminal commit, which appends the result entry, is the
final flush and settles any `details()` promise still pending. Abort and close obey
invocation and Session admission gates: uncommitted buffered updates may be
discarded, while admitted commits settle. Cancellation, callback, tracker
preparation, and checkpoint failures occur before Storage admission and do not
fail the Session. A Storage failure follows the fatal Session rule (section 10.1).

Tools come with extensions (section 7.1) and have a name, description, JSON
schema, replay policy, and execute function. `wrapTool(tool, wrapper)` decorates
a tool without replacing it. Each resolution composes the winning tool of that
name with the selected extensions' wrappers (section 7.1); a wrapper never
captures a base, so reloading the base keeps its wrappers. The composite
supplies the declaration, argument validation, replay policy, and execution.
Wrappers decorate execution and never park: the Harness hands each wrapper a
base whose `execute()` records every park it returns in the run's `api`, which
a wrapper passes on unchanged or spread, and a park the composite returns that
its base did not return becomes an `invalid_park` result. A wrapper that maps
results passes a park through unchanged.

A tool call is accepted only if its request offered the tool. Generation checks
this against the tool set replayed from the committed model context through the
request's `cutoff`; `beforeRequest` replacements do not change it. It answers a
call to a tool it did not offer with the `tool_unavailable` result described in
section 2.2, through a tool task whose input is flagged `unoffered`: the task
resolves nothing, so even a tool the agent has (a deferred one not loaded yet)
never runs, and `afterTool` and `control` apply to the result as to any call's.
An agent change after preparation does not
affect this check (section 2.2). The tool task resolves the called name among
the `tools` of the phase's agent resolution, the tools filter applied. It uses
that implementation
until execution settles: one phase handler resolves, validates, runs
`beforeTool`, records intent, executes, and commits the result, so no phase
boundary separates resolution from settlement. A name that does not resolve, for
example because its extension was uninstalled or deselected, or the tools filter
dropped it after the request was prepared, produces `tool_unavailable`.
The implementation's `prepareArguments`, if any, first repairs the call's
arguments, for example `edits` sent as a JSON string; the stored call keeps what
the model sent. Arguments are validated against the resolved implementation's
schema before and after `beforeTool`; a failure, or a throwing repair, produces an
`invalid_arguments` error result.

After hooks and validation, the tool task durably records the final arguments and
resolved replay policy before execution. Recovery does not rerun `beforeTool`
and passes the same stored arguments to `execute()`. A replay-safe tool may
reconstruct a submission from those arguments when that transformation is pure.
Random values, timestamps, mutable document/configuration reads, or other derived
inputs that must remain stable are first captured in a durable memo, checkpoint,
or task input. A background reporter task receives the final message in its own
durable input so it can finish independently. Recovery does not let a
changed registry declaration alter the stored replay policy.

A tool-acquired conversation handle accepts only input submissions; tools use
ordinary transaction writes for passive entries.

A tool executes in a durable task. It may:

- publish bounded running output and details to its `pi.live.tools` slot;
- commit memos;
- create and wait for tasks;
- park on a deadline, signals, or tasks its task owns, and run again when woken;
- atomically create or fork explicitly owned conversations through `commit()`;
- observe documents for which it has a token/reference;
- mutate authorized documents through `commit()`;
- return bounded model content and separate diagnostic details.

Tool operations use the invoking task's admission and invocation-lifetime gates.
Task creation defaults to that task's conversation. Trusted document and
conversation access follows sections 3.3 and 9.2; there is no additional subtree
authorization layer. Possession of a Session-global typed ID is sufficient in
trusted code.

Tools have no conversation-creation convenience method. They create or fork a
conversation inside `commit()`, state its ownership explicitly, atomically stage
any related document/task writes, and receive only the inert record. After that
commit settles, `conversation(id)` acquires an invocation-bound operational
handle for submission, explicit abort, and idle waits without changing
ownership. A commit callback must not call `conversation()` or use a previously
acquired handle: nested Session operations and external effects are forbidden
while the mutation line is held. A handle's operations reject after the
invocation ends. A `Submission` returned by its `submit()` is invocation-bound in
the same way; the admitted submission remains durable after those methods reject.
Invocation-owned document watches stop when the invocation ends.

A foreground subagent conversation is explicitly owned by its tool task. One
transaction creates or forks the child; the owner edge is its durable record, so
a replay-safe rerun finds the child with `scanConversations({ ownerTaskId })`
before creating one. After settlement the tool reacquires the child, submits
with a request ID derived from its task ID, which a rerun keeps, and waits for
that submission's result. Provider call IDs are not unique across a Session and
must not serve as request IDs. Aborting or abnormally
terminalizing the tool task cascades through the owned scope. The tool reports
the child in its running details, for example `api.details({ conversationId })`,
so a UI that sees the call can attach to the child's view.

```ts
export const Subagent = defineExtension({
  name: "subagent",
  tools: [defineTool({
    name: "subagent",
    description: "Delegate a self-contained task to a subagent and get its answer back.",
    parameters: Type.Object({ task: Type.String() }),
    replay: "safe",
    execute: async (args, api, context) => {
      const { task } = args;
      const child = await api.commit(async (tx) => {
        const existing = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
        if (existing !== undefined) return existing.id;
        // Starts as a copy of this conversation's agent: model, thinking level, cwd, extensions, tools.
        const created = await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } });
        // Without this extension, the child is not offered this tool.
        await configure(tx, created.id, { extensions: { remove: [Subagent] } });
        return created.id;
      }, context);
      await api.details({ conversationId: child }, context);
      const handle = (await api.conversation(child, context))!;
      const request = { type: "input", content: task, requestId: `subagent:${api.taskId}` } as const;
      const settled = await (await handle.submit(request, context)).wait(context);
      if (settled.status !== "done" || settled.type !== "input") throw new Error(`Subagent failed: ${settled.status}`);
      return { output: [{ type: "text", text: await answerText(api, settled.answer, context) }] };
    },
  })],
});
```

`{ remove: [Subagent] }` edits the host default selection (section 2.2). The
main conversation here leaves its selection unset, so that is its selection
too. A parent with any stored selection, an array or an `{ add, remove }`
object, computes the child's array from `(await api.agent(context)).extensions`
instead, before the commit.

That tool holds its invocation while the child works. One that parks instead
submits with `notify` and sleeps on `SubmissionSettled` (section 5.7); a
submission that settles before the sleep is an early signal, and the sleep
wakes at once. While the child works the Session is active anyway; once the
child parks too, every task is parked and the Session is idle:

```ts
export const ParkingSubagent = defineExtension({
  name: "parking-subagent",
  tools: [defineTool({
    name: "subagent",
    description: "Delegate a task to a subagent and get its answer back",
    parameters: obj({ task: str() }),
    replay: "safe",
    async execute({ task }, api, context) {
      const state = await api.readSignal(SubmissionSettled, "answered", context);
      if (state?.kind === "value") {
        const settled = state.value;
        if (settled.status !== "done" || settled.type !== "input") {
          return { output: [{ type: "text", text: `Subagent ended: ${settled.status}` }], isError: true };
        }
        return { output: [{ type: "text", text: await answerText(api, settled.answer, context) }] };
      }
      const child = await api.commit(async (tx) => {
        const existing = (await tx.scanConversations({ ownerTaskId: api.taskId }, 1)).items[0];
        if (existing !== undefined) return existing.id;
        const created = await tx.createConversation({ ownership: { kind: "task", taskId: api.taskId } });
        await configure(tx, created.id, { extensions: { remove: [ParkingSubagent] } });
        return created.id;
      }, context);
      const handle = (await api.conversation(child, context))!;
      // The request ID makes a rerun find the same submission.
      await handle.submit(
        { type: "input", content: task, requestId: `subagent:${api.taskId}`, notify: { taskId: api.taskId, key: "answered" } },
        context,
      );
      return { kind: "sleep", signals: [SubmissionSettled.key("answered")] };
    },
  })],
});
```

A persistent background subagent outlives the parent's turns and can be
messaged, steered, stopped, and listed later. One transaction, after
deduplicating by the subagent's name in an application registry document,
creates a background conversation-owned anchor task `A` in the parent, a child
conversation `C` owned by `A`, and the registry mapping from the name to `C`.
`A` completes at once; it holds `completing` while `C` has ordinary work
(section 5.5) and then stays terminal. Its record keeps `background`, so the
parent's ordinary abort and idle traversal stop at it, while
`Conversation.abort(context, { background: true })` still reaches `C`'s work
through it, and `Harness.waitForIdle()` does not wait for it. Later runs in `C`
are ordinary work of `C`; a terminal owner never cascades.

Each message to a subagent is delivered by a background conversation-owned
reporter task in the parent, created in the tool's transaction and keyed there
by the tool task ID so a rerun of the call does not create another. The
reporter submits to `C` with a request ID derived from its own task ID, waits
for that submission's settlement, and posts the answer to the parent as an
input with `whenBusy: "followUp"`, under another request ID derived from its
task ID. A crash before either admission retries it; a crash after returns the
existing `Submission`, so the child gets the message once and the parent gets
the answer once. The reporter therefore needs no transaction-level admission;
`tx.createSubmission()` writes a raw record without admission rules. The
application's name document uses
`fork: "initial"` so forks of the parent do not inherit it. A UI lists
subagents from that document; a child is working while its `pi.live.run` is
set. Owner edges alone drive abort and idle traversal. The anchor and reporter
task definitions come with the subagent extension, so pending reporters resume
after a restart once the host installs it again:

```ts
export const SubagentTools = defineExtension({ name: "subagent-tools", tasks: [Anchor, Reporter], tools: [subagentTool] });

// In subagentTool's spawn commit, after the name checks:
const anchor = await tx.createTask(Anchor, null, { ownership: { kind: "conversation" }, background: true });
// Owned by a task of the parent: starts as a copy of the parent's agent.
const child = await tx.createConversation({ ownership: { kind: "task", taskId: anchor } });
await configure(tx, child.id, {
  extensions: { remove: [SubagentTools] },
  instructions: `You are the subagent "${name}". Answer the main agent's requests.`,
});
```

A tool result may request `addTools`, `terminate`, or `handoff`. The
generation's `tools` phase (section 8.5) adds the named tools to the
conversation's stored tools filter; they take effect at the next preparation. The round
terminates only when every result of the round requests `terminate`, as in the
pi agent loop, or when an `afterTools` task completes with `{ terminate: true }`
(section 8.3); the `tools` phase then uses a final boundary. Any
`handoff` in the round, the last one in call order when several ask, appends a
`pi.reset` entry with `head: "self"` and the handoff text as a user message
(section 8.1), exactly what `reset(handoff)` writes, and the run continues: the
next generation answers in the new context, and the run's inputs settle with
that eventual answer or error, not with the tool-calling answer. A later round
may hand off again. A round that also terminates writes the reset and then ends
the run as `terminate` does.

A result's `usage` is stored on the tool-result message and added to the
conversation's `pi.usage.tools[toolName]` in the result commit (section 8.6). A
tool that runs an owned conversation must not report that conversation's spend
again: the child's own `pi.usage` already counts it (section 12).

On reopen, a tool reruns only when both its stored intent policy and the current
declaration, resolved as at `call`, say `safe`. A current `unsafe` declaration
may veto a stored-safe replay; a current-safe declaration never upgrades stored
unsafe. A tool that no longer resolves is treated as `unsafe`. This is
recovery of a run cut off in `execute`: a call parked, or not started yet, when
the restart came wakes as usual, replay-unsafe or not. Every other orphaned
effect produces an interrupted result containing the
durable partial output. Completed, failed, and aborted tool terminal outcomes
retain their tool-result entry ID for the generation's `tools` phase.

Error results the Harness writes itself set `isError` and carry an `error`
diagnostic with one of the codes `tool_unavailable`, `invalid_arguments`,
`blocked`, `interrupted`, `abandoned`, `restart_limit` (section 5.4),
`aborted`, `invalid_park` (a park or gate sleep that breaks a rule), or
`tool_error` (a throw from `execute()`)
and the error text as its message. Their content is the durable partial output,
if any, and `details` is the tool's last reported value, if any.

`@earendil-works/pi-durable/tools` provides `read`, `write`, `edit`, and `bash`
factories, ported from the agent harness tools, the `CodingTools` extension
with all four, and `createCodingTools({ images })`, the same with an image
processor for `read`. They use only `api.env`; nothing installs them
automatically.

A tool's `path` is placed by `env.absolutePath()` as written: a leading `@`,
Unicode spaces (U+00A0, U+2000-U+200A, U+202F, U+205F, U+3000) and the
Unicode form are kept, since a name may really hold them (`会議　メモ.md`).
`write` creates or replaces exactly that file, even when a file spelled
otherwise exists. `read` and `edit` need an existing file and try, in order,
the path as written, then its variants (a narrow no-break space before AM/PM
as in macOS screenshot names, the NFD form, a curly apostrophe, NFD with a
curly apostrophe), then the path with its Unicode spaces as plain ones and
that path's variants; the first that `exists()` wins, so a model that typed
`Screenshot 2024-01-01 at 10.00.00 AM.png` with a plain space still reads the
file macOS named with U+202F, and one that typed U+00A0 for a plain space
still finds it. Only the given spelling is varied (a `file://` URL's decoded
path, each spelling written back as a URL), never the working or home folder
it is placed in, and each spelling is placed only once the ones before
it named nothing. An entry named as written wins even when it cannot be
opened (a folder, a dangling link), so the tool fails on it rather than
touching another file, and an `exists()` that fails (a file where a folder was
expected, a lost link) ends the lookup with its error. A path with no other
spelling is not looked up, and without a match the tool works on the path as
written, so the error names it. On a match by another spelling, the tool's
messages and `edit`'s patch name that spelling. NFD is only looked up, never
written. A file URL's forms are written back name by name, percent-encoded, so
a `%`, `\`, `?`, `#` or tab in a name stays part of it.

`read` returns an image file, detected by content, as one image block with an
`info` diagnostic (code `image`) saying its type and what was done to it, so
programs get a bare `ImageContent`. An image must be read whole: unlike text,
one that grows while it is read is read again. The limits are the
conversation model's `inputLimits.images.resize`, each absent one
`DEFAULT_IMAGE_LIMITS` (2000x2000 pixels, 4.5 MiB of base64). Without an
`ImageProcessor`, `read` passes PNG, JPEG, GIF, and WebP through, undecoded,
when the file size puts their base64 within the byte limit (checked before
reading the file) and their header declares dimensions within the limits;
otherwise, and for BMP, it returns an error result (code `unsupported_image`).
With one, `await processor.prepare(bytes, mimeType, limits)` returns the image fitted to the limits, or `undefined` for an error result; the
diagnostic says when its format changed or it was resized, with the factor that
maps coordinates back. Two processors come with the package, and both follow
one policy (`src/images/encode.ts`): they decode every image, return it as it
is when it is upright, inline, of the type it is declared as (read from its
bytes, so an animated PNG or a JPEG-LS file is never returned as it is: an
animated PNG reaches the model as a static PNG of its first frame, without a
note; JPEG-LS neither decoder reads), and within the limits, and otherwise
re-encode it at the largest size within the limits as PNG or JPEG at qualities
80, 70, 55, 40 (JPEG first for JPEG sources), then 3/4 smaller at a time down
to 1x1, until the base64 fits. `@earendil-works/pi-durable/images` provides
`createPhotonImages(wasm)`, on Photon's WebAssembly, given its module or
bytes: it decodes whole and resizes with Lanczos3, and its memory never
shrinks. `/images/pi-images` provides `createPiImages(module)`, on
`@earendil-works/pi-images`, given its compiled module or a promise of it: it
reads the format from the bytes, streams PNG rows and decodes JPEG at a
reduced size into an area filter, turns the image upright as it writes it, and
keeps one library instance per burst of images, dropped `idleMs` after the
last (default 1 s, an unreferenced timer; in a worker thread, as long as the
thread lives, whose idle exit is the one clock); a trap of the instance (its
512 MiB memory ceiling, a panic) answers `undefined`, any other error rejects,
and either loses only that instance. `onDropped` (on the calling thread) is
called once each time an instance is dropped, after the processor let go of
it (after a failed image, in a task of its own, once the failure's frames,
which still reach the instance, have unwound), so a host that wants the memory
back before the engine's next collection can start one there. Each has a
`/node` entry, which reads the wasm from the installed package and prepares
images in a worker thread that exits after 30 s without images (`{ worker:
false }` prepares them on the calling thread), and a `/cloudflare` entry,
which imports the wasm as a Workers module and prepares on the calling thread
(pi-images with `idleMs: 0`: no timer that only frees memory stays armed).
None is loaded unless imported.
A conversation whose model does not take images still gets the image; pi-ai
replaces it with a placeholder in requests, and the diagnostic says so.

Images reach the model in two other ways, which `/images/fit` fits with any
processor before they are stored, so the transcript, and with it the provider's
prompt cache, never changes later (nothing is fitted per request):
`fitImage(bytes, mimeType, limits, processor)` and `fitImages(content, limits,
processor)` fit a host's input before it submits it, and
`createFitImagesExtension(processor)` (the `fit-images` extension) is an
`afterTool` hook that fits the images of every result a model-issued call
writes, whichever tool made them, with an `info` diagnostic (code `image`)
saying what changed. Nested calls' results are left as they are: the calling
program gets them, not the model. Hooks of extensions installed before it see
the images unfitted. The limits are the conversation model's when the image
enters (`imageLimits(model)`, exported by `/tools`); a later switch to a model
with smaller limits does not refit stored images. Every image goes through the
processor, which decodes it, as the coding agent's images do, so a damaged
image never reaches the transcript; its type is read from its bytes, and one
the processor cannot prepare, or fails on, and malformed base64, is left out
with a note. Unlike the coding agent, which keeps a tool's original image when
it cannot process it, the image is left out: kept, it would fail every later
request. `/images/fit` loads no processor.

For text, `read` reads a file through `openBinaryReader`: image detection reads
the header (and a PNG's chunk headers), `scanLines` counts and locates the
selected lines, and only the shown head is read and decoded, so its cost and transfer are bounded by the
output limits plus one pass over the file inside the environment. Its result is
exactly that of decoding the whole file, splitting it into lines, and
truncating the selection. A file that changes while it is read is read again
once, then fails. `edit` and
`write` serialize their read-modify-write of one file within the process, keyed
by the environment's `FileSystem.id` (equal ids see the same files at the same
paths) and the canonical path, so two calls with fresh environment objects for
one file system still queue, and other files and file systems never wait. It
is not a lock against `bash` or other processes.

### 7.4 System prompt and dynamic tools

Durable has no durable prompt sections. The conversation's resolved agent produces
the desired sections for each request; the transcript's `pi.system` entries are
the only durable record of what the model saw. Durable stores prompt and tool
changes directly as PR #9548 `SystemMessage` values at their transcript
positions, always with empty `content`:

```ts
type SystemEntry = EntryRecord & {
  readonly kind: "pi.system";
  readonly model: readonly [SystemMessage];
};

const baseline: SystemMessage = {
  role: "system",
  content: "",
  sections: { preamble: renderedPreamble, cwd: renderedCwd },
  toolsAdded: allEffectiveTools,
  timestamp: now,
};

const delta: SystemMessage = {
  role: "system",
  content: "",
  sections: { cwd: nextRenderedCwd, legacy: null },
  toolsRemoved: [{ name: "read" }],
  toolsAdded: [nextRead],
  timestamp: now,
};
```

Generation preparation takes these steps against its phase snapshot:

1. Resolve the conversation's agent (section 7.1) and replay the active
   transcript's system messages into the shown sections and offered tools.
2. The desired tools are the agent's `tools`, in order.
3. Build the environment with `HarnessOptions.env` (section 2.2) and render the
   agent's `sections`, in order, with `PromptInput`: the conversation, the
   agent, the environment, the shown sections, and a `DocumentReader` for
   committed documents (the task runtime). The results are the desired
   sections.
4. Compare desired sections and tool declarations with the replayed state and
   append one positional `pi.system` entry when they differ.

Preparation does not recheck the transcript before appending: only the Harness
writes model context to a busy conversation, through submissions, run tasks,
boundaries, and a blocking compaction, which appends only while its generation
waits for it (section 8.7), so the context it read is still current (section 12).
Display-only writes (section 6) may land meanwhile; they contribute no messages,
and the system entry planning, the compaction threshold, and the request cutoff
depend only on contributions and the newest entry ID.

Model and thinking level are request options, not prompt state.

The selected extensions' sections and the agent's `instructions` are the only
source of prompt text; there is no separate builder. `section(key, render,
{ tag })` builds a section, and `wrapSection(key, wrapper)` decorates one,
composed per resolution like tool wrappers. Sections render in the agent's
order: extension order, a later extension's same-key section replacing the
earlier one in place, and `instructions` last (section 7.1). A section whose
`render` returns `undefined` is omitted. With `tag` omitted or true, text is
wrapped as `<key>\n...\n</key>`. A section that throws keeps its shown text, if
any, and is reported; the request is still sent. Errors thrown after the
generation invocation is cancelled propagate; an abort error of the section's
own, such as its fetch timing out, is an ordinary failure. With no sections, the
desired section set is empty.

A minimal prompt is one untagged section:

```ts
const Chat = defineExtension({
  name: "chat",
  sections: [section("preamble", () => "You are a helpful assistant.", { tag: false })],
});
registry.install(Chat);
```

A conversation's prompt varies through its extension selection, its
`instructions`, `input.env`, and `input.read`. A subagent that should not see
skills does not select the skills extension, and a cwd section renders
`input.env.cwd`; no section checks whether it runs in a subagent.
Renderers must be deterministic for equal inputs: any change in rendered text,
such as an embedded timestamp, appends a system delta. That delta always costs
tokens; on providers with mid-conversation system messages it follows the
earlier messages and the cached prefix holds, while pi-ai folds it into the
leading system prompt for the others, which can invalidate their prompt caches.

Replay applies messages in transcript order. Non-empty `content` appends
instructions. A section string adds or replaces that name without moving an
existing section; `null` removes it, and a later re-addition appends it to the
ordered section map. Within one message, tool removals happen before additions,
so a same-name replacement gets the new declaration and position.

Preparation compares section values, not their order. It emits the minimal
patch: each changed or new section's text and `null` for each section gone, in
one `pi.system` entry, or nothing when the values are equal. A section keeps the
place the model has it in, also when its value changes; one that is new, or
comes back after a removal, appends. So between baselines the model may see the
sections in the order they appeared rather than in the agent's order. Restoring
that order would take removing every section and re-adding all of them, which
re-sends the whole prompt (thousands of tokens kept in context until the next
compaction) for no change in meaning; the next baseline restores it.

```ts
// shown: { a, c }; desired, in the agent's order: { a, b, c }
{ sections: { b: "<b>…</b>" } } // one patch; replay shows a, c, b
```

A PR #9548 `SystemMessage` is always a patch, not a reset: it cannot remove
previous `content` or restore section order merely by restating current values.
Therefore, when a head removes the previous request-visible baseline, which is
the case when the active context has a head marker and no `pi.system` entry
was appended after that marker (has a higher ID), the new
`pi.system` entry adds `ContextEdit` omissions for every earlier `pi.system`
entry still retained after the cut. Its own message is then a complete baseline
containing every desired section and every effective tool declaration, in the
agent's order.
Model-context replay sees the new baseline instead of the omitted retained
deltas. Preparation writes this baseline even when it restates the replayed
values, so every later preparation finds a `pi.system` entry after the marker.
Head rebaselining takes precedence over the minimal patch.

Tool changes ride on the section patch's entry, or on one entry of their own
when sections are unchanged. They are pi-ai's `getToolStateChanges()` between
the offered tools and the desired ones, as the coding agent declares them:
declarations are compared with `declarationsEqual()` and written with
`toToolDeclaration()`, so application metadata never enters the transcript; a
new declaration is added, a gone one removed, and a changed one removed and
re-added in the same message. Order is not compared either: replay keeps the
offered tools in place and appends additions (a changed declaration moves to
the end), so the same tools in another order send nothing, and the offered
order may differ from the agent's until the next baseline. A head rebaseline
adds every desired tool.

The rendered strings stored in historical `SystemMessage.sections` remain
authoritative even if the current renderer changes. Pi-ai decides whether to
send the messages positionally to a capable provider or fold them into one
leading system message; Durable does not rewrite its stored transcript for provider
compatibility.

### 7.5 Extension reload

Extension code is reloaded in process through the registry. The host installs
the new extension object under the installed name, which replaces the old one
in place in one publication. The Harness keeps running; no close or reopen is
required.

```ts
registry.install(SkillsV2); // same name: conversations selecting skills render v2 at their next request
registry.uninstall(Skills); // selecting conversations get a system delta removing its section; nothing is rewritten
// Restart: the host installs its extensions again; stored names resolve against them.
```

- New phase invocations and tool tasks use the new extension immediately;
  running invocations see it at their next phase boundary.
- Work already running keeps its snapshot until its phase handler settles, and a
  pinned tool keeps its implementation until its execution settles. Replacement
  never signals or interrupts it. Resources the old code uses are the
  extension's responsibility (section 7.1).
- A task definition replaced by name hands over at its next normal phase boundary
  (section 5.4). A task definition must increase its version when the meaning
  of persisted input or checkpoint state changes and migrate supported older
  state; a failed migration blocks the task rather than terminalizing it.
- A replaced extension keeps its install position, so a reload does not move
  its hooks, tools, and sections relative to other extensions; within the
  extension, the new object's order applies. Moving a task definition from one extension to
  another leaves a gap between the two installs in which its pending tasks are
  blocked.
- Document definitions are passed explicitly to typed access and need no
  registration; changed tokens take effect on their next access.

If old extension code ignores cancellation and never settles, new work already
uses the replacement. Harness close still joins every invocation. Safe forced termination of arbitrary
non-cooperative JavaScript requires worker/process isolation; that host
terminates the process and reopens the Session from durable state. Old and new
Harness instances must never own the same Session concurrently: open the new one
after the old one's `close()` resolved, when none of its invocation code runs
any more (section 2.2).

### 7.6 Code mode

`@earendil-works/pi-durable/codemode` provides the `codemode` tool (`createCodemodeExtension({ sandbox })`):
`callers: ["model"]`, `replay: "safe"`. Its argument is a script, run with
pi-codemode's deterministic `sandbox.start()`. The script calls the agent's
`callable` tools as `tools.<name>(args)`; each call is a nested call with key
`c<id>`, the VM's own number for the call. As in the coding agent, a tool that
declares `structuredOutputSchema` resolves with its `structuredOutput`, also on an
error result that carries one (`bash` with a nonzero exit resolves with
`{ output, exitCode, ... }`, which the script checks), and a schema-less tool
resolves with its text output, images left out, as its declaration
(`Promise<string>`) says. Every other error rejects, with the schema-less tool's
text as message when it is not empty, else the error diagnostics' messages, and
the value, if any, as `error.structuredOutput`. Which tools declare a schema is
recorded in the start data, so a resumed script maps results as it began.

When a schema-less nested tool reports `truncated`, the `codemode` result warns
which tool returned partial text, including its `full_output` notice if supplied.
The warnings are `nested_output_truncated` diagnostics, not part of the string
returned to the script. Only the first five affected calls in call order are
named; any additional calls are counted. Structured tools do not forward these
warnings: a cut in their model-facing output need not affect their script value.

The tool's description is fixed: the script environment and its globals. The
extension's `codemode` prompt section lists the agent's `callable` tools as
TypeScript declarations, ungrouped tools first, then every namespace a selected
extension declares (`Extension.namespace`; a tool several extensions name belongs
to the first one's), by name, as `## <name>` and its one-line description, listed
also while it has no tools (an MCP server waiting for sign-in) and without tool
counts, so the section changes only with the declared tools. A tool may declare a
namespace of its own (`ToolRegistration.namespace`), over its extension's: one
extension then groups its tools in several namespaces (one per MCP server). Such a
namespace is listed only while one of its tools is there, so it comes and goes with
its tools: the section changes then, as it does when an extension comes or goes. An extension also
declares namespaces without tools of its own (`Extension.namespaces`). A namespace marked `pending`
(its tools may still arrive: an MCP server connecting) is listed as connecting and goes into the
start data: the script's undeclared members under it call `<namespace>__<tool>` by name (the
namespace matched and the tool part kept as written), as a nested call with `executeTool()`'s
`namespace`. Such a call resolves among the namespace's tools (`<namespace>__*`): the exact name, else
the one that differs only in case and punctuation; it runs, its hooks see it, and its checkpoints
record it (`tool`) under the tool's name. Not resolving while the namespace is pending (the first
declaration of its name decides), it parks (`sleeping`, phase `call`, until a memoized minute from its
first park) instead of failing; every registry change wakes it to resolve again. It fails
`tool_unavailable` once the namespace is no longer pending (naming the namespace's tools) or the minute
is over (saying it is still connecting). A nested result says whether the tool
declares `structuredOutputSchema` (`structured`), which decides what the script gets. Deferred tools are
never declared there. Declarations fit an inline budget of 3000 estimated tokens:
every namespace places its cheapest tool before any places a second, and what does
not fit is said so and found with `searchTools()`. A namespace's `instructions`
are returned by `describeNamespace()` only; `searchTools()` searches its name,
description and instructions. Scripts find
tools with `ALL_TOOLS`, `searchTools(query, { limit?, namespace? })` (BM25),
`describeTool(name)`, and `describeNamespace(name)`, answered from the start
data and journaled like other globals. The result's content is a
`Script completed`/`Script failed` header with the wall time since
`startedAt`, the text items (`==> text N/M <==` when there are several), the
`console` lines in one `<console_output>` block, the returned value, and on
failure the error with the calls already made. Text past `max_output_tokens`
(default 10000) keeps its start and end, the complete text written to a file
(`details.fullOutputPath`); images are saved to files, their paths next to them.
The Harness cuts a result past the tool's `outputLimits` (4 MiB, 100,000 lines)
without such a file, so the text is also cut when it exceeds 1 Mi characters or
the line limit, whatever `max_output_tokens` says. The files go to a temp
directory of the environment that the run creates once and records in its run
document (`outputDir`) before writing to it, under fixed names (`output.txt`,
`image-<n>.<ext>`): a rerun after a crash overwrites them instead of adding new
ones.

The extension's `afterTool` hook says where a tool only scripts reach is: a
model-issued call (no `parent`) that fails `tool_unavailable` while the agent
offers `codemode` and not the called tool, which is among its `callable` tools,
gets the diagnostic "Tool X is not available as a direct tool call: call it from a
codemode script, as `await tools.X(args)`". Models make such calls, since the
`codemode` section names those tools. Nested calls, internal tools
(`pi.codemode.*`), and a tool the next request offers (installed during the run)
keep their message.

With `models` (default on), scripts get the model catalog
(`models.getModelsOfType`, `getAvailableOfType`, `getModelOfType`; journaled
globals, configured `headers` removed) and `models.classify()` and
`models.generateImages()`. Those two are paid effects, so each runs as an
internal tool of the extension, `pi.codemode.models.classify` and
`pi.codemode.models.generateImages` (`callers: ["tools"]`): the code mode tool
turns the script's call of the global into a nested call of the tool, which then
has its own task, live row, abort, usage accounting, and replay policy. Tools
named `pi.codemode.*` are recorded in the start data as `hidden`: never in the
section, `tools`, `ALL_TOOLS`, or tool search. They declare a schema, so like any
such tool they resolve with the model's result whatever its `stopReason`, which
the script checks; their rows show a failed one as an error. At most four such
calls of one script run at once, and a call waiting for a slot when the script
has ended is not started. A script that
received generated images and showed none gets a note in its result. The tool's
declaration carries the Lark grammar of the script source as
`constrainedSampling`, which pi-ai applies for models that support it.

The result's `details` list the script's tool calls in call order
(`CodemodeToolDetails`: id, name, cut arguments, status `ok`/`error`/
`cancelled`, duration, cut error, and the call's `subject` whole when its
result has one, section 7.3), written once with the result; a call still
running or not yet launched when the script ended is `cancelled`, without a
subject. A timed-out script's list takes each subject from its call's stored
result, copied out of the transaction that reads it. While the
script runs, UIs show its nested calls from `pi.live.nestedTools`.

Three documents, two of them scoped to the code mode call's task:

- `pi.codemode.run`: `start`, written once before the VM starts (module
  version, `startedAt`, seed, the VM's fingerprint once reported, the deadline
  from `timeout_ms`, the tools and globals the script sees, the store
  snapshot), and `result`, the outcome, written once.
- `pi.codemode.journal`: `entries`, one per result delivered to the VM, in
  delivery order: the call's ID, the clock value, `issuedAfter` (the calls the VM
  had issued after processing it, from its acknowledgment), and for a global its
  name, arguments, and outcome; and `firstIssued`, the calls the VM had issued
  after the script's first run.
- `pi.codemode.store`: conversation-scoped, `history: "rewindable"`,
  `fork: "asOf"`; a successful script's `store()` writes are applied per key in
  the transaction that writes its `result`.

Live, a finished call's result is appended to the journal and then delivered as
result number `entry index + 1`, with the clock at the entry's time; one journal
commit is in flight at a time and later results join the next. Acknowledged
counts are recorded with the next journal commit, or at once when the VM has
processed everything delivered. A call is launched only once the count of the
drain that made it is committed, so every key an attempt admitted is at most its
last recorded count.

A run the sandbox ends as `aborted` without the call having asked for it (the
host closed the sandbox, for example before closing the Harness) decides
nothing: the call stores no outcome and ends with its invocation, so a later
attempt replays the script.

A rerun (`execute()` after recovery) returns a stored `result` without a VM.
Otherwise it ends the call with a stored error result, admitting no new nested
call, when the module version differs or the deadline passed ("Script timed out: its
deadline passed while it was not running."); it starts the VM
from `start` and does the same when the fingerprint the VM reports differs, before
delivering or reattaching anything. It then delivers the journal in order, each
entry once the VM has issued its call; a tool's result comes from its nested
call by key, a global's from the journal after comparing name and arguments.
Calls the journal does not have are held until the last journaled result is
acknowledged. Divergence ends the call with a stored error result, then stops the
VM with an error the script cannot catch: a count that differs from a recorded
`issuedAfter`, a VM that waits without having issued the next entry's call, a
key or global called with another name or arguments, or a script that ends while
processing an entry whose `issuedAfter` was recorded (or during its first run
with a non-empty journal), or before issuing a call that a later entry answers.
A live call whose key an earlier attempt admitted with another tool or other
arguments diverges the same way. Every recorded count, `firstIssued`
included, must equal the replay's. On a rerun, live calls are held until the
acknowledgment of the last journaled result, or of the first run when the
journal is empty; by then the counts have matched, so the script has made every
call an earlier attempt could have admitted. Every held call's key is checked
against its stored nested call, whatever the call's target, and only when none
differs are they launched; later calls are new. Nothing is admitted or delivered once the run
has its outcome. A script that ends before using every entry
is otherwise fine: the live run ended there too. A count the replay acknowledges
but the journal lacks is recorded with the first live commit. Nested calls admitted before the restart may
resume on their own whatever the rerun decides; the call's cleanup aborts them.

**Parking.** A script that waits on nothing but parked nested calls holds no
invocation: the call parks (section 7.3), and a wake replays the script. Example:
`await Promise.all([tools.deploy({ env: "a" }), tools.deploy({ env: "b" })])`
where a `beforeTool` gate parks both calls until a person approves them: once
both slots are `sleeping`, the code mode call stops its VM and parks with
`{ kind: "wait", on: [taskA, taskB], policy: "any" }`, and `wake()` is inactive
until an answer comes. The call parks when all of this holds at once:

- the VM is idle having processed every result delivered to it and issued no call
  since its last acknowledgment;
- nothing is being journaled: no result waits for its journal commit, no
  acknowledged count for its recording, and no commit is in flight;
- every call the VM issued is launched, and every call still without a result is a
  live nested call whose handle code mode holds (`executeTool(..., { key, wait:
  false })`) and whose `pi.live` slot is `sleeping` or `waiting`. A global still
  answering, a model call waiting for its slot, a call being admitted, and a
  nested call whose slot is `pending`, `running`, or `done` (a `completing` call
  included) keep the script running;
- the call is not aborted, its run is not finished, and its replay is done.

The rule reads the slot, not the task: a call parked at its gates keeps its slot
`sleeping` while a wake, a registry publication, or open runs its gates again
before intent (intent sets the slot `running`, section 8.2), so its task runs
while its slot says `sleeping`. Parking then is safe: a call that ends wakes the
parked code mode call, and one whose gates sleep again, on another key or the
same, leaves it parked. A rule by task status would keep the script running
through that pass, and a gate that sleeps again writes no slot change that could
end it. The slot is read as the watch below last delivered it: a park on a call
whose intent has landed since only costs one replay when the call ends.

Code mode reads the slots from one watch of `pi.live`, armed once the script
first waits only on nested calls and stopped when the attempt ends; each slot is
found by its task ID (the slots' task IDs ascend, section 8.2). A commit whose
operations set no nested slot `sleeping` or `waiting` (running output, details, a
call that starts or ends) is dropped by its operations. The rule is checked when
a call is admitted, after a journal commit, and after a commit that may have
parked a call, synchronously once the watch is armed: the calls not yet seen
parked are read in order up to the first that is not, so each call is read about
once whatever order they park in, and once all were seen, all are read again
before the park is decided. A sequential script of fast calls reads one slot per
call and 200 parallel calls one in all; a script that never waits only on nested
calls arms no watch, and one that never parks is never replayed.

The first decision to park wins, at the point the whole rule holds: stopping the
VM finishes the run, so from then on nothing is launched, journaled, or
delivered, results that still arrive are dropped (the next attempt reads them by
key), and no `result` is written. Parking aborts no nested call and not the
call's own context; a Stop that arrives meanwhile still aborts the call. A
nested call that wakes or ends after the decision only makes the wait end at
once (section 5.5).

A wake runs `execute()` again (section 8.4), which replays the script as a rerun
does: the journal in its committed order, then the held calls checked against
their keys. The held calls whose nested call is already terminal ended while no
VM ran, so no VM has observed them. Which ended is read at one point: the keys'
tasks first, then their records together in one transaction, so the batch is a
state that existed. They are journaled and delivered
first, in one batch, in the order their tasks ended (`endedAt`, then call ID for
calls that ended at the same time); the others launch after them. So with
`Promise.race(calls)`, of two calls answered while the script was parked the one
answered first wins. The script then goes on and may park again, on the calls
still outstanding and those it made since. Every park and wake costs one replay
of the journal, never of a completed nested call's effect.

A script with `timeout_ms` parks only with a timer beside its calls, since a park
is a sleep or a wait, not both: its first park creates a `pi.codemode.deadline`
task owned by the call, under the key `deadline`, sleeping until the start data's
`deadline`, and every park adds it to `on`; the deadline is the original one,
never moved by a park. When it fires, the call wakes, finds its deadline passed,
and ends before starting a VM, with "Script timed out: its deadline passed while
it was not running." as the script's own failure; nothing runs again, and its
cleanup aborts the parked nested calls. As for any failed script, the result lists
the calls already made ("they are not undone"), in its text and its `details`:
they are read from their nested calls' keyed records at one point, in one
transaction, a call without a result is `cancelled`, and their truncation notices
and a note on generated images the script did not show come with them. Its text
is cut to `max_output_tokens` like any result's, the full text in a file
(`details.fullOutputPath`). The commit that stores the call's `result`, whatever ends it, first disarms the task
with a private signal, so a finished call never waits for the timer as
`completing`; the call finds the task by its key whatever is installed, so a
reload without the deadline definition disarms it too (the task takes the signal
when its definition is back). An abort or a failed or cut-off call reaches it by
the cascade. The task comes with `createCodemodeExtension()`: with the code mode
tool installed alone, a timed script does not park (an untimed one does), and
one whose deadline task ended on its own before the deadline came, aborted or
faulted, stops parking and keeps its VM's own deadline. A timed parked script
keeps `wake().at` set until its deadline task ends.

## 8. Built-in tasks

The initial implementation provides:

| kind | responsibility |
|---|---|
| `pi.generation` | prepare system prompt and tools, request or poll model, retry, classify response |
| `pi.tool` | validate, hook, execute, persist output and details, append result |
| `pi.compaction` | select a transcript range, summarize, place a headed summary |

Generation uses `HarnessOptions.models` without a Durable-specific model adapter. It
resolves `models.getModel(ref.provider, ref.modelId)`, builds a pi-ai `Context`
from the prepared prompt/messages/tools, and calls `models.streamSimple()` with
the task invocation's abort signal, the agent's thinking level, and the
settings' stream options. Deferred
continuation calls `models.fetchDeferred()` and `models.cancelDeferred()` with
that same model and signal. Missing models and synchronous/streamed pi-ai errors
are classified into the durable generation outcomes below.

Generation and tool progress are throttled document commits, deferred
(section 4.1): watches see each at once, and Storage gets them with the next
commit that reads `pi.live` or within `settings.progress.persistWithinMs`
(default 1,000 ms). A crash may lose the throttle window plus what was not
stored yet: a stream that crashes before its first store leaves no aborted entry,
and that attempt's usage is not recorded. Recovery converts stored partials
to normal interrupted/aborted transcript entries, clears presentation state,
and then retries or terminates according to the task phase. Retry deadlines,
attempts, compaction, and tool progress are current document state for late
joiners; completed-attempt usage/accounting is an entry or terminal detail.
Truncation and spill paths are tool diagnostics (section 7.3).

Compaction changes model context by appending a summary entry with a head. It
does not delete transcript history.

### 8.1 Built-in entries

Built-in entry kinds carry no `data`, except `pi.tool-result`, whose token is
`Entry<{ diagnostics: ToolDiagnostic[] }>`; every tool result carries `data`,
with an empty list when it has no diagnostics (section 7.3), and
`pi.compaction`, whose token is `Entry<{ reason: CompactionReason }>`. Each kind
is exported as an `Entry` token.

| kind | `model` | written by |
|---|---|---|
| `pi.user` | `[UserMessage]`, timestamp from the Harness clock at admission or placement | submissions, `onYield` continuations |
| `pi.assistant` | `[AssistantMessage]` with any stop reason | generation |
| `pi.system` | `[SystemMessage]` with `content: ""` (section 7.4) | generation preparation |
| `pi.tool-result` | `[ToolResultMessage]` | tool tasks; generation for calls an aborted round never started |
| `pi.reset` | absent, or `[UserMessage]` with the handoff text; always `head: "self"` | `reset()`, generation `tools` phase for `handoff` |
| `pi.compaction` | `[UserMessage]` with the wrapped summary; `head` is the first kept entry | compaction tasks (section 8.7) |

Every generation response becomes a `pi.assistant` entry: answers, failed attempts
with their error text and usage, and converted partials with stop reason
`aborted`. Context derivation (section 2.1, rule 9) keeps failed and aborted
messages out of later requests, so no separate usage or notice kind exists.

### 8.2 Live document

```ts
type LiveState = {
  /**
   * Run control (section 6); present exactly while the conversation is busy. `turns` counts the run's tool rounds,
   * which `AgentState.maxTurns` bounds (section 8.5); an `onYield` continuation starts it over (section 8.3).
   */
  run?: {
    taskId: TaskId;
    /** Placed inputs, settled when the run ends; `[]` once it answered and waits for its after-run tasks. */
    inputs: SubmissionId[];
    turns: number;
    /**
     * The run's first entry, where `afterRun` hooks start reading (section 8.3): the first one the boundary that
     * started it placed, a write's or an input's; a continue's `runFailure.first`; otherwise the run's first
     * tool-calling answer. A run started before it was recorded may lack it and gets its answer instead.
     */
    first?: EntryId;
    /**
     * The run answered and waits for the tasks its `afterRun` hooks asked for, listed once created (section 8.3).
     * `summary` is how it answered, which its end reports (section 8.8); a run held by an earlier version has none.
     */
    afterRun?: { tasks?: TaskId[]; summary?: RunSummary };
    /**
     * The answer's entry and the tasks an `onYield` hook asked for, while they decide whether it stands (section
     * 8.3); the inputs stay open meanwhile.
     */
    yield?: { answer: EntryId; tasks: TaskId[] };
  };
  /** Presentation of the current generation attempt. */
  generation?: {
    attempt: number;
    /** Committed throttled partial of the in-flight response. */
    message?: JsonRepresentation<AssistantMessage>;
    /**
     * Durable backoff before the next attempt: scheduled `from` (the scheduling commit's `now`), due `at`, so a client
     * that joins during it can show how much of it has passed.
     */
    retry?: { from: number; at: number; error: string };
    /** Provider-side deferred response being polled. */
    deferred?: { pollAt: number };
  };
  /**
   * Nested calls of running tool calls (section 7.3), in creation order, so a parent precedes its children and task
   * IDs ascend.
   */
  nestedTools?: {
    /** `<parentCallId>/<key>`: the call's ID, unique because keys contain no `/`. */
    callId: string;
    parentCallId: string;
    /** The calling tool task, model-issued or nested; the Harness relates slots by task ID. */
    parentTaskId: TaskId;
    taskId: TaskId;
    name: string;
    /** The call's arguments, unbounded; once it executes, those it runs with, after repair, hooks, and coercion. */
    arguments: JsonObject;
    /** `sleeping` or `waiting` while the call is parked (section 8.4). */
    status: "pending" | "running" | "sleeping" | "waiting" | "done";
    output?: string;
    droppedBytes?: number;
    droppedLines?: number;
    details?: JsonValue;
    diagnostics?: ToolDiagnostic[];
    /** Once done: how the call ended, with up to 500 characters of error text; the result is not here (section 7.3). */
    summary?: { isError: boolean; durationMs?: number; usage?: Usage; error?: string };
  }[];
  /** The current tool round in call order, from the tool-calling answer until the generation's `tools` phase ends it. */
  tools?: {
    callId: string;
    name: string;
    /** Absent for a call not started yet (sequential round, `pending`). */
    taskId?: TaskId;
    /** A call to a tool its request did not offer: its task settles `tool_unavailable` without running anything. */
    unoffered?: true;
    /** `sleeping` or `waiting` while the call is parked at its gates or in `execute()` (section 8.4). */
    status: "pending" | "running" | "sleeping" | "waiting" | "done";
    /** Retained running output and what the bounds dropped. */
    output?: string;
    droppedBytes?: number;
    droppedLines?: number;
    /** Last `details()` value. */
    details?: JsonValue;
    /** Diagnostics recorded through `api.diagnostic()`. */
    diagnostics?: ToolDiagnostic[];
    /** Result entry once done; absent when the tool task faulted or was orphaned. */
    entry?: EntryId;
  }[];
  /** Live compaction tasks in task ID order; absent when none (section 8.7). */
  compactions?: CompactionStatus[];
  /**
   * The newest compaction failure since a compaction last produced a summary (section 8.7), so a client can show it
   * after the task ended.
   */
  compactionFailure?: CompactionFailure;
  /**
   * Why the newest run ended without an answer, so a client can show it after the run ended. Set in the commit that
   * ends the run; removed when a later commit starts a run.
   */
  runFailure?: RunFailure;
};

/** The newest run that ended without an answer. */
type RunFailure = {
  /** The run's task at its end. */
  taskId: TaskId;
  /** The run's inputs, settled `unanswered`. */
  inputs: SubmissionId[];
  reason:
    | "model_error"
    | "no_model"
    | "aborted"
    | "reset"
    | "faulted"
    | "orphaned"
    | "interrupted"
    | "restart_limit"
    | "nothing_to_answer"
    | "turn_limit";
  /**
   * `model_error`: the error text; `no_model`: which model is missing; `faulted`: the error message; `orphaned`: why
   * the task could not run (`missing_task`, `task_too_old`, `migration_failed`); `interrupted` and `restart_limit`:
   * what was cut off, and how often; `turn_limit`: the tool rounds the run took, `"1 turn"` or `"N turns"`.
   */
  detail?: string;
  /** The failed run's `run.first`, which a continue takes over. */
  first?: EntryId;
};

type CompactionFailure = {
  taskId: TaskId<CompactionResult>;
  /** What started the compaction that failed. */
  trigger: CompactionReason;
  /** The failed or faulted outcome's error message, or why the scheduler orphaned the task. */
  error: string;
};

type CompactionStatus = {
  taskId: TaskId<CompactionResult>;
  /** What started it: `compact()`, a threshold, or a context overflow. */
  trigger: CompactionReason;
  /** Whether a generation waits for it: a compaction the generation owns. */
  blocking: boolean;
  attempt: number;
  /** Durable backoff before the next summarization attempt: scheduled `from`, due `at`, as `generation.retry`. */
  retry?: { from: number; at: number; error: string };
};
```

| field | value |
|---|---|
| kind | `pi.live` |
| version | `4` |
| scope/history/fork | conversation, `latest`, `initial` |
| `initial()` | `{}` |
| `migrate()` | from version 1: `reason` of each `compactions` status and of `compactionFailure` renamed `trigger`; from versions 1 and 2: `run.turns` set to `0` where it is missing (section 3.6); from versions 1 to 3: a pending `generation.retry` and each `compactions` status's `retry` get `from` set to their `at` (the start is unknown: a backoff shown as due); `run.first`, `run.afterRun` and its `summary`, `run.yield`, `runFailure.first`, and the parked slot statuses are additions and need no step |
| checkpoint | complete base whenever nothing runs: `generation` absent and no `running` tool or nested slot |
| view mount | `docs["pi.live"]` |
| created | with every Harness conversation (section 2.2) |

Nothing runs while idle, at a final boundary, in the commit where generation
hands over to its tool round (every slot is still `pending` or `done`), between
the tools of a sequential round, and whenever no tool of a parallel round is
`running`. A slot holds output only while `running`, a parked one none, so every base is small, and
the stored delta chain spans at most one generation, including its retries and
deferred polls, or the overlapping execution of one round's tools. Retained head output grows by Chord string appends. A sliding tail
usually becomes a front trim plus an append; when Chord's bounded overlap search
finds no shared part, as with highly repetitive output or a window larger than
its 64 KiB scan, the commit writes the retained window as one set. Either way
each commit writes at most one window, and the throttle bounds the rate.

Generation creates `tools` with one `pending` slot per call in the commit that
appends the tool-calling answer; a call its request did not offer is flagged
`unoffered`. A tool task sets its slot `running` (and a nested slot's final
arguments) with a deferred commit (section 4.1) right before its intent commit,
publishes throttled output and details into it with deferred commits, and in its
terminal commit sets
`done` and `entry` and removes `output`, `droppedBytes`, `droppedLines`,
`details`, and `diagnostics`, which the result entry now carries (section 7.3).
The generation's `tools` phase removes `tools`. Slot updates apply only while a slot with the task's
`taskId` exists; without one, the durable partial output, details, and
diagnostics are empty.

A nested slot is pushed to `nestedTools` in the commit that creates its task,
with the arguments the caller passed, runs like a tool slot, gets the arguments
it executes with in its intent commit when they differ (a model-issued call's
are in its assistant entry), and in its terminal commit becomes `done`, with its progress
removed like a tool slot's and its `summary` set, enough for a status line; its
result is in the caller's `NestedCallDoc`, never in `pi.live` (section 7.3). When any call settles, its terminal commit
removes the nested slots below it, transitively by `parentTaskId`; its
left-running nested calls were aborted first. `endRun` and the generation's
`tools` phase remove `nestedTools` with `tools`.

A compaction's status is added in the commit that creates the task and removed
in the commit that decides its outcome: the task's own outcome commit, even when
that outcome holds as `completing` (section 5.5), or the scheduler's cleanup
(section 5.4).
It stays small: the summary text lives in the task's placement, never here. Partials are
normalized to strict JSON before assignment. Every terminal path of a run task
removes `run`, `generation`, and `tools` in the commit that settles the run's
inputs. A run that answered while `afterRun` hooks are selected is the one
exception: the answer's commit settles its inputs and removes `generation` and
`tools`, and `run` stays, with `run.afterRun` set, until the run ends after its
after-run tasks (section 8.3). An answer whose `onYield` hook asked for tasks
is the other: its commit removes `generation`, and `run` stays with its inputs
open and `run.yield` set until the tasks are terminal. Every exit of such a run
but a continuation settles the inputs `done` with `run.yield.answer`, the
scheduler's cleanup (section 5.4) included, and records no `runFailure`.

A parked call's slot is `sleeping` or `waiting`: the park's commit stores the
latest buffered details and diagnostics and removes `output`, `droppedBytes`,
and `droppedLines`; details and diagnostics stay across runs (section 8.4).

A run that ends without an answer records why in `runFailure`, in the commit
that settles its inputs `unanswered`:

| reason | the run ended because | input settlement |
|---|---|---|
| `model_error` | the response failed after any retries, or a blocking or overflow compaction it needed failed; `detail` is the error text | `model_error` with the text |
| `no_model` | no model is configured, or the configured one is not available; `detail` names it | `no_model` |
| `aborted` | its task was aborted (`Conversation.abort()`, `abortTask()`); `detail` says when its abort handler was cut off `restartLimit` times (section 5.4) | `aborted`, with that detail |
| `reset` | a queued reset started a new context at the post-tools boundary (a tool's handoff continues the run) | `reset` |
| `faulted` | the scheduler faulted its task (section 5.4); `detail` is the error message | `faulted` with the message |
| `orphaned` | its task was aborted while no definition could take it; `detail` is the reason | the reason |
| `interrupted` | the host stopped while the model was answering, with no retry left (section 8.3); `detail` names the attempt | `interrupted` with the text |
| `restart_limit` | its generation was cut off `restartLimit` times in a row (section 5.4), also while an interrupted request was charged; `detail` says in which phase | `restart_limit` with the text |
| `nothing_to_answer` | its generation found a context that does not end in a user message or tool results, system messages aside, such as a continue after an answer (section 8.3); no `detail` | `nothing_to_answer` |
| `turn_limit` | a tool round reached the conversation's `maxTurns` and ran its tools (section 8.5); `detail` is the run's count, `"1 turn"` or `"N turns"` | `turn_limit` with the count |

The next commit that starts a run removes it. A run started in the same commit,
the queue's next run under `afterFailedRun: "continue"` (section 6) or after a
reset, keeps it, so the failure is shown until a later run starts. A run that
ends with an answer, including a round whose tools all ask to terminate, leaves
it alone; so does one that answered and then ends without its after-run tasks
(aborted, orphaned, or cut off): it answered. A run that fails copies its
`first` into `runFailure.first`, so a continue reads the failed run's history
too. Inputs settled without a run (withdrawn, stale, aborted while
queued, `run_failed`) are not run failures; their submission records say why. `tx.settleSubmission()` stages each input's new status
and resolves the transaction's latest candidate submission record, falling back
to committed state, during assembly, like task-document validation (section 3.3),
so it is not a caller table read and works after the commit's first table write.

The streamed fields, `generation.message` and a running slot's `output`,
`droppedBytes`, `droppedLines`, `details`, and `diagnostics`, are written by
deferred commits (section 4.1). Every commit that derives anything from them or
clears them acquires `pi.live`: converting a partial into an aborted entry,
settling a tool from its slot, handing a generation over to its tool round,
ending a run, and clearing a safe rerun's progress. It therefore stores them
first, with its own changes, and after a crash Storage holds a `pi.live` its
memory had: control fields as of the last normal commit, streamed fields as of
the last store. Recovery's own conversions and clears are normal commits, so a
second crash never converts the same partial twice.

### 8.3 Generation

```ts
type GenerationInput = {};
type GenerationCheckpoint =
  | {
      phase: "prepare";
      attempt: number;
      /** The blocking compaction this generation waited for; it starts no other compaction. */
      compacted?: TaskId<CompactionResult>;
      /** Error text of the overflow that started `compacted`; checked once when `prepare` resumes. */
      overflow?: string;
      /** Set when the blocking threshold started `compacted`; its outcome is checked once when `prepare` resumes. */
      threshold?: true;
    }
  | {
      phase: "request";
      attempt: number;
      compacted?: TaskId<CompactionResult>;
      model: ModelRef;
      thinkingLevel: ModelThinkingLevel;
      streamOptions: ConversationStreamOptions;
      /** Newest entry included in the request. */
      cutoff: EntryId;
    }
  | { phase: "retry"; attempt: number; compacted?: TaskId<CompactionResult>; until: number }
  | {
      phase: "poll";
      attempt: number;
      compacted?: TaskId<CompactionResult>;
      model: ModelRef;
      cutoff: EntryId;
      handle: DeferredHandle;
      pollAt: number;
    }
  | {
      /** Waiting on the round's tool tasks; `waiting` holds this checkpoint (section 8.5). */
      phase: "tools";
      assistant: EntryId;
      tools: TaskId<ToolTaskResult>[];
      /** Calls of a sequential round not started yet, in call order. */
      pending: string[];
    }
  | {
      /** The run answered; its `afterRun` hooks are asked for tasks, again after a crash. */
      phase: "finish";
      run: RunSummary;
    }
  | {
      /** Waiting on the tasks the hooks asked for, which the generation owns; `waiting` holds this checkpoint. */
      phase: "drain";
      answer: EntryId;
      tasks: TaskId[];
    }
  | {
      /** The round is complete; waiting on the tasks its `afterTools` hooks asked for. */
      phase: "afterTools";
      assistant: EntryId;
      tools: TaskId<ToolTaskResult>[];
      tasks: TaskId[];
    }
  | {
      /** The answer is appended and the inputs are open; waiting on the tasks its `onYield` hook asked for. */
      phase: "yield";
      answer: EntryId;
      tasks: TaskId[];
    };
type GenerationResult = { entryId: EntryId };
```

`pi.generation` is version 3 and starts at `{ phase: "prepare", attempt: 1 }`;
`migrate` keeps older records as they are. Version 2 keeps calls to tools not offered
in a sequential round's `pending`, flagged `unoffered` in their slots (section
8.5), which a version 1 Harness would start as tool tasks without the flag, so
it leaves version 2 blocked (`task_too_old`); the `finish` and `drain` phases
below are version 2 as well. Version 3 adds the `afterTools` and `yield`
phases.
The run's inputs live in `pi.live.run`, not in the task input.

- `prepare` runs section 7.4 with the phase's agent resolution and resolves
  the settings once. When the agent has no model or `models.getModel()` does
  not know it, the task fails with `no_model`. When it resumes with `overflow`
  and its compaction did not complete with an `entryId`, the run fails with
  `model_error` and the overflow text as detail. When the committed model
  context does not end in a user message or tool results, system messages
  aside (it is empty, or ends in an answer, as for a continue after one), the
  run fails with `nothing_to_answer` before any section is rendered or request
  sent. Only roles count: a `length` answer with only text ends the context,
  while one with tool calls is followed by the error results synthesized for
  its calls (section 2.1), so a continue answers those. Otherwise one commit appends
  the planned `pi.system` entry, if any, and moves to `request` with the new tail as
  `cutoff`, the agent's model and thinking level, and the settings' stream
  options. These stay fixed for this request attempt; a retry prepares again. `compacted` carries over to
  `request`, `retry`, `poll`, and the next `prepare`.
- Before that commit, `prepare` checks the compaction thresholds (section 8.7)
  when the compaction policy (section 8.7) is enabled, the model's
  `contextWindow` is positive, and `compacted` is absent. The estimate starts at
  the newest assistant message in the committed model context whose entry was
  appended after the head marker (all qualify without one) and whose usage is
  nonzero: pi-ai `calculateContextTokens()` of its usage, plus pi-ai
  `estimateMessageTokens()` of every context message after it and of the planned
  system message. Its request included the marker, because a head is placed
  only while no request is in flight. Without such a message, every message is
  estimated. Both thresholds apply only when range selection finds a cut.
  - Above `contextWindow - reserveTokens`, the blocking threshold: instead of
    appending, one commit creates a compaction owned by the generation with reason
    `threshold`, adds its status, and commits `waiting` on it with `allSettled`
    and checkpoint `{ phase: "prepare", attempt, compacted, threshold: true }`.
    When `prepare` resumes, it reads the compaction's outcome once. If the
    compaction completed, with or without a summary (nothing to compact, or
    declined), `prepare` continues and sends the request. If it failed,
    faulted, was orphaned, or was aborted directly, the generation fails with
    `model_error` without a request, and its inputs settle `unanswered` with
    detail `Compaction failed: <error>` (`Compaction was aborted` for an
    abort). A failed compaction leaves a context above the blocking threshold,
    where a request would at best leave no room for the answer.
  - Above `contextWindow - reserveTokens - backgroundTokens` with
    `backgroundTokens > 0` and no compaction status in `pi.live`: the commit that
    moves to `request` also creates a background compaction, owned by the
    conversation, with reason `threshold`, and adds its status. The generation
    does not wait for it. The settings' retry policy is read when the
  attempt's result is classified, because it governs the next attempt (section
  7.1).
- `request` and `poll` resolve the checkpoint's model through
  `models.getModel()`; an unknown model fails the task with `no_model`, like
  `prepare`. `request` converts a leftover partial (below) before it resolves
  the model.
- `request` first converts a committed partial left in `pi.live` by an
  interrupted attempt into an aborted `pi.assistant` entry, and sets
  `pi.live.generation` to the attempt with a deferred commit (section 4.1), which
  the conversion makes immediate. When the host died
  while this request was in flight (the record's `restarts`, section 5.4), the
  attempt failed: that commit also either sleeps at `retry` until
  `now + retryDelayMs(policy, attempt)`, with `pi.live.generation.retry` from `now` saying
  "The host stopped while the model was answering, on attempt N", when the
  retry policy allows another attempt, or settles the inputs `unanswered` and
  ends the run with `runFailure` reason `interrupted` and that text, failing the
  task. A request a close stopped is not counted and is sent again, below. A
  `poll` whose fetch was in flight is charged the same way ("The host stopped
  while the deferred answer was fetched"), checked before its `pollAt`, which a
  replacement host's clock may not have reached: its `retry` keeps the deferred
  response and polls it again as the next attempt instead of sending another
  request, and a run that ends instead cancels it, as the abort handler does.
  A generation asleep in `retry` or `poll`, or waiting for its tools, is not
  running and never charged. Past `restartLimit` the run ends `restart_limit`
  instead (section 5.4). Otherwise it streams the
  model context through `cutoff` with the invocation signal, the thinking level
  as `reasoning` (omitted for `off`), the conversation's persisted provider
  `sessionId`, and the pinned `streamOptions`, committing throttled partials at
  most every `settings.progress.partialIntervalMs` (default 100 ms), deferred
  (section 4.1), so Storage gets them at the next commit that reads `pi.live`
  or within `settings.progress.persistWithinMs`.
  Before streaming, the `beforeRequest` chain may
  replace the messages for this request only. Once pi-ai has built the provider
  request body, the `beforeProviderRequest` chain may replace it, again for this
  request only; it runs each time pi-ai builds a body. After a close, recovery resends
  the same committed messages with the same pinned model, thinking level, and
  stream options, and reruns `beforeRequest`; after a crash the attempt is
  charged instead, as above.
- `afterResponse` observes every terminal message, from `request` or `poll`,
  before classification; a still deferred result is not terminal.
- Before classifying, the handler stops the partial throttle and awaits any
  partial commit in flight, so no stale partial lands after the outcome. The
  terminal message is classified in one commit that also clears the partial:
  - `stop`/`length`: before the commit, the `onYield` chain runs; the first
    result wins. When it is `{ tasks }` and a requested task passes the
    checks below, the commit appends the answer, keeps `run` with its inputs
    open, records `run.yield = { answer, tasks }`, removes `generation`,
    applies no boundary, creates the tasks as children of the generation, and
    waits for them with `allSettled` at `{ phase: "yield", answer, tasks }`;
    the tasks read the answer's entry from `run.yield.answer`, since the hook
    ran before it existed. Otherwise the commit appends the answer and applies the final
    boundary (section 6). With a continuation and no selected user item or
    reset, it appends a `pi.user` entry with the continuation content, creates a
    successor generation, and hands it `pi.live.run`, keeping the inputs open and
    setting its `turns` to `0`: each stretch a continuation starts gets the whole
    turn budget, and bounding `onYield` loops is the extension's job (it reads
    `pi.live.run.turns` and `pi.agent.maxTurns` with `api.snapshot`). The chain runs
    whatever the count.
    Otherwise it settles the run's inputs `done`, removes `run` and
    `generation`, and starts a successor run for the selected user items, if
    any; a dropped continuation is not retried. Both complete with
    `{ entryId }`. Whether a continuation applies is decided from the inbox
    before the boundary places anything: it applies when the inbox holds no
    steer, no follow-up, and no reset.
    When the phase's agent selects an `afterRun` hook and no continuation
    applies, the commit instead appends the answer, settles the run's inputs
    `done`, keeps `run` with `inputs: []` and `afterRun: { summary }`, removes
    `generation`, applies no boundary, and moves to `finish` with that summary,
    `{ reason: "answer", first, answer, last }`: `first` is `run.first`, or the
    answer when the run has none, and `answer` and `last` are the answer.
  - `toolUse` with at least one tool call: the commit appends the assistant
    entry and starts the tool round described below, moving to `waiting` in the
    `tools` phase. A `toolUse` message without calls is classified like `stop`.
  - `error` that pi-ai `isContextOverflow()` recognizes, while the
    compaction policy (section 8.7) is enabled, `compacted` is absent, and range selection finds a cut:
    the commit appends the error entry, removes `generation`, creates a
    compaction owned by the generation with reason `overflow`, adds its status,
    and commits `waiting` on it with `allSettled` and checkpoint `{ phase:
    "prepare", attempt, compacted, overflow }`; the recovery request does not
    count against the retry policy. Any other overflow,
    including a second one, is never retried and fails like the non-retryable
    errors below. A `stop` or `length` response is never classified as overflow;
    the next threshold check handles silent overflow.
  - `error` that `isRetryableAssistantError()` accepts while the settings'
    retry policy allows another attempt (`enabled` and `attempt <= maxRetries`,
    so `maxRetries` counts retries after the first attempt): append the error entry and sleep
    (section 5.6) until `until = now + retryDelayMs(policy, attempt)` at `retry`, with `pi.live.generation.retry`
    `{ from: now, at: until, error }`.
  - any other `error`, or `aborted` without an abort mark: append the error
    entry, settle the inputs `unanswered` with `model_error`, remove `run` and
    `generation`, and fail.
  - `deferred`: sleep until `pollAt = now + (handle.pollAfterMs ?? 5000)` at `poll`.
- `retry` runs once the backoff's sleep is due and returns to `prepare` with the
  next attempt, so agent and settings changes made during the backoff apply.
  Run before `until`, as a record of an earlier version that slept inside a
  running `retry` phase is, it sleeps again with the same checkpoint.
- `poll` runs once due and calls `models.fetchDeferred()`; run before `pollAt`,
  it sleeps again. A still deferred result sleeps until a strictly later
  `pollAt`; any other result is classified as above. A model gone after reopen
  fails `no_model` once the poll is due.
- `finish` asks the `afterRun` hooks with its `run` (section 7.2) and checks
  each requested task off the line, as for every task a hook requests
  (`afterTools`, `onYield`, `afterRun`): its kind must be an installed task that is
  not built-in (`pi.*`), its input JSON, and the installed definition's
  `initial()` must return a JSON checkpoint of one of its phases. A request
  that fails a check is skipped and reported as an `extension_error` of the
  hook that asked for it; the run never fails for one. The task is
  created from the installed definition, not the hook's token, with the
  checkpoint `initial()` returned, so `initial()` runs once. One commit creates
  the tasks as children of the generation, lists them in `run.afterRun.tasks`,
  and commits `waiting` on them with `allSettled` at `{ phase: "drain", answer,
  tasks }`. Without tasks it ends the run at once, as `drain` does. A crash in
  `finish` runs it again and asks the hooks again; nothing was created. Once the
  tasks exist, the hooks are not asked again for this run, and a crash leaves
  the wait and the tasks to resume.
- `drain` runs once every after-run task is terminal, whatever its outcome. One
  commit applies the final boundary (section 6), removes `run`, starts a
  successor run for the selected user items, and completes with
  `{ entryId: answer }`.
- `yield` runs once every `onYield` task is terminal. The first task in
  creation order that completed with a `YieldDecision` whose `continue` holds
  a valid `UserInput` provides the continuation, which applies as a hook's
  `{ continue }` does: only when the inbox holds no steer, follow-up, or reset.
  Without one, the run ends as a `stop` answer ends (`finish` when an
  `afterRun` hook is selected, otherwise the final boundary). One commit
  removes `run.yield` and does either.
- `afterTools` runs once every `afterTools` task is terminal and ends the round
  as the `tools` phase ends it (section 8.5). When any task completed with
  `{ terminate: true }`, the round ends as a round whose calls all asked to
  `terminate`. A completed result that is neither absent (`null`) nor an
  `AfterToolsDecision` is reported as an `extension_error` and ignored; other
  outcomes are ignored. A task answers the run otherwise by submitting a steer
  (`whenBusy: "steer"`) in its terminal commit, which the round's boundary
  places. A crash before the tasks exist asks the hooks again; after, it
  resumes the wait.
- `finish`, `drain`, and `yield` check the restart count like every phase (section 5.4).
  At the limit the run ends `completed` with the answer, without its tasks,
  without a `runFailure`, and without the final boundary, so queued items stay
  queued as after a failed run; the scheduler reports it `task_interrupted`;
  in `yield` its inputs settle `done` with the answer. In `afterTools` the
  limit ends the run with `restart_limit`, as in `tools`.
- The abort handler calls `models.cancelDeferred()` in `poll` when the model is
  known (a failure is reported), converts a committed partial, settles the inputs `unanswered` with
  `aborted`, removes `run` and `generation`, and ends `aborted`. In `finish` and
  `drain` the run answered already: the handler runs after the after-run tasks
  are terminal (section 5.5), removes `run`, and records no `runFailure`; the
  inputs stay `done`. In `yield` it answered too: the handler settles the
  inputs `done` with `run.yield.answer`.

`onYield` tasks and `afterRun` tasks are different moments. `onYield` tasks
decide whether the answer stands, while the inputs are still open: one decider
wins, and it can send the agent back to work in the same run. `afterRun` tasks
run after the inputs settled `done`, only when no continuation applied, every
hook's tasks concatenated, and they can only start new work.

A tool round starts in the commit that appends the tool-calling answer:

1. The offered tools are replayed with pi-ai `getCurrentTools()` from the
   committed model context through `cutoff`: `request` already holds it, and
   `poll` derives it again.
2. Every call gets a `pi.tool` task owned by the generation, in call order, with
   input `{ assistant, callId }`, plus `unoffered: true` (also on its slot) for a
   call to a tool not offered, which settles `tool_unavailable` without resolving
   the name (section 8.4). The round is sequential when the settings'
   `toolExecution`, read as the round starts, is `sequential` or any offered called
   tool, resolved from the phase's agent as the tool task resolves it (section
   7.3), has `executionMode: "sequential"`: then only the first call gets its
   task now and the rest wait in `pending`. Otherwise every call gets its task at
   once and they run in parallel. The checkpoint's `tools` lists the tasks
   created so far and grows by one per started sequential call, while
   `pending` shrinks.
3. The generation commits `waiting` on its tool tasks with `allSettled` and the
   `tools` checkpoint (section 8.5); `pi.live.run` stays with it.
4. `pi.live.tools` receives the round's slots (section 8.2), `generation` is
   removed, and `pi.live.run.turns` grows by one; a run without `first` gets the
   tool-calling answer as its first entry.

Input and continue submissions settle `unanswered` with one of these reasons:
`no_model`, `model_error` (detail: provider error text), `nothing_to_answer`,
`turn_limit` (detail: the turn count, section 8.5), `aborted`, `faulted` (detail: error message), or an orphaning blocked reason
(section 5.4). Fault and orphan
settlement convert a committed partial into an aborted `pi.assistant` entry,
like the abort handler.

### 8.4 Tool

```ts
type ToolTaskInput =
  | { kind: "model"; assistant: EntryId; callId: string }
  | { kind: "nested"; parent: TaskId; parentCallId: string; key: string; call: ToolCall; progress?: false };
type ToolTaskCheckpoint =
  | { phase: "call" }
  /** Intent: `execute()` runs in the phase that commits it; reached as a phase only by recovery. */
  | { phase: "execute"; arguments: JsonObject; replay: "safe" | "unsafe"; wake?: WakeReason; checkpoint?: JsonValue }
  /** The call is parked; its `sleeping` or `waiting` state holds this checkpoint. */
  | { phase: "parked"; arguments: JsonObject; replay: "safe" | "unsafe"; checkpoint?: JsonValue };
type ToolTaskResult = { kind: "model"; entryId: EntryId; control?: ToolControl } | { kind: "nested" };
```

`pi.tool` is version 5 and starts at `{ phase: "call" }`; `migrate` gives a
version 1 input `kind: "model"` and keeps a version 2 input (version 3 added
`unoffered`) and older checkpoints (version 4 added `parked` and the optional
fields of `execute`; version 5 the nested input's `namespace` and the checkpoints'
`tool`), and readers treat a terminal result without `kind` as a
model-issued call's. A call flagged `unoffered` resolves no tool: `call` settles
it `tool_unavailable` and the abort handler does too. A model-issued call's input stays small
because the terminal record keeps it; the call is read from the assistant
entry. A nested call (section 7.3) carries its call, since no entry holds it,
and settles differently: its result commit records the result's `usage`
(section 8.6), writes its result for programs to the caller's
`NestedCallDoc` (section 7.3), with the tool's `subject()` of the call's
final arguments when it reached intent (section 7.3, "Subjects"), marks its
nested slot `done` with its summary, appends no entry, and ends with `{ kind: "nested" }`; `control` does
not apply.
Below, `{ entryId }` is a model-issued call's result.

- `call` reads the call with `runtime.entry()`, resolves the tool among the
  phase's agent `tools` (section 7.3), validates
  the arguments with pi-ai
  `validateToolArguments()`, runs the `beforeTool` chain, and validates again
  (section 7.3). A `sleep` from the chain parks the call at its gates: one
  commit sets the slot `sleeping` and commits `sleeping` at `{ phase: "call" }`,
  and every wake runs `call` again from the top (section 7.2); a sleep the
  commit refuses ends the call `invalid_park` like a block. Otherwise a deferred
  commit sets the slot `running`; one commit then
  records intent: it moves to `execute` with the final arguments and the tool's
  replay policy. After a crash the slot may still show `pending` while the task's
  checkpoint is `execute`; a safe rerun sets it `running` again. The
  same handler executes the tool, runs the `afterTool` chain, and commits the
  result; it builds `api.env` with `HarnessOptions.env` right before executing
  (section 2.2). A tool that does not resolve, invalid arguments, or a block
  runs the `afterTool` chain on the corresponding error result and commits it
  instead, without intent.
- When `execute()` returns a `ToolPark` (section 7.3), the handler closes the
  call's nested-call admission and lets admitted commits land, stops the
  progress throttle, and awaits the commit in flight. One commit then stores
  the latest buffered details and diagnostics (settling pending `details()`
  promises), sets the slot `sleeping` or `waiting` and clears its output,
  writes the checkpoint `parked`, and commits the park's `sleeping` or
  `waiting` state. A park that breaks a rule settles an `invalid_park` result
  instead and ends `failed`. When the park's commit is refused because the call
  was abort-marked meanwhile, the invocation runs `cancel` with `api.checkpoint`
  set to the park's checkpoint, in a context only the Harness's close cancels,
  before it ends. The park is not stored, so a crash before that `cancel`
  finishes leaves the call in `execute`: for a first run (no `wake`) the abort
  handler runs no `cancel`, and the tool's own idempotency key is the only way
  to its work (section 12); for a woken run it runs `cancel` with the checkpoint
  of the previous stored park.
- `parked` runs when the reservation wakes the call, with its `wake`. It
  resolves the tool as `call` does; a tool that no longer resolves settles a
  `tool_unavailable` result without `cancel` and ends `failed`, so work the
  call owns, which nothing supervises any more, is aborted, and the failure is
  reported. Otherwise it commits intent, `execute` with the arguments, the
  current replay policy, the wake, and the checkpoint, with the slot `running`
  by a deferred commit, and runs `execute()` with `api.wake` and
  `api.checkpoint` set in the same handler: a result settles the call, a park
  parks it again. Code mode parks this way while its script waits only on parked
  nested calls, and its woken `execute()` replays the script (section 7.6); a
  crash during that replay leaves `execute` with the wake, and the replay-safe
  rerun replays again.
- `execute` is reached only by recovery. When both the stored and the current
  policy, resolved as in `call`, are `safe`, it executes again with the stored
  arguments, wake, and checkpoint, without `beforeTool`, and settles like
  `call`; the rerun clears the slot's running output, and also its details and
  diagnostics unless the run was woken. Otherwise it runs `cancel` first when
  the run was woken (the stored `wake` is set), then commits an
  `interrupted` error result from the slot's durable partial output, details, and
  diagnostics, after the `afterTool` chain, and ends `failed` with `{ entryId }`.
  A close and a crash both leave `execute`, so a replay-unsafe run is never
  repeated. Either way, a task cut off `settings.restartLimit` times ends with a
  `restart_limit` result instead (section 5.4), also after the chain.
- The result commit bounds the content, appends the diagnostics block (section
  7.3), appends one `pi.tool-result` entry with `model: [{ role: "toolResult",
  toolCallId, toolName, content, details, isError, durationMs, timestamp }]` and
  `data: { diagnostics }`, marks the slot `done`, and
  completes with `{ entryId, control }`. An `isError` result still completes.
  `durationMs` of every result the task writes, and of its nested result and
  slot summary, is the span from the task's `startedAt` to the result commit on
  the Harness clock: gate waits, parks, crash downtime, and reruns included. A
  record without `startedAt`, written by an earlier version, gets how long
  `execute()` took in its last attempt, and none when it did not execute.
- A throw from `execute()`, or from `HarnessOptions.env` building its
  environment, becomes a `tool_error` result and the task ends
  `failed` with `{ entryId }`; once the invocation is signalled it propagates
  instead. Ending `failed`, like `aborted`, records cancellation intent (section
  5.4), so conversations the call owns, which nothing supervises any more, are
  aborted. A returned `isError` result still completes, and its call's owned work
  survives. Either way the run continues with the result entry. A tool task whose
  owned conversations still have ordinary work when it commits its result holds
  `completing` with the result entry already written (section 5.5); the
  generation resumes only when the tool task is terminal.
- The abort handler first runs `cancel` when the checkpoint is `parked`, or
  `execute` with `wake` (a woken run that was cut off, aborted before
  `execute()` was entered, or abort-marked after a restart), on every attempt;
  for a tool that no longer resolves it reports that the call was not
  cancelled. It then commits an `aborted` error result from the slot's durable
  partial output, details, and diagnostics, after the `afterTool` chain, and ends
  `aborted` with `{ entryId }`. A restart mark's message names the phase the
  call was in: interrupted in `execute`, parked in `parked`, not started in
  `call`. A `cancel` that hangs holds Stop, as a slow `afterTool` does. The scheduler faults a task whose abort handler
  was cut off `restartLimit` times, without a result (section 5.4), so the last
  attempt it runs, at `restartLimit - 1` restarts, skips the chain.
- Each run of `execute()` starts with empty output; details and diagnostics
  stay in the slot across a park and its next run, which adds to them, so a
  result that omits `details` gets the newest value and the result's
  diagnostics are the slot's. A nested call with `progress: false` writes none
  to its slot, so none carry over. `beforeTool` runs before intent and never
  again once intent is committed; `afterTool` runs on the final result; neither
  sees a park.
- Every result the task writes passes the `afterTool` chain: the slot is read
  before the result commit, since hooks run outside commits, and does not change
  while the tool does not run. A result the Harness wrote itself is then bounded
  with the tool's output limits (the defaults when it did not resolve), gets a
  truncation diagnostic when that dropped content (a slot's truncation
  diagnostic stays only while the hooks keep its output), and loses any
  `structuredOutput`, except that a nested call the chain turns into a success
  gets its bounded output as value, as a schema-less tool's success does
  (unless the tool declares a schema, section 7.3); `control` applies only when
  the task completes. Once the
  task's restarts exceed `settings.restartLimit`, the chain no longer runs,
  since it may be what keeps cutting the task off. Results that no tool task
  writes never pass it: the generation's `aborted` results for calls a
  sequential round never started (section 8.5), a nested call's fallback result
  (section 7.3), and a missing result synthesized in context (section 2.1).

### 8.5 Tool rounds

The generation resumes in its `tools` phase once every tool task it waits on is
terminal. In a sequential round with calls left in `pending`, one commit creates
the next call's owned tool task and waits on it again with the shorter `pending`.
Otherwise it asks the `afterTools` hooks with the round's result entries from
the `pi.live.tools` slots. When they request tasks, one commit creates them as
children of the generation and waits for them with `allSettled` at
`{ phase: "afterTools", assistant, tools, tasks }` (section 8.3), which ends
the round below once they are terminal. Otherwise, and in that phase, it reads
the tool records with `runtime.getTask()` and commits once:

- It edits the conversation's stored `pi.agent` `tools` and `modelTools` for
  every `addTools` name: an array gets the name appended unless it holds it
  already, and `{ remove }` loses the name. An unset `tools` already enables
  every tool, and nothing is written for it. An unset or object `modelTools`
  also gets the name appended to its `add`, which loads a deferred tool and has
  no effect for others. Names are written without consulting the registry, so a
  tool that is not registered now is offered once it is again. The next
  preparation offers the tool when it resolves and the model may call it.
- When any result requests `handoff`, it first appends the `pi.reset` entry of
  the last one in call order and advances the boundary's active range start to
  it, so the boundary below places its writes and user items after the handoff
  text, and a queued head write targeting an entry before it is stale.
- When every result of the round requests `terminate`, or an `afterTools` task
  completed with `{ terminate: true }`, it settles the run's
  inputs `done` with the tool-calling answer, removes `run` and `tools`, and
  applies the final boundary. When the phase's agent selects an `afterRun`
  hook, it keeps `run` instead and moves to `finish` (section 8.3) with
  `{ reason: "terminate", first, answer, last }`: `answer` is the tool-calling
  answer and `last` the newest of the round's result entries and the handoff's
  reset; the final boundary waits for the run's end.
- Otherwise, when the run's `turns`, counted in the commit that started the
  round, reached the phase agent's `maxTurns`, the run ends as a failed run
  (section 6): its inputs settle `unanswered` with `turn_limit` (detail: the
  count), `runFailure` records it, `afterFailedRun` decides the queued items, and
  the generation still completes with `{ entryId }`. A continue resumes it on the
  round's results (section 6).
- Otherwise it removes `tools` and applies the `postTools` boundary. When that
  boundary placed a queued reset, which wins over a handoff written before it,
  the run's inputs settle `unanswered` with `reset` and selected user items
  start a successor run (section 6). Otherwise selected steer IDs join
  `pi.live.run`, and it creates the next generation, owned by the conversation,
  and hands it the run; after a handoff, that generation prepares and requests
  in the new context.

It completes with `{ entryId }` of the tool-calling answer. Its abort handler
runs only after its tool tasks are terminal (section 5.5). For every call still
in `pending`, which never started, it appends an `aborted` error result
(`tool_unavailable` for an `unoffered` one), without `afterTool`; a
started call whose task faulted or was orphaned keeps
its `done` slot without an entry (section 8.2). It then settles the inputs
`unanswered` with `aborted`, removes `run`, `generation`, and `tools`, and ends
`aborted`. `abortTask()` on the generation therefore aborts its whole round.

### 8.6 Usage

```ts
type UsageState = {
  /** Assistant entries and compaction summarization attempts, keyed `provider/modelId`. */
  models: Record<string, Usage>;
  /** Tool results, keyed by tool name; their usage has no model identity. */
  tools: Record<string, Usage>;
};
```

| field | value |
|---|---|
| kind | `pi.usage` |
| version | `1` |
| scope/history/fork | conversation, `latest`, `initial` |
| `initial()` | `{ models: {}, tools: {} }` |
| checkpoint | complete base on every change |
| view mount | `docs["pi.usage"]` |
| created | with every Harness conversation (section 2.2) |

`pi.usage` is the ledger of the conversation's own spend. Every built-in writer
of a `pi.assistant` entry adds its message's `usage` to `models` under the
message's own `provider/model`, and every writer of
a `pi.tool-result` entry with `usage` adds it to `tools`, in the same commit, as
does the result commit of a nested call (section 7.3) with `usage`.
Every summarization attempt of a compaction task adds its response's `usage` to
`models` in the commit that classifies it (section 8.7); that spend has no entry,
whether the summary is placed, fails, or ends stale. Failed and aborted attempts
count. A fork starts at zero, so no spend is counted
twice. `Harness.usage()` sums every conversation's document into the Session
total; other totals, such as an ownership subtree, are application sums over
`scanConversations()`. Nothing stores a total across conversations.

### 8.7 Compaction

```ts
type CompactionReason = "manual" | "threshold" | "overflow";
type CompactionInput = { reason: CompactionReason; instructions?: string };
/** The pinned summarization request. */
type SummaryRequest = {
  attempt: number;
  model: ModelRef;
  thinkingLevel: ModelThinkingLevel;
  streamOptions: ConversationStreamOptions;
  /** Newest entry of the context the range was selected from. */
  tail: EntryId;
  /** First entry kept verbatim; the summary's `head`. */
  firstKept: EntryId;
};
type CompactionCheckpoint =
  | { phase: "select" }
  | ({ phase: "summarize" } & SummaryRequest)
  | ({ phase: "retry"; until: number } & SummaryRequest);
/**
 * `entryId` of a blocking compaction's summary, or the `submissionId` of a conversation-owned compaction's summary
 * write; both absent when nothing was compacted.
 */
type CompactionResult = { entryId?: EntryId; submissionId?: SubmissionId };
```

`pi.compaction` is version 1 and starts at `{ phase: "select" }`. Compaction
replaces an old prefix of the model context with a summary entry whose `head` is
the first kept entry (section 2.1). Raw history stays in storage. There are three
ways to start one; the task is the same, only ownership and placement differ:

| started by | owner | background | generation waits | placement |
|---|---|---|---|---|
| `Conversation.compact()` or `Conversation.admitCompaction()` | conversation | no | no | write submission |
| generation above the background threshold | conversation | yes | no | write submission |
| generation above the blocking threshold, or on overflow | the generation | no | yes | direct append |

Only a blocking compaction runs while the conversation's run waits for it. The
others never take run control: the conversation keeps working while they
summarize, and their summary is placed like any passive write: while a run
that answered waits for its after-run tasks (section 8.3), at the boundary that
ends it. Compactions do not coordinate with each other; several may run at
once, and section 6 decides between their summaries.

**Policy.** Every reader resolves the `CompactionPolicy` for the conversation's
`AgentState.compaction` and the model it acts for, field by field, from the
first layer that sets the field: the conversation's `modelOverrides` entry, the
settings' `modelOverrides` entry, the conversation's own fields, then the
settings' policy over the defaults. A model-specific value beats a general one,
and the conversation beats the harness at the same level. One exception: when
the conversation's `modelOverrides` entry leaves `enabled` unset, the
conversation's own `enabled: false` wins over the settings' entry, since
turning compaction off for a conversation does not depend on the model.

```text
settings      { keepRecentTokens: 20000, modelOverrides: { "local/small-32k": { keepRecentTokens: 8000 } } }
conversation  { keepRecentTokens: 60000 }
large/1m      keepRecentTokens 60000 (conversation's own field)
local/small-32k  keepRecentTokens 8000 (settings' model override beats the conversation's general field)
conversation  { enabled: false }: no threshold or overflow compaction on any model, even one whose settings entry sets enabled: true
```

**Range selection** is a pure function of a `ContextView`, whose
`contributions` give each active entry's model messages after every edit in the
range (section 2.1, rules 4 and 9), including edits carried by older in-range
markers, and the resolved `keepRecentTokens`.

1. Cut candidates are the non-marker entries whose contribution begins with a
   user or assistant message. Tool results and system entries are never
   candidates, so a kept assistant message keeps its tool results. A user entry
   is not a candidate either while a result for a call of the assistant before
   it follows it, before the next assistant (section 2.1, rule 7).
2. Walk the non-marker entries from newest to oldest, adding pi-ai
   `estimateMessageTokens()` of each contribution. At the first entry where the
   sum reaches `keepRecentTokens`, the cut is the first candidate at or after
   that entry in transcript order, or the newest candidate when none follows.
3. There is nothing to compact when the sum never reaches `keepRecentTokens`, or
   when no non-marker entry before the cut contributes a model message.

The summarized entries are the head marker, if any, followed by the non-marker
entries before the cut. Their messages are their contributions, ordered as in
section 2.1, rules 7 and 8, so an earlier summary is summarized again together
with the history after it. Nothing is compacted while the context is smaller
than `keepRecentTokens`, so with a window where `contextWindow - reserveTokens`
is below it, overflow may come before any threshold compaction.

```text
1 user   2 assistant (read)   3 tool result, 30k tokens   4 assistant   5 user   6 assistant
keepRecentTokens 20k: the walk from 6 reaches 20k at 3; the first candidate at or after 3 is 4.
The summary covers 1-3; the model context becomes [summary, 4, 5, 6].
```

Phases:

- `select` takes the phase's agent resolution, resolves the settings once, and
  captures the committed context. When the agent has no model or
  `models.getModel()` does not know it,
  the task fails with `no_model`. With nothing to compact it completes with
  `{}`. Otherwise the `beforeCompact` hooks (section 7.2) run with the
  summarized entries and messages; the first decision wins. `{ kind: "decline" }` completes
  with `{}`, and `{ kind: "summary", summary }` is placed as below in the same commit. Without a
  decision, one commit moves to `summarize` with attempt 1, the agent's model
  and thinking level, the settings' stream options, the captured tail, and the
  cut as `firstKept`.
- `summarize` derives the summarized messages again from the context at `tail`,
  which is immutable, and serializes them to text: `[User]: ...`,
  `[Assistant]: ...`, `[Assistant tool calls]: name(key=json, ...)`, and
  `[Tool result]: ...` truncated to 2000 characters; system messages and
  thinking are omitted (replayed thinking is often not part of the live
  context, so it could make the request larger than the context it
  summarizes). The request has no
  tools and two messages: a system message with the built-in summarization
  system prompt, and a user message with the serialized text in
  `<conversation>` tags followed by the built-in summarization prompt, and
  `Additional focus: <instructions>` when the input has instructions. It uses the
  pinned thinking level as `reasoning`, the conversation's persisted provider
  `sessionId`, and the pinned stream options without `deferred`, with
  `cacheRetention: "none"` and no `maxTokens`: the provider sizes the output
  from the model's output limit and the request's context, as for a turn (a
  share of `reserveTokens` left too little room for thinking at high levels;
  a checkpoint stored with a `maxTokens` field is read without it). Providers such as Codex
  may suppress that identity when caching is disabled. Recovery resends the same
  request, until the task was cut off `restartLimit` times in a row (section 5.4). The response is classified in one commit
  that adds its usage to `pi.usage` (section 8.6):
  - `stop` with non-empty text and no tool call: the text is the summary, placed
    as below.
  - `error` that `isRetryableAssistantError()` accepts while the settings'
    retry policy, read at classification, allows another attempt: sleep (section 5.6) until `until = now +
    retryDelayMs(policy, attempt)` at `retry`, and set the status's `attempt` and `retry` (`from: now`, `at: until`).
  - anything else, including a `length` stop, which leaves the summary
    incomplete: fail with `model_error`.
- `retry` runs once the sleep is due and returns to `summarize` with the next
  attempt and the same pinned request; run before `until`, it sleeps again.

The built-in prompts are the coding agent's structured checkpoint format. The
prompt also asks the model to carry forward an earlier summary at the start of
the conversation.

**Placement.** The summary entry is

```ts
{
  kind: "pi.compaction",
  head: firstKept,
  model: [{ role: "user", content: [{ type: "text", text: wrapped }], timestamp: now }],
  data: { reason },
}
```

where `wrapped` is `"The conversation history before this point was compacted
into the following summary:\n\n<summary>\n"`, the summary, and
`"\n</summary>"`. The commit that places it also removes the task's status,
removes `pi.live.compactionFailure`, and commits the task's `completed` outcome:

- A blocking compaction appends the entry directly and completes with
  `{ entryId }`. Its generation holds the run and waits, so nothing else writes
  the conversation.
- A conversation-owned compaction admits the entry as a write submission with
  request ID `compaction:<taskId>`, following section 6 exactly: in an idle
  conversation with an empty inbox it is appended at once or settles `stale`;
  in an idle conversation with queued items it queues and a final boundary runs;
  in a busy one it queues for the next boundary. It completes with
  `{ submissionId }` and never waits for a queued placement;
  `Harness.submission()` observes the placement.

The next generation's preparation finds a head marker without a later
`pi.system` entry and writes a complete system baseline (section 7.4).

**Cancellation.** The abort handler removes the task's status and ends
`aborted`; it writes no entry. An attempt cut short by abort or a crash has no
committed response, so its usage is not counted. A manual compaction is
ordinary work of its conversation: `Conversation.abort()` aborts it. A
background compaction survives it and stops only through `abortTask()` or
`Conversation.abort(context, { background: true })`. A blocking compaction is
aborted with its generation, before the generation's abort handler runs
(section 5.5). A summary that is already queued is a write submission:
conversation abort keeps it, and `Submission.abort()` withdraws it.

**Failure.** The commit that fails a compaction (`model_error`, `no_model`)
removes its status and sets `pi.live.compactionFailure` to its task, trigger,
and error message, replacing an older failure; the Harness cleanup does the
same for a compaction the scheduler faults or orphans, with the fault's
message or the orphan reason. Only a compaction that produces a summary
removes it; one that is aborted or finds nothing to compact leaves it.

When a blocking compaction ends without an `entryId`, an overflow generation
fails with `model_error`. A threshold generation sends its request anyway
when the compaction completed (it found nothing to compact or was declined),
and fails with `model_error` when it failed, faulted, was orphaned, or was
aborted directly (section 8.3).

### 8.8 Run ends

A run ends in exactly one commit: the one that removes `pi.live.run` without
handing it to another generation. That commit settles the run's inputs (they
are already `done` for a run held for its after-run tasks), records
`runFailure` when it did not answer, and notes the run's `RunEnd`. Every
ending:

| ending | `RunEnd` | written by |
|---|---|---|
| a final answer, also once `onYield` tasks let it stand | `answered`, `answer` | generation (`request`, `poll`, `yield`) |
| a round whose calls, or an `afterTools` task, all asked to terminate | `answered`, `terminate` | generation (`tools`, `afterTools`) |
| either of those held for `afterRun` tasks, once they are terminal or there were none | as at the answer | generation (`finish`, `drain`) |
| a held or yielding run aborted, faulted, orphaned, or cut off `restartLimit` times | as at the answer, with `cut` | generation's abort handler or limit; scheduler cleanup (section 5.4) |
| `model_error`, `no_model`, `nothing_to_answer`, `interrupted`, `restart_limit`, `turn_limit`, `reset` | `unanswered` | generation (sections 8.3, 8.5) |
| `aborted` | `unanswered` | generation's abort handler; scheduler cleanup for one cut off `restartLimit` times |
| `faulted`, `orphaned` | `unanswered` | scheduler cleanup (section 5.4) |

Not run ends: an `onYield` continuation, the hand-over of a run from a tool
round to the next generation (also after a handoff), and a reset or write
placed while idle. A run whose generation is blocked does not end until it is
aborted, as `orphaned`.

`onRunEnd` hooks observe ends. The Harness calls them once for each run end,
with its `RunEnd`, in the process whose Session published the ending commit:

- **When:** one microtask after that commit's publication, before its host
  observers (`observeCommits()`), before the waits it resolves continue
  (`Submission.wait()`, `commit()`), and before any later commit is published.
  A later run of the conversation, also one the ending commit started, runs no
  phase before then, so its first hook (`beforeRequest`) comes after the end
  of the run before it, and ends of one conversation come in the order the
  runs ended.
- **Whose:** the hooks of the extensions the conversation selects as of the
  ending commit (its stored `pi.agent` extensions), resolved against the
  registry and settings when they are called, in extension order. Every
  end of the commit is resolved before any hook is called: a registry
  callback (the snapshot, or its `installed()` and `extension()` lookups) or
  the settings callback that throws then is reported once as a `host_error`,
  and that commit's ends are called for no hook.
- **How:** each hook is started at once and never awaited, so a slow or hanging
  hook delays neither the next hook, nor a later end, nor the run, idle waits,
  or close. A throw or a rejection is reported as an `extension_error` with
  the extension and the conversation, and ignored; a rejection once its
  context aborted (at close) is not reported, a synchronous throw always is.
  The hook gets a `RunEndApi`
  of committed reads, and the Harness's context, whose signal aborts when
  close begins. It returns nothing and changes nothing: work that must be
  durable is a task, as `afterRun` asks for.
- **Exactly once while the process lives, at most once overall:** a run ends
  in one commit, and the Harness calls the hooks iff that commit is published.
  Nothing is stored for the call. A commit that fails before it is durable,
  or is never published because the Session failed, calls nothing. A process
  that stops (crash, eviction, reset) after the ending commit is stored and
  before that microtask calls nothing, and no later process calls it for that
  run. A commit admitted before close is published during close and calls its
  hooks, with a context already aborted.
- **Crash, close, and restart:** a run cut off by a crash or a close did not
  end; it ends in the process that reopens and runs it (answered after a
  resend or retry, `interrupted`, `restart_limit`, ...), which calls the hooks
  once.
- **Continue and successor runs:** a continue starts a new run with its own
  end, whose `first` is the failed run's; the failed run's end was reported
  when it failed. A run the ending commit starts (a queued input, or
  `afterFailedRun: "continue"`) has its own end, reported after the first.
- **Reset:** a queued reset placed at a tool round ends the run `unanswered`
  with reason `reset`; its `last` is the run's newest entry before the reset.

`RunEnd.taskId` is the generation that held the run when it ended, unique per
run end. `first` and `last` bound the run's history for
`api.entries({ minEntryId: first, maxEntryId: last })`, which also holds
entries of others, such as display-only writes. A held run reports the
summary it recorded when it answered. One held by an earlier version, which
recorded none, takes it from its generation's checkpoint: in `finish`, the
whole summary, which `finish` also records when it creates the tasks; in
`drain`, only the answer, so the end reports reason `answer` with the answer
as its last entry, also for a `terminate` round (the checkpoint keeps no
more). A held outcome (section 5.5) keeps no checkpoint: such an older held run whose
generation faults while work it owns is still live ends, in the scheduler's
final commit, with neither, so `unanswered` with reason `faulted`.


## 9. Document observation and Chord

### 9.1 Watches

Durable exposes committed state only through watches: Chord's `WatchHandle`
and its end type `WatchEnd`, exported by `@earendil-works/chord/watch` (Durable
re-exports both):

```ts
type WatchEnd =
  | { readonly kind: "stopped" | "aborted" | "ended" }
  | { readonly kind: "listener_error"; readonly error: Error }
  /** The source failed for good; for Durable, what failed the Session, usually a storage error (section 10.1). */
  | { readonly kind: "failed"; readonly error: unknown };

/**
 * One listener call: the newest value, the ops from the previous value, and a retirement since the previous value
 * call; or a failure the source may recover from, after which the watch stays open. Durable sends no `failed` call.
 */
type WatchCall<T> =
  | { readonly kind: "value"; readonly value: T; readonly ops: readonly Op[]; readonly retired: boolean }
  | { readonly kind: "failed"; readonly error: unknown };

interface WatchHandle<T> {
  /** Acquisition revision before start; latest delivered immutable revision afterward. */
  readonly value: T;
  /** Installs the sole serialized asynchronous listener. */
  start(listener: (call: WatchCall<T>, context: Context) => Promise<void>): void;
  /** Idempotently stops future callbacks and returns this watch's terminal result. */
  stop(): Promise<WatchEnd>;
  /** Settles when the watch terminates; an already-running callback remains caller-owned. */
  readonly closed: Promise<WatchEnd>;
}

type DocumentWatch<T extends JsonObject> = WatchHandle<Readonly<T>>;

interface DocumentObserver {
  watchDoc<T extends JsonObject>(token: SessionDocToken<T>, context: Context): Promise<DocumentWatch<T> | undefined>;
  watchDoc<T extends JsonObject>(token: ConversationDocToken<T>, conversationId: ConversationId, context: Context): Promise<DocumentWatch<T> | undefined>;
  watchDoc<T extends JsonObject>(token: TaskDocToken<T>, taskId: TaskId, context: Context): Promise<DocumentWatch<T> | undefined>;
  watchDoc<T extends JsonObject, I extends JsonValue>(token: SessionDocFamilyToken<T, I>, key: string, context: Context): Promise<DocumentWatch<T> | undefined>;
  watchDoc<T extends JsonObject, I extends JsonValue>(token: ConversationDocFamilyToken<T, I>, conversationId: ConversationId, key: string, context: Context): Promise<DocumentWatch<T> | undefined>;
  watchDoc<T extends JsonObject, I extends JsonValue>(token: TaskDocFamilyToken<T, I>, taskId: TaskId, key: string, context: Context): Promise<DocumentWatch<T> | undefined>;
}
```

A watch ends once, with the first end that applies, tagged by `kind`: `stopped` by `stop()`;
`aborted` when its acquisition `Context` is aborted; `ended` when the owner
of what it watches ends (the Session closed, or a task document's task became
terminal); `listener_error` when its listener threw or rejected; `failed` when
the Session failed. Durable's failures are final, so a Durable watch only gets
`value` calls; Chord's `failed` call, for a source that recovers, never comes.

Watch acquisition never creates; absent lookup returns `undefined`. A document
watch follows its address (kind, scope, and key) from the incarnation found at
acquisition. A retirement does not end it: the next call has `retired` set,
with the last value the watch was given and no ops (Durable has no value for an
absent document; `null` never appears). A commit that changes a document and
retires it publishes the retirement only, so that call carries the value from
before the commit, not the content stored with the retirement. A document created at the address later arrives as a
root replacement `[["r", value]]` of the new incarnation, folded with what is
pending, so one call may report a retirement and carry the next incarnation:

```text
commit: retireDoc(StateDoc); doc(StateDoc).value = 10
call:   { kind: "value", value: { value: 10, ... }, ops: [["r", { value: 10, ... }]], retired: true }
```

Task documents retire when their task becomes terminal and are never created
again, so a task document's watch gets the retirement of that commit as its last
call and then ends `ended`, once that call returned. Until then Session close or
failure still ends it at once, dropping the retirement if it was not delivered
yet, as for a watch never started. A watch of a session or conversation document that
is retired for good stays until it is stopped, its context is aborted, or the
Session ends; it pins nothing while its address is absent.

Session close ends every watch at its seal: the watch keeps its last value and
receives no frame from a commit that settles during close.

Termination drops every reference the watch holds into its source: its listener,
its subscriptions and the closures that detach, report, and replace, and its
abort hook. A stopped watch that is still referenced keeps only its last
value alive, never the Session or the listener; a callback already running keeps
what it needs until it settles. Watches retain immutable revisions independently
of the loaded tracker cache. Reopen creates a new watch lifetime.

Acquisition captures the value and registers for later commits atomically, on
the Session line: the acquisition value includes every commit before
acquisition, and every later commit is buffered until `start()`. This
prevents a value from being paired with operations based on a newer unseen
revision.

**Observers.** Watches are for application code. Adapters that must change in
the same step as Durable's memory, such as a Chord source over a Durable view,
attach a synchronous observer instead; every watch is built on one:

```ts
/** The shapes of Chord's watch: `advance` gets a `WatchCall` (always a `value` call), `end` a `WatchEnd`. */
type Observer<T> = {
  advance(call: WatchCall<T>, context: Context): void;
  end(end: WatchEnd): void;
};
type Observation<T> = { readonly value: T; detach(): void };

interface Session {
  observeDoc<T extends JsonObject>(token: SessionDocToken<T>, observer: Observer<Readonly<T>>, context: Context): Promise<Observation<Readonly<T>> | undefined>;
  // ... and the other five scopes (section 3.3), the observer before the context
}
interface Harness {
  observeConversation(id: ConversationId, observer: Observer<ConversationView>, context: Context, window?: ConversationWindow): Promise<Observation<ConversationView>>;
  observeTaskGraph(observer: Observer<TaskGraph>, context: Context): Promise<Observation<TaskGraph>>;
}
```

Attaching works like acquiring a watch, atomically on the Session line: the
observation's `value` includes every commit before it, and `advance` gets every
later change that a watch would get, unfolded, as memory adopts it: for a
stored commit at its publication (section 4), for a deferred one when
memory adopts it, before it is stored (section 4.1). A commit gives a view or
the graph at most one call, and a document observer one call per change at its
address: a commit that retires the document and creates it again gives two, the
retirement and then the new incarnation's `[["r", value]]`. The task graph also
advances without a commit, when a registry change or a failed migration changes
a task's `blocked` reason (section 9.4): that call runs on the Session line,
outside any commit's publication, with a context of its own. A document observer follows its
address as a document watch does, and `observeDoc()` gives `undefined` for an
absent one. `end` comes once: when the Session closes (`failed` with the error
"session closed": an adapter following the Session, such as Chord's `self.follow`,
fails and follows the next Session; watches end `ended`) or fails (`failed` with
the error), or, for a task document, right after the retirement change of the
commit that makes its task terminal, at that commit's publication (`ended`).
`detach()` is idempotent, and nothing follows it, not even the rest of the
commit underway; a detached observer is referenced by nothing of the Session.
`detach` needs no receiver: an adapter may keep it alone (Chord's `self.follow`
does). The Session keeps of an attached observer only what later changes need,
never the observation's first `value`: a view's mount keeps each observer's
latest window, from which its next is derived, and the graph and a document their
current value, so a first value nothing else holds is collected once a later one
replaced it.
`context` governs only the attachment: cancelling it while attaching rejects
the attachment and leaves nothing attached; cancelling it afterwards does
nothing, and `detach()` ends the observation.

The attachment completes on the line, and the caller's continuation runs
later, so a commit adopted in between reaches `advance` before the promise of
`observeXXX()` resolves. Each change carries the whole new value, and its
operations apply to the value before it, starting from `observation.value`: an
adapter that gets a change before its observation records it, and applies it
once it has the observation, or takes `call.value`.

`advance` runs inside the storage's commit, so an observer records the change
and returns: no awaits, no Session calls, no throws, and quick, as its time is
part of every commit; so does `end` when a task ends. One that throws anyway, or
returns a promise that rejects, is reported as `listener_error`, detached, and ended
`listener_error` with the error; the commit and
the other observers are not affected. The call object is plain data, shared by
every observer of a document or the task graph and by the watches built on it,
and must not be mutated; each observer of a conversation view gets its own, for
its own window (section 9.3), sharing the document values.

### 9.2 `watchDoc`

Tasks, hooks, and tools may observe any existing document for which their code
has a token and owner/key. There is no additional subtree permission system inside trusted
Session code.

On the Session line, `watchDoc()` resolves the incarnation at the address,
captures its current immutable tracker revision in O(1), and registers for every
later committed revision at that address and its operation batch. It returns `undefined` when
absent. Before `start()`, `watch.value` remains the acquisition revision while
later frames buffer.

```ts
const watch = await api.watchDoc(JobOutputDoc, producerTaskId, context);
if (watch === undefined) return;
try {
  await initializeConsumer(watch.value, context);
  watch.start(async (call, deliveryContext) => {
    if (call.kind === "value") await consume(call.value, call.ops, deliveryContext);
  });
} catch (error) {
  await watch.stop();
  throw error;
}
```

`start()` installs the sole listener and schedules delivery; it never invokes
user code inline. Each callback receives the newest immutable committed value and
operations that turn the previously delivered value into it: the exact operation
batch of its commit when the listener kept up, or the folded batches of every
commit since the previous callback. Immediately before invocation,
`watch.value` advances to that value. The watch awaits the listener before
starting its next callback, but Session commits never wait for callback
settlement.

Commits that land while a callback runs, or before `start()`, wait in Chord's
pending queue (`PendingOps`) as raw operations and are delivered together in one
callback with the newest value and the newest commit's Context. While waiting,
an operation on a leaf (an append, or a set of a primitive) folds into the last
pending one on the same path: appends join, and a set replaces an earlier set or
append. Any other operation keeps the order of everything before it, and a root
replacement drops everything before it. Past 10,000 pending operations after
folding, the callback gets one self-contained root replacement
`[["r", newestValue]]` instead. No serialized-byte measurement, value copy,
operation replay, or re-diff occurs. This is convergent observation, not an audit
stream; consumers requiring every transition must persist those facts separately.

`watch.value` and every previously returned revision remain stable forever under
the trusted immutability contract. Consumers must not mutate them or retained
descendants. The selected commit Context's values are preserved without inheriting the
producer's cancellation. A callback owns its own asynchronous work.

A watch follows its address (section 9.1). A retirement folds into the
pending call like any commit and sets its `retired` flag; its value is the last
one and its operations are those still pending. A later incarnation arrives as
`[["r", value]]`. A retirement that ends a task document's task is that watch's
last call: it is delivered, then the watch ends `ended` once the call returned. While its address is
absent a watch pins nothing; a new incarnation is pinned while it is watched.

`stop()` is idempotent. It synchronously unregisters, discards pending frames,
prevents another callback from starting, and returns the common terminal promise.
An already-running callback is not aborted or joined and remains caller-owned.
The acquisition `Context` governs watch lifetime. Cancellation during acquisition
cleans up before rejecting; later cancellation and Session close stop future
delivery similarly. Listener failure discards pending work and closes only that
watch as `listener_error`. The first termination reason wins, and every late
rejection is observed.

### 9.3 Conversation view

The public view is a fixed structural mount of a window over the conversation's
transcript and its built-in documents:

```ts
type ConversationView = {
  readonly conversation: ConversationRecord;
  /**
   * A window over the transcript, its fork-aware history (`Conversation.entries()`), in entry ID order. Head markers
   * such as compaction summaries sit where they were written; their `head` tells where the entries they summarize end.
   */
  readonly entries: readonly EntryRecord[];
  /** ID of the entry just before the window; absent when the window starts the transcript. */
  readonly before?: EntryId;
  /** `pi.agent`, `pi.live`, `pi.inbox`, `pi.provider`, and `pi.usage`, keyed by kind; absent documents are absent. */
  readonly docs: Readonly<Record<string, JsonObject>>;
};

type ConversationWindow = {
  /**
   * Where the first value's window starts, inclusive, such as right after the newest entry a client has
   * (`ConversationTranscript.resume`). It selects only that first value.
   */
  readonly from?: EntryId;
  /** Default 50; an integer, at least 1. */
  readonly min?: number;
  /** Default `2 * min`; an integer, at least `min`. */
  readonly max?: number;
};

interface Conversation {
  watch(context: Context, window?: ConversationWindow): Promise<ConversationWatch>;
}
interface Harness {
  observeConversation(id: ConversationId, observer: Observer<ConversationView>, context: Context, window?: ConversationWindow): Promise<Observation<ConversationView>>;
}
```

These kinds and their fields are public protocol. Third-party documents are
exposed through their own Chord objects, not mounted. Everything a renderer
draws is state in this value: the transcript in `entries`, the run and its
presentation in `pi.live` (`run`, `generation`, `tools`, `nestedTools`,
`compactions`, `compactionFailure`, `runFailure`, section 8.2), the queue in
`pi.inbox`, the agent in `pi.agent`, spend in `pi.usage`. A run that answered
and waits for its after-run tasks shows as `run` with `run.afterRun` and no
`generation`. A renderer renders the newest value; it never assembles state
from a stream of events.

**The window.** Each watch and observer has its own window. It starts with the
newest `min` entries and the ID of the entry before them in `before`. With
`from`, it starts at `from` instead, when at most `max` entries are at or after
it; then `before` is the newest entry before `from`, and a window that resumes
right after the newest entry starts empty. Otherwise it starts at the newest
`min`, and `before` shows the client the entries it missed. `from` only picks
that first value: every entry committed after the attachment is appended,
whatever its ID, so a `from` past the newest entry, such as one a client
computed against another replica, gives an empty window whose `before` is the
newest entry, and then every entry that follows. The window has a stable start,
so new entries are appends. When it would hold more than `max`
entries, its oldest leave in one splice down to `min`, and `before` moves to
the last one that left:

```text
min 3, max 5; the window holds 4..7, before 3
commit appends 8:  ["p", ["entries"], 4, 0, [8]]                     window 4..8
commit appends 9:  ["p", ["entries"], 5, 0, [9]], ["p", ["entries"], 0, 3, []], ["s", ["before"], 6]
                                                                     window 7..9, before 6
```

A commit that appends more than `max` entries at once keeps its newest `min`.
A first value, and an overflow replacement (section 9.2), therefore hold at
most `max` entries, never the whole transcript. Entry IDs are ordered but not
contiguous: a client never counts entries or infers ranges from IDs. `before`
tells whether a window continues what the client has, and
`Conversation.entries()` with `minEntryId`/`maxEntryId` and its cursor fetches
what lies in between; resuming from right after the newest entry and
`maxEntryId: oldest - 1` are exclusive bounds, the only arithmetic on IDs a
client does, and `ConversationTranscript` does both. A window with
bounds that are not integers, or `max` below `min`, rejects with a
`RangeError`.

Head markers stay in place: a compaction summary, a reset, or a handoff is an
appended entry like any other. The view does not derive the active
transcript; `Conversation.context()` does (section 2.1).

The Harness keeps at most one mount per conversation. The first `watch()` or
observer builds its documents on the Session line, and each attachment reads
its window there with bounded scans; the mount is dropped when its last
observer detaches. A mount derives each next revision from the Session's
commits as memory adopts them, for a stored commit at its publication
(section 4) and for a held one when memory adopts it (section 4.1), like
`watchDoc()`: it shows committed state, including deferred commits before they
are stored (section 4.1). One publication that touches the conversation yields
one Chord batch per observer: the document operations, applied once and
shared, then that observer's entry splices:

```text
document op ["s", ["generation", "message"], value]
-> view op ["s", ["docs", "pi.live", "generation", "message"], value]
```

Document creation and retirement set and delete the `docs` key. Parent entries
through `parent.at` are immutable, so a child's mount follows only its own
conversation. A publication that touches nothing mounted creates no revision; a
redundant nonempty batch remains a real publication. Mounted document revisions
are structurally shared under the trusted immutability contract, and an entry
that stays in a window keeps its identity across revisions. The cost of a
commit is its operations plus, per observer that gets entries, one copy of its
window, at most `max` entries. The mount performs no semantic projection and
owns no persistence.

`Conversation.watch()` exposes the mount through the serialized watch of
section 9.2, with folded pending commits and a full-value overflow replacement;
`Harness.observeConversation()` attaches a synchronous observer of the same mount
(section 9.1). A view never retires, so its changes never set `retired`.

**A client's transcript.** A window only ever adds to what a client has seen:
entries never change once committed, and those that leave the window stay with
the client. `ConversationTranscript` keeps them, as a layer over any view,
wherever it comes from (a watch, or a replica of it on another host):

```ts
type TranscriptItem =
  | { readonly kind: "entry"; readonly entry: EntryRecord }
  /** Entries strictly between `after` and `upTo` are missing: render "load more". */
  | { readonly kind: "gap"; readonly after: EntryId; readonly upTo: EntryId }
  /** The transcript continues above: render "load earlier". */
  | { readonly kind: "earlier" };

/** The conversation view as a renderer sees it: `items` instead of the window. */
type TranscriptView = Omit<ConversationView, "entries" | "before"> & { readonly items: readonly TranscriptItem[] };

type EntryLoader = (query: Omit<EntryQuery, "conversationId">, limit: number, context: Context) => Promise<Page<EntryRecord, Cursor>>;

class ConversationTranscript {
  constructor(load: EntryLoader, options?: { readonly pageSize?: number }); // default 50
  /** Call with every value of the view. */
  merge(view: ConversationView): TranscriptView;
  /** The page before the oldest entry held. */
  loadEarlier(context: Context): Promise<TranscriptView>;
  /** The next page of a gap, from its start. */
  fillGap(gap: Extract<TranscriptItem, { kind: "gap" }>, context: Context): Promise<TranscriptView>;
  /** The ID the transcript reaches: its newest entry, or a later empty window's `before`. */
  readonly newest: EntryId | undefined;
  /** `{ from }` right after `newest`, `{}` for an empty transcript, undefined before the first merge. */
  readonly resume: ConversationWindow | undefined;
}
```

```ts
const transcript = new ConversationTranscript((query, limit, ctx) => conversation.entries(query, limit, undefined, ctx));
const watch = await conversation.watch(context);
render(transcript.merge(watch.value));
watch.start(async (call) => {
  if (call.kind === "value") render(transcript.merge(call.value));
});
// A marker scrolled into view:
render(await transcript.loadEarlier(context));
// Reconnect after a drop:
const resumed = await conversation.watch(context, transcript.resume);
```

A window whose `before` lies past the newest entry the client has does not
continue it: after a stall, an overflow, or a reconnect, the entries in between
become a gap, one per run of missing entries (a gap that ends at the newest
known ID widens). While the client keeps up there is never one: the window only
appends, and its splice removes entries the client already holds. An empty
window only says that entries reach its `before`: past `newest` it opens or
widens the gap up to it; at or before `newest` it changes nothing, since it may
be an older value after which entries came. A window's `before` also shows that
no entry lies between it and the window's first entry, so a gap keeps no IDs a
window showed to hold none.
`fillGap()` loads `pageSize` entries from the gap's start and shrinks it, or
removes it once nothing is missing; `loadEarlier()` loads the page before the
oldest entry held, and the `earlier` item disappears once a page reaches the
transcript's start. A window, or a page, that covers part of a gap fills that
part. Items are in ID order: `earlier` first, then entries, each gap before
the entry after it.

`items` is a plain array. A merge costs O(items), never re-sorts or
re-fetches, and one that adds nothing returns the previous `items` array; with
the same `docs` and `conversation` it returns the previous view itself. An item
that stays keeps its object (an entry, the `earlier` marker, a gap whose bounds
stay), so a renderer may key a gap's state by its item.
Concurrent `loadEarlier()` calls share one load. Concurrent `fillGap()` calls
resolving to the same start (the gap's `after`; a stale descriptor resolves to
the gap it became) share one load, even if a window changed the gap's upper
bound while the load was under way (what a widened gap misses past that page
stays a gap, loaded next); a gap whose start moved loads on its own. A stale
descriptor loads only a gap that overlaps what it stood for, never a neighbour.
A load that
rejects, or whose loader throws, is not kept, so the next call loads
again. A page without a next cursor, or without items, ends the range: the gap
closes, or the transcript's start is reached. An empty window adds no entries.
`loadEarlier()` before the first merge rejects; after the start is reached, and
`fillGap()` for a gap that is gone, return the current view.
Keeping the scroll position when items are inserted above is the renderer's
job.

### 9.4 Task graph view

The task graph view shows every live task of the Session as one structural
value, for UIs and debugging: what runs, what waits for what, and which
conversations each task owns. It is to the Session's tasks what the
conversation view (section 9.3) is to one conversation.

```ts
type TaskGraphState =
  | { readonly status: "pending" | "running"; readonly phase: string }
  | {
      readonly status: "waiting";
      readonly phase: string;
      readonly on: readonly TaskId[];
      readonly policy: JoinPolicy;
    }
  /** Asleep until the Harness clock reaches `until`, or one of `signals` holds a value no wake used (section 5.6). */
  | {
      readonly status: "sleeping";
      readonly phase: string;
      readonly until?: number;
      readonly signals?: readonly { readonly signal: string; readonly key: string }[];
    }
  /** Outcome held until its ordinary owned work drains (section 5.5). */
  | { readonly status: "completing"; readonly outcome: TaskOutcome<JsonValue>["status"] };

type TaskGraphNode = {
  readonly id: TaskId;
  readonly kind: string;
  readonly conversationId: ConversationId;
  /** Owner task; absent for a conversation-owned task. */
  readonly owner?: TaskId;
  readonly background: boolean;
  readonly abortRequested: boolean;
  readonly state: TaskGraphState;
  /** Conversations this task owns, in ID order. */
  readonly conversations: readonly ConversationId[];
  /** Why it cannot run here, when it cannot (section 5.4); follows registry changes. */
  readonly blocked?: "missing_task" | "task_too_old" | "migration_failed";
};

type TaskGraph = {
  /** Every live task, keyed by its decimal ID. */
  readonly tasks: Readonly<Record<string, TaskGraphNode>>;
};

type TaskGraphWatch = WatchHandle<TaskGraph>;

interface Harness {
  watchTaskGraph(context: Context): Promise<TaskGraphWatch>;
  observeTaskGraph(observer: Observer<TaskGraph>, context: Context): Promise<Observation<TaskGraph>>;
}
```

A node holds the committed task record without its input, checkpoint payload,
outcome payload, and memos: `phase` is the checkpoint's phase, `on` and
`policy` are the stored wait, `until` and `signals` the stored sleep's
deadline and keys, and `outcome` is the held outcome's status. What a parked task
waits for beyond keys and deadlines (a question's text, an approval's
arguments) is kept by whoever started the wait, keyed by task ID and key.
`running` is the durable status: open changes surviving `running` tasks to
`pending` (section 5.4), so they show as `pending` until the scheduler reserves
them again, while `waiting` and `completing` tasks keep their status. `blocked`
is derived from the registry, the settings, and the record's `restarts`; the
graph publishes a change of it also when only the registry changed or a
migration failed. Which of the tasks in `on` are still live depends on the rest
of the graph. A node is
present from the commit that creates its task until the commit that makes the
task terminal. Owner edges are immutable, so a node's `conversations` only grow
while it lives.

The graph holds live tasks only. A conversation whose owner task is terminal,
such as a background subagent's conversation after its anchor finished, has no
node that lists it; a later task there is a top-level node of that conversation.
A UI that places it under its parent reads the conversation's owner edge from
`ConversationRecord.owner`, which `ConversationView.conversation` also carries.

The Harness keeps at most one graph mount. The first `watchTaskGraph()` builds its revision on the Session line from the committed
live tasks and the conversations they own, one owner scan per live task, and
holds the line while it does; the mount is dropped when its last observer
detaches. It advances from the Session's stored commits as memory adopts them,
at their publication (section 4), like the conversation view: a commit that
touches a conversation view and the graph changes both in that one step. A
`blocked` reason that changes without a commit (a registry change, a failed
migration) is derived again in a job on the Session line and published there,
outside any commit and its publication, with the background context. One
publication that changes a node yields one Chord batch
that sets or deletes `tasks[id]`, or sets a node's `conversations`. A
publication that changes no node creates no revision. Task and conversation
records are immutable values; a node shares nothing with them.

`watchTaskGraph()` returns the mount through the serialized watch of section
9.2, and `observeTaskGraph()` attaches a synchronous observer of it (section
9.1). Both read only: they never enable scheduling. Close ends them at its
seal like every other watch (section 2.2).

```ts
const graph = await harness.watchTaskGraph(context);
graph.start(async (call) => {
  if (call.kind !== "value") return;
  for (const node of Object.values(call.value.tasks)) {
    const where = node.owner === undefined ? `conversation ${node.conversationId}` : `task ${node.owner}`;
    render(`${node.id} ${node.kind} ${node.state.status} under ${where}`);
  }
});
```

## 10. Storage contract

Ordered scans are cursor-based. Exact identity lookups are keyed.

```ts
type Page<T, C> = {
  readonly items: readonly T[];
  readonly next?: C;
};

type Cursor = Readonly<Record<string, JsonValue>>;

/** ID order: `ascending` is oldest first, `descending` newest first. */
type ScanOrder = "ascending" | "descending";

type ConversationQuery = {
  readonly ownerConversationId?: ConversationId;
  readonly ownerTaskId?: TaskId;
  readonly order?: ScanOrder; // default ascending
};

type EntryQuery = {
  readonly conversationId: ConversationId;
  readonly minEntryId?: EntryId; // inclusive
  readonly maxEntryId?: EntryId; // inclusive
  readonly order?: ScanOrder; // default descending
};

type TaskQuery = {
  readonly conversationId?: ConversationId;
  readonly kind?: string;
  readonly status?: "pending" | "running" | "waiting" | "sleeping" | "completing" | "terminal";
  readonly abortRequested?: boolean;
  readonly background?: boolean;
  readonly order?: ScanOrder; // default ascending
};

type SubmissionQuery = {
  readonly conversationId?: ConversationId;
  readonly status?: SubmissionRecord["status"];
  readonly order?: ScanOrder; // default ascending
};

type DocumentPoint = Seq | "current";

type DocumentAddress = {
  readonly kind: string;
  readonly scope: DocumentRecord["scope"];
  readonly key?: string;
};

type DocumentQuery = {
  readonly scope: DocumentRecord["scope"];
  readonly at: DocumentPoint;
  readonly kind?: string;
};

type DocumentContent =
  | { readonly version: number; readonly kind: "base"; readonly value: JsonObject }
  | { readonly version: number; readonly kind: "delta"; readonly ops: readonly Op[] };

type StoredDocument = {
  readonly record: DocumentRecord;
  readonly version: number;
  readonly value: JsonObject;
  /** Deltas replayed after the selected base to materialize `value`. */
  readonly deltasSinceBase: number;
};

type StorageWrite =
  | { readonly type: "conversation"; readonly value: ConversationRecord }
  | { readonly type: "entry"; readonly value: EntryRecord }
  | { readonly type: "task"; readonly value: TaskRecord<JsonValue, JsonValue, JsonValue> }
  | { readonly type: "submission"; readonly value: SubmissionRecord }
  | {
      readonly type: "document.create";
      readonly record: DocumentCreate;
      readonly content: Extract<DocumentContent, { kind: "base" }>;
    }
  | {
      readonly type: "document.copy";
      readonly record: DocumentCreate;
      readonly source: { readonly id: DocumentId; readonly at: DocumentPoint };
    }
  | {
      readonly type: "document.change";
      readonly id: DocumentId;
      readonly content: DocumentContent;
    }
  | { readonly type: "document.retire"; readonly id: DocumentId };

/**
 * Trusts the owning Session to supply semantically valid records, references,
 * ancestry, and transitions. Enforces atomicity, global ID ownership, immutable
 * conversation/entry creation, document record consistency, and detached
 * values; Session serializes commits. Sequences strictly increase but may have
 * gaps. Once commit() resolves, later reads through that Storage observe it.
 */
interface Storage {
  /**
   * Persist `batches` in order, each as one ordinary atomic commit with its own seq, checked against the state the
   * earlier ones left, in as few round trips as the backend can. Every batch has at least one write: a commit without
   * writes never reaches Storage, so the Session never sends an empty batch. Stops at the first batch Durable's own
   * checks refuse (global IDs, document actions, copy resolution): the batches before it are durable, it and the ones
   * after are not. Calls `receive(index, seq)` once per durable batch, in order, synchronously, after all of them are
   * durable and before the next commit starts, and resolves with the number of durable batches and the refusal, if
   * any. Rejects for an unknown outcome (connection lost, statement or commit failed); `receive` calls made before the
   * rejection still stand. A receipt is not publication: the Session publishes later; it calls no Storage method and
   * never throws.
   */
  commit(
    batches: readonly (readonly StorageWrite[])[],
    receive: (index: number, seq: Seq) => void,
    context: Context,
  ): Promise<
    | { readonly kind: "stored"; readonly stored: number }
    | { readonly kind: "refused"; readonly stored: number; readonly refused: unknown }
  >;
  /**
   * Optional. Run `publish`, the Session's publication of one commit (cache write-through, adoption, observers),
   * inside this storage's own scope, such as a store host's batch. Call it exactly once, now or soon after; the
   * Session publishes the next commit only once it ran.
   */
  publishing?(publish: () => void, context: Context): void;
  /**
   * Allocate from the one global numeric namespace, above every ID minted since this storage was opened and every ID
   * stored, also across reopen: scans order by ID as creation order, and the Harness relies on it. The generic brand
   * is compile-time only.
   */
  mintId<I extends Id<string>>(): Promise<I>;

  conversation(id: ConversationId, context: Context): Promise<ConversationRecord | undefined>;
  scanConversations(query: ConversationQuery, limit: number, cursor: Cursor | undefined, context: Context): Promise<Page<ConversationRecord, Cursor>>;

  entry(id: EntryId, context: Context): Promise<{ readonly entry: EntryRecord; readonly commitSeq: Seq } | undefined>;
  entry(conversationId: ConversationId, id: EntryId, context: Context): Promise<{ readonly entry: EntryRecord; readonly commitSeq: Seq } | undefined>;
  findLatestHeadMarker(conversationId: ConversationId, atOrBeforeEntryId: EntryId | undefined, context: Context): Promise<(EntryRecord & { readonly head: EntryId }) | undefined>;
  scanEntries(query: EntryQuery, limit: number, cursor: Cursor | undefined, context: Context): Promise<Page<EntryRecord, Cursor>>;

  task(id: TaskId, context: Context): Promise<TaskRecord<JsonValue, JsonValue, JsonValue> | undefined>;
  scanTasks(query: TaskQuery, limit: number, cursor: Cursor | undefined, context: Context): Promise<Page<TaskRecord<JsonValue, JsonValue, JsonValue>, Cursor>>;

  submission(id: SubmissionId, context: Context): Promise<SubmissionRecord | undefined>;
  scanSubmissions(query: SubmissionQuery, limit: number, cursor: Cursor | undefined, context: Context): Promise<Page<SubmissionRecord, Cursor>>;
  submissionByRequest(conversationId: ConversationId, requestId: string, context: Context): Promise<SubmissionRecord | undefined>;

  findDocument(address: DocumentAddress, at: DocumentPoint, context: Context): Promise<DocumentRecord | undefined>;
  document(id: DocumentId, at: DocumentPoint, context: Context): Promise<StoredDocument | undefined>;
  scanDocuments(query: DocumentQuery, limit: number, cursor: Cursor | undefined, context: Context): Promise<Page<DocumentRecord, Cursor>>;

  close(context: Context): Promise<void>;
}
```

Every backend implements `commit()` natively. It checks each batch (global
IDs, document actions, copy resolution) before that batch writes anything, so
a refusal leaves the earlier batches stored and nothing of its own; no
savepoints are needed, which Durable Objects' SQL does not allow. SQLite runs
one transaction per call. IndexedDB runs one `readwrite` transaction per call:
on a refusal it stops issuing writes and the transaction commits the prefix;
an error of IndexedDB itself aborts it, and the call rejects with nothing
stored. The store backend stores a call as one series of the store's commit
queue (`ChordStore.commitSeries`): one backend transaction, one seq and one
outbox commit per batch, the store's metadata written once. JSONL appends every batch's sidecar records and then
all their markers in one write (a torn append recovers a shorter complete
prefix), and memory applies them one by one.

Every error a method throws is final for the Session (section 10.1), so a
backend retries its own transient failures. A read throws `StorageRequestError`
for an invalid request, with no durable effect; from `commit()` it is fatal like any
other error.

A `document.copy` reads committed pre-batch source state independent of command
order. The source must be an alive conversation document at the selected point,
and kind/key/history/fork must match the child create record. Storage persists
one independent complete child base at the source's stored version. A batch may
not create, change, or retire a selected source. Later source changes,
reclamation, retirement, or backend reopen cannot affect the child.

Cursors are backend-owned JSON objects. Callers only round-trip them to the same
scan on the same storage; cross-storage or cross-query use is unsupported.
Conversation, entry, task, and submission scans run in their query's `order`,
by ID. A cursor carries the order of the scan that returned it: a scan given a
cursor continues in that order whether its query repeats `order` or omits it,
and rejects a query that asks for the other order. Storage implementations
must honor `order`; one that ignored it would return pages in the wrong
direction without an error. The
Session owns the mutation line, so storage implementations do not add a second
caller-facing commit mutex. Each backend still makes one admitted batch atomic.

`findLatestHeadMarker()` returns the newest visible entry carrying `head` at or
below its optional inclusive cutoff. The returned entry is the marker; its
`head` value is the actual lower bound for context. `scanEntries()` pages the
inclusive ID range, newest first by default, while applying every conversation
ancestry cap; oldest first, it reads the root's segment first and then each
fork's. With no bounds it pages complete visible history. To read context
through entry `E`, find the marker at or before `E`, then scan from
`marker?.head` through `E`. For current context the upper bound is omitted.
Conversation owner filters are indexed and conjunctive. They support ownership
traversal without an all-conversation scan; application-maintained registries
are not a substitute for these kernel indexes.

`entry(id)` combines exact global lookup with the commit sequence required by
historical document reads. `entry(conversationId, id)` returns that pair only
when the entry is visible through the requested conversation's ancestry. `limit`
is always the maximum page size.
`findDocument()` resolves one exact logical kind/scope/key address at current or
historical membership. A missing key means the singleton, not every family
member. `scanDocuments()` enumerates only the incarnations alive in one exact
scope at its selected point and may restrict one family/singleton kind. It uses
ascending incarnation IDs. There is no ordinary open-time all-document scan.
Task queries support conversation, kind, live/terminal status, abort mark, and
background status.

`document(id, at)` materializes one specific incarnation and never follows a
replacement at the same logical address. Callers resolve an address with
`findDocument()` when they do not already hold an incarnation ID. It selects the
newest applicable base, applies its ordered Chord delta tail, and returns the detached materialized value, stored
definition version, and number of replayed deltas after that base. Base/delta records are backend-private. The lookup never
scans unrelated documents. An unknown ID returns `undefined`. At `"current"`, a
retired incarnation returns `undefined`. A numeric lookup of a rewindable
conversation incarnation returns `undefined` outside its half-open lifetime and
reconstructs the selected value inside it. A numeric lookup of a known current-
only incarnation rejects rather than depending on reclaimed content. Metadata
membership remains queryable historically. A missing required base, a version
change inside a delta tail, or an operation that cannot be applied inside an
addressable lifetime is storage corruption, not absence.

One normalized batch contains at most one create/change content command per
incarnation and may also retire that incarnation. Storage applies content before
retirement independent of write-array order. Create plus retire stamps both
lifetime bounds with the batch sequence. Retire plus create at one logical
address makes the new incarnation current at that sequence. Deltas cannot cross
a stored version boundary; a version transition must be a base.

The semantic conformance suite covers memory, SQLite, and JSONL.

Task records are JSON, so sleeps on signals, `any` waits, wakes, and signal
memos (section 5.7) need no new column, no new index, and no schema change; a sleeping record without `until` is valid, and the
scheduler's in-memory deadline tracking skips it. The conformance suite
round-trips a sleep without `until`, one with `signals` and a signal memo, a
waiting record with `any`, and `pending` and `running` records with `wake`. A
storage written by this version is not meant to be opened by an older one,
which would treat a sleep without `until` as due at once.

### 10.1 Failures

One rule per kind of error, so a host knows what happens without reading code.

**A storage error ends the Session.** Any error a `Storage` method throws, a
commit, a read, or `mintId()`, fails the Session, with two exceptions below.
Neither the Session nor the Harness retries anything: a Storage retries its own
transient failures inside the method. Reopening recovers from what was committed,
which is always consistent, because commits are atomic; a call that threw may or
may not have committed, so a host that resubmits after reopening reuses its
`requestId`, which finds an admitted submission. On the first failure:

- The call that hit it rejects with that error. Every later call, every pending
  wait (`submission.wait()`, `waitForTask()`, `waitForIdle()`, `abortTask()`),
  and every wait that starts later rejects with `SessionFailed`, whose `cause` is
  the first error; so does every Storage call still underway when it returns,
  whatever it returned.
- Watches end with `{ kind: "failed", error }` and keep their last value.
- Running task invocations get their abort signal. `HarnessOptions.onReport`
  gets the error once, after the Session is sealed, so a report handler that
  calls back finds it failed.
- The Session closes itself. `closed` settles `{ kind: "failed", error }` once
  that close has run, also when the backend could not close cleanly; after a
  plain `close()` it settles
  `{ kind: "closed" }`. Closing the backend waits for every Storage call
  underway, refusing new ones, and for running task code to return: code that
  ignores its abort signal keeps the backend open and `closed` pending.
- A failing `Storage.close()` fails the Session too, unless it already failed;
  the `close()` call rejects with it, and `closed` settles `failed`. Waits and
  watches had already ended as for a close (`ended`).

The exceptions fail only their call, and apply to reads alone: a
`StorageRequestError`, which a Storage throws for an invalid read, with no
durable effect (an unknown conversation, a malformed cursor or one from another scan
order, history a document does not keep), and a read rejected because its
caller's context was aborted. An error from `commit()` or `mintId()` is never
exempt: once a batch is admitted, whether it committed is unknown.

A commit callback that catches a failed read cannot commit afterwards: the Session
checks its health after the callback. Adopting a committed batch in memory that
fails also fails the Session, since memory would be behind storage; so does a
storage call that resolves without a receipt for a batch it reports stored.

Each commit of one storage call (group commit, section 4) gets its own outcome,
in line order:

- A commit Storage stored (a receipt) is published, then resolves.
- A call that stops at a refusal of commit `k`: the commits before `k` are
  published and resolve; `k` rejects with the refusal; the commits after `k`,
  and every commit admitted later, reject with `SessionFailed`, unpublished;
  the Session fails with the refusal once the commits before `k` are
  published.
- A call that rejects: the commits it stored are durable, so they are not
  rolled back: they are published, `observeCommits()` observers get them and
  the waits they settle resolve, and then they reject with the storage error,
  as do the commits it did not store; the Session fails with that error. An own
  observer that threw on such a commit is reported as a `listener_error`.
- A commit whose adoption or own observer throws: it rejects with the adoption
  error, or stands and resolves for an observer's throw, and the Session fails;
  the commits after it in the call are durable but not published, and reject
  with `SessionFailed`. Reopening recovers them.
- A call that settles after another error already failed the Session, or a
  commit of a call whose publication comes after another error failed it: what
  it stored is durable but not published, and rejects with `SessionFailed`
  whose cause is the first error, whatever the call returned. Reopening
  recovers it; an `observeCommits()` consumer, such as a replica, misses it
  until then.

A job whose outcome comes after the one a failure is gets `SessionFailed`, even
when its callback ran before the failure; a job before it keeps its own outcome.

**The Session's own bookkeeping fails it too.** A throw in a commit the
scheduler makes for itself (reconciliation, reservation, a fault or terminal
write) fails the Session. The only extension code there is a task's `migrate`,
whose throw is caught and blocks that task; anything else that throws is a
storage failure, a host callback such as a `RegistryReader` whose `snapshot()`
throws, or a bug, and running the commit again fixes none of them. A throw in a commit
listener of the Session's own components (scheduler, submissions, views, task
graph, document observers) fails it as well, since their memory would fall
behind storage; the commit itself stands. Those listeners run at the commit's
publication (section 4), so the Session fails after the other observers and the
`observeCommits()` observers got the commit.

**User code fails only its unit.** A task phase that throws ends that task
`faulted`; a throwing `migrate` blocks it as `migration_failed`; a tool that
throws, or whose environment cannot be built, gets an error result; hooks that
throw are reported and skipped, except `beforeTool`, whose throw blocks the call;
a commit callback, `conversationCreated`, `init`, or a document's `initial`,
`migrate`, or `checkpointWhen` that throws rolls its commit back and rejects it.
Callbacks that must not fail their caller are contained: a host
`observeCommits()` observer or `subscribeClose()` listener, a watch listener, and a
view or document observer that throws, or returns a
promise that rejects, are reported, and the others still run; a watch whose
listener throws, and an observer that throws, end `listener_error`. A throwing or rejecting `onReport` is
dropped, since nothing is left to report it to, and so is a report's own
metric or event that throws. A throwing `now()` is reported once, and
`Date.now` serves instead. A telemetry adapter that throws on a commit's events
or on the active-task metric is reported as `host_error` with callback
`telemetry` (a plain Session drops it); the commit resolves, and memory and the
views keep it.

**Every report says what happened.** `onReport(report)` gets one `Report`: the
`error`, and the fields of a `ReportInfo` whose `kind` is one of:

- `storage_failed`: the error that failed the Session (a Storage error, often a
  platform reset, or the Session's own bookkeeping);
- `task_faulted`: a task ended `faulted`, because its phase threw (reason
  `threw`), or it or its abort handler was cut off `restartLimit` times (reason
  `restart_limit`, section 5.4);
- `task_interrupted`: crashes ended a task: a built-in task ended itself at the
  restart limit (reason `restart_limit`), or a generation's run ended because
  the host kept stopping while the model answered (reason `interrupted`), with
  the task's `restarts` (section 5.4);
- `migration_failed`: a task's migration threw, and the task is blocked;
- `task_outdated`: a running task keeps its old definition, which is missing
  (`missing_task`), older than the task (`task_too_old`), or newer without a
  `migrate` (`migration_failed`);
- `task_error`: a task's own `runtime.report()`, or a failure running it;
- `extension_error`: hooks, wrappers, system prompt sections, a tool's
  invalid structured output, and a nested call's dropped subject (a tool's
  `subject()` threw or gave one too long or not strict JSON), with the task
  that ran them, or for a wrapper outside a task the conversation whose agent
  was resolved;
- `host_error`: a host callback, by its `HarnessOptions` name: `now`,
  `settings`, `registry`, `env`, `models` for provider calls such as cancelling
  a deferred response, `setTimer`, `onWake`, or `telemetry` for a telemetry
  adapter that threw while a commit was published; with the task that called it,
  if one did;
- `listener_error`: a commit, close, watch, view, or document listener.

Every task report carries `task` (its ID, kind, and conversation). `extension`
names the extension whose code failed, when known. A task report names the
extension that installed the definition the task ran, as of its reservation;
built-in tasks have none. An `extension_error` names the hook's or the wrapper's
extension, or the last selected extension that provides or wraps the section or
tool; for an `afterTools` task whose result is no `AfterToolsDecision`, the
extension that installed the task's kind. A host acts on reports outside the scheduler, for example
counting faults of one task kind toward a breaker.

## 11. Backends

### 11.1 Memory

Memory storage is the reference semantics. It copies retained write values and
all read results. This deliberately simulates the ownership boundary naturally
created by SQLite encoding/decoding and JSONL serialization; it is not defensive
validation. It preserves rewindable records and reclaims latest records only
after a committed base or retirement.

### 11.2 SQLite

One SQL transaction is one storage call: the batches of a `commit()` call,
each checked before it writes. The checks read the stored state of all the
call's batches in a few statements and run in memory, each batch against what
the batches before it left; the accepted batches are written per table in
multi-row statements (rows as one JSON array parameter, rows with much text
bound column by column within Durable Objects' 100 parameters), so a call
costs a few statements whatever its number of batches (a remote SQLite pays a
round trip per statement). A copy reads its source from the
database, so the batches before it are written first. SQLite stores:

- conversation, entry, task, and submission records;
- document records;
- indexed document bases/deltas by document and commit sequence.

Live task transitions replace one row. Terminal tasks remain as small records.
Opening applies pending schema migrations in one transaction; schema version 2
rebuilds the task table to admit the `sleeping` status. A database migrated by a
newer version is refused by an older one. Document reads use indexed base-plus-tail ranges. The first implementation stores
Chord records directly; it does not translate generic operations to SQLite JSON
functions.

Schema shape, WAL checkpoint cadence, and synchronous defaults are backend
implementation choices validated by conformance, reopen, query-plan, and storage
benchmarks.

### 11.3 JSONL

JSONL depends on the portable `FileSystem` capability, not the broader
`ExecutionEnv`. It uses reclaimable sidecars without exposing them to the
harness. Persistence alone does not provide the ownership boundary: any decoded
indexes, materialized values, or caches retained in memory must be detached from
commit arguments and must not be exposed directly by reads. A JSONL backend
cannot simply add file appends around aliasing memory tables.

```text
main.jsonl       table writes, document records, and one marker per commit
doc-<id>.jsonl   one document incarnation
task-<id>.jsonl  live task replacements
```

Publication protocol:

1. Append complete prepared records to every affected sidecar.
2. Append one complete main marker listing those records.
3. Publish in memory only after the marker write succeeds.

Every commit uses this protocol; there is no standalone-sidecar fast path. A
`commit()` call appends every batch's sidecar records first, then all its
markers in one write of `main.jsonl`; reads wait while it appends.
JSONL creation accepts an `fsync` option that defaults to `false`. Without
`fsync`, it guarantees ordinary process-crash consistency, not survival of
power, host, kernel, or filesystem failure. With `fsync: true`, the backend
appends all affected sidecar records, flushes each affected sidecar, flushes the
storage directory (`flushDir`) when the commit created a sidecar or appends to
one a reclamation renamed or removed since, and only then appends the main
marker: a sidecar's content and its name both reach the disk before the marker
that confirms it. A lost reclamation rename alone is harmless (the old file
still holds every confirmed record); appends after it are not, which is why the
next commit to that sidecar flushes the directory first. A writable open with
`fsync: true` flushes the parent of each directory it made, creates `main.jsonl`
if missing, and flushes the directory once, after recovery: every name it lists,
`main.jsonl` among them, is then on disk before any marker it writes, and before
a reclamation destroys records on the strength of those markers. An open that
stopped between creating a directory and flushing its parent leaves that name to
the system's own write-back: the next open made nothing to flush. Ordinary
publication does not explicitly flush `main.jsonl`; an acknowledged tail commit
may therefore still disappear, but a marker that survives should not overtake
its sidecar data. A main-only commit has no sidecars to flush. Before
destructive reclamation with `fsync: true`, the backend flushes `main.jsonl`
once so the authorizing marker cannot disappear while its replacement or removal
survives. If that flush fails, the committed state remains published and
reclamation is deferred. A non-empty temporary replacement is also flushed
before rename.

Recovery:

- Remove torn final lines.
- Ignore and remove unconfirmed sidecar tails.
- Apply confirmed records only.
- Missing required confirmed data is corruption and opening fails.
- A later committed latest base or retirement may prove an earlier physical
  record unnecessary.
- Any uncertain append failure poisons the open backend.

A read-only open (`readOnly: true`) is for a viewer of a directory another
process writes. It creates no directory and writes nothing: torn final lines and
unconfirmed sidecar tails are skipped in memory, leftover temporary replacements
stay, and nothing is reclaimed. It holds the state committed at open, and
`commit()` rejects. Recovery reads `main.jsonl` before the sidecars, and a
writer reclaims a sidecar only after appending the marker that authorizes it, so
sidecars read while `main.jsonl` keeps its size match its markers. A recovery
that fails as corrupt while `main.jsonl` changed size raced a commit and is
retried a few times; one that fails while it stayed the same is corruption.

Reclamation starts only after the authorizing base/retirement commits. When no
sidecar records remain, it removes the sidecar directly. Otherwise, it writes a
temporary replacement, renames it, and invalidates cached file descriptors so
future appends cannot target an unlinked inode. Flushing `main.jsonl` to
authorize reclamation does not compact it. `main.jsonl` is not compacted in the
initial implementation.

## 12. API footguns

These are contracts, not invitations to add defensive machinery:

- **Detached draft work:** draft reads, draft writes, and all `Tx` operations
  reject after the Session callback settles. Fire-and-forget work that runs
  before callback settlement can still mutate the active transaction and is
  unsupported.
- **Read after write:** read every required table row before the first table
  write. Document drafts remain usable afterward; table reads do not.
- **Admission inside a commit:** `admit(tx, draft)` throws `ReadAfterWrite`
  after the commit's first table write: one admission per commit, before the
  commit's own `appendEntry()`, `createTask()`, or `createSubmission()`. The
  admission is provisional until the commit is stored: a later throw in the
  callback, or a storage failure, discards it with the rest of the commit,
  though its `pi.durable.submit` span already ended with a `result`.
- **Writing to a busy conversation:** only the Harness appends to a conversation
  with an active run. Raw entries appended by `Harness.commit()` or a custom
  task while a generation prepares its request can misplace its system prompt entries;
  use a write submission.
- **Queued items after a failed run:** failure and task abort leave the inbox alone.
  Queued follow-ups wait in `pi.inbox`, and their `wait()` does not settle, until
  the next input or queued write's boundary places them or the host withdraws
  them; a display-only write runs no boundary. A
  compaction summary is such a submission: when a manual or background
  compaction finishes in that idle conversation, its final boundary places the
  waiting follow-ups and starts a run.
- **Compaction spend:** every manual and background compaction pays for one
  summarization request per attempt, also when its summary ends stale because a
  later compaction cut further.
- **Heads and edits during compaction:** a summary reflects the context when its
  compaction selected the range. An application edit placed while it
  summarizes, such as a write replacing entry 20, is lost when the summary cuts
  past its target: the summary still describes the old entry 20, and the edit's
  target leaves the range. An application head placed meanwhile, for example
  one cutting at 85 to forget entries 10-84, is undone by a summary cutting at 90:
  that summary still describes 10-84. Place such writes before compacting.
- **Summary timestamps:** a queued summary's user message carries the time its
  compaction finished, not its placement. Code that judges usage staleness by
  message timestamps, such as pi-ai `estimateContextTokens()` over view
  messages, can misjudge; the Harness estimate uses entry order (section 8.3).
- **Raw head writes into the past:** a head written directly with `tx.appendEntry()`
  that targets an entry before the conversation's active range changes model
  context in ways a queued write would not. Use a write submission, whose stale
  check rejects it.
- **Double-counted subagent spend:** a tool that runs an owned conversation must
  not report that conversation's usage in its result; the child's `pi.usage`
  already counts it, and subtree sums would count it twice.
- **Owned work holds its owner:** a task that owns live ordinary work stays
  `completing` until that work ends (section 5.5). Foreground work an extension
  starts in a subagent's conversation holds the calling tool, and with it the
  run; interrogating a subagent while its tool is completing extends the hold.
  Esc or a host timeout ends it; work that should not hold its owner is created
  conversation-owned and `background`.
- **Work created by hooks:** hooks run inside the asking task's invocation, so
  work they create owned by that task holds it. Work that must delay a task's
  finish has to be created before the task commits its outcome; a listener
  reacting to published events afterwards cannot extend it. A run task's owned
  work must not write the transcript after the run was released.
- **Compensation in abort handlers:** an abort handler cannot create owned
  children, because its task is abort-marked. Compensate at the level
  that did the effect, in that task's own abort handler, or inline, or through
  background conversation-owned tasks awaited with `waitForTask()`; a
  non-background one would be aborted by any cascade that reaches its
  conversation.
- **Hooks in abort handlers:** a tool task's abort handler runs the `afterTool`
  chain on its `aborted` result, and abort invocations cannot be aborted. A
  slow hook delays the result, and with it `Conversation.abort()` and
  `waitForIdle()`; a hanging one holds them until the host restarts, and the
  handler's last attempt before the restart limit runs without hooks (section
  8.4).
- **Busy after the answer:** with `afterRun` hooks selected, `Submission.wait()`
  resolves at the answer while the conversation stays busy until the after-run
  tasks end: `whenBusy: "reject"` and a continue throw `ConversationBusy`, and a
  steer, also with `whenIdle: "reject"`, queues and starts the next run. With
  `onYield` tasks it resolves only once they let the answer stand.
- **Hook tasks waiting on their own run:** an `afterTools`, `onYield`, or
  after-run task that awaits `waitForIdle()` of its own conversation, or the
  settlement of a submission it made, waits for the run that waits for it, and
  never resolves. Submit and let the run's boundary place it.
- **Missing after-run tasks:** an after-run task whose definition is uninstalled
  stays blocked, and so does its run: the conversation is busy until Stop
  orphans the task.
- **Run ends are not redelivered:** an `onRunEnd` hook is called by the process
  that published the run's end, or by none: a crash right after the ending
  commit loses the call. Keep in its state only what that process's memory
  holds anyway; durable work at a run's end is a task, and a durable record of
  why the newest run failed is `pi.live.runFailure`. The Harness never awaits
  the hook: it delays nothing, and nothing waits for it.
- **Fix loops:** a follow-up an after-run task submits starts a run with a fresh
  turn budget, which asks `afterRun` again; `maxTurns` does not bound the loop,
  the extension does, for example with a counter in its own document.
- **Submissions from after-run tasks:** admit them in the task's own commit with
  `admit(tx, draft)`, before its table writes; one submitted outside a commit
  should carry a stable `requestId`, as a rerun after a crash submits it again.
- **Hook memo names:** hooks share the asking task's memo namespace with the
  task and other hooks. Prefix memo names; `pi.` is pi core's.
- **Work before a park:** a crash after a tool's external call and before its
  park is stored reruns a replay-safe `execute()`. Use an idempotency key the
  tool owns, memoized before the call.
- **No `cancel` for a first run:** a first run cut off before it parked runs no
  `cancel`; its external work is found only through that idempotency key.
- **Repeated `cancel`:** `cancel` may run after the tool's own abort handling,
  on every abort attempt, and after a crash. Make it idempotent.
- **Late and repeated signals:** a delivery to a key that holds a value gets
  `duplicate`; one after an abort, the task's end, or the deadline gets
  `closed`. Hosts answer both to the sender as final.
- **One wait per key:** a key that woke a wait cannot be slept on again; a
  second wait uses a new key. The other keys of a multi-key sleep stay open
  after one wakes it, and a later value under them is kept for a later sleep.
- **Signal values come from outside:** the schema checks their shape at
  delivery; what they mean, and who may send them, is the receiver's and the
  host's to check.
- **Gates rerun:** `beforeTool` runs again on every wake before intent and on
  registry changes, so its side effects are idempotent, its deadlines are
  memoized, and an approval binds to the arguments it saw.
- **Awaiting a parked nested call:** a caller awaiting `executeTool()` with
  `wait: true` keeps its invocation while the nested call is parked; only parking
  on handles frees it, as code mode does for a script waiting only on parked
  calls (section 7.6).
- **A parked call keeps its run busy:** new messages queue and are placed after
  the round; Stop is the way out.
- **Idle hosts:** a host whose process exits when idle hands its next `at` to
  something that outlives it before it exits (section 5.6).
- **Long transactions:** an async commit callback holds the Session mutation
  line. Never await models, tools, processes, network calls, humans, a nested
  Session commit, or a Session waiter inside it. Use methods on the current `Tx`.
- **Reads inside a commit:** `snapshot()`, `watchDoc()`,
  `getTask()`, and the other Session, Harness, and runtime reads may queue on the
  mutation line, for example to load a document not in memory. Inside a commit
  callback, which holds that line, such a read never resolves, and the line stays
  held. Only a cache hit returns, so the hang is intermittent. Read through `tx`.
- **Explicit creation:** only typed `tx.doc()` creates an absent document. Snapshot
  and watch lookup return `undefined` instead.
- **Family initialization:** the first acquisition of an absent family address
  selects its seed. Existing instances and later calls ignore seeds; a seed is
  neither identity nor an update.
- **Checkpoint starvation:** if `checkpointWhen()` never returns true, as with
  `() => false`, replay and current-only document storage can grow without bound
  while the document is live.
- **Wrong fork setting:** `current`, `initial`, and `asOf` are product semantics,
  not optimizations. Changing one changes child conversation behavior.
- **Schema stability:** document kinds and visible mount paths are
  persisted/public protocol. Value migration cannot rename a kind; a kind
  change requires explicit copy and retirement. Passing incompatible definition
  tokens that claim the same kind is unsupported caller misuse; Session does not
  maintain a document-definition registry to detect it.
- **Trusted immutable revisions:** `snapshot()`, state values, watch values, and
  their descendants may share tracker-owned containers. Never mutate them; copy
  first when mutable ownership is required. Runtime freezing is not provided.
- **Watch activation:** before `start()`, `watch.value` remains the immutable
  acquisition revision. Initialize the consumer from it first. After start, the
  property advances to each delivered immutable revision before its callback;
  every earlier reference remains stable.
- **Buffered watches:** slow or unstarted watches deliver the commits made
  meanwhile in one callback with folded operations, and past 10,000 pending
  operations one full-value root replacement, so intermediate committed states
  are omitted. A consumer that
  must audit every transition must persist each fact in an immutable entry or
  journal and scan that history explicitly.
- **Watch stop:** a listener may call and await `stop()`; it prevents future
  callbacks but neither aborts nor joins the callback already running.
- **Durable progress cadence:** clients see only committed progress. A crash may
  lose the current uncommitted throttle window.
- **Large terminal results:** terminal task records remain queryable. Put large
  results in entries or longer-lived documents and retain only their IDs in the
  outcome. Never reference a task-scoped document retired by that same outcome.
- **Raw transcript:** view entries are not model context. Rendering edits,
  display-only entries, and model filtering require the appropriate reducer.
- **Reserved `pi.` names:** task names, document kinds, entry kinds, and memo
  names starting with `pi.` are reserved for pi core: the Harness's built-ins
  and the pi app built on Durable (its plugins name theirs `pi.<plugin>.<name>`).
  Others name theirs under a prefix of their own. This is a convention: nothing
  enforces it, and reusing a built-in name collides with Harness behavior, such
  as `pi.system` entries being replayed as system messages.
- **Early resource disposal:** uninstalling or replacing an extension only stops
  new use. Freeing resources immediately can fail calls that are still running.
- **Guards left out of a selection:** a conversation with an array selection
  that omits a guard extension, such as a permissions hook, runs without it.
  Extensions are selected whole; there is no registry-wide hook or wrapper.
- **Selection edits and copies:** `{ add, remove }` always edits the host default
  selection. Written to a child that copied any selection from its owner, an
  array or an `{ add, remove }` object, it replaces that selection, so the child
  gets the host default with the edit, not the owner's selection. Compute the child's array from the resolved agent
  instead (section 7.3).
- **Copies are one-time:** a new task-owned conversation copies its owner's
  `pi.agent` at creation; later owner changes do not reach it. A fork keeps its
  `asOf` copy instead (section 2.2).
- **Environment on recovery:** a tool rerun after recovery builds its
  environment again, with the conversation's current `cwd`, which may differ
  from the first attempt's.
- **Moving default selections:** a conversation on the default selection changes
  whenever the settings or the installed extensions change; each change of a
  section's text or a tool's declaration appends a `pi.system` entry (a change
  of order alone appends nothing). The entry costs tokens. A section change
  keeps the cached prefix on providers with mid-conversation system messages;
  on the others pi-ai folds it into the leading system prompt, which can miss
  the provider prompt cache. A tool change may rewrite the request's top-level
  tool list, which can miss it even on a provider with mid-conversation system
  messages.
- **Unstable prompt text:** a section renderer whose output changes without a
  real content change, for example by embedding the time, appends a system delta
  at every request: tokens every time, and on providers without mid-conversation
  system messages a prompt cache miss every time.
- **Non-cooperative code at close:** close joins every invocation. A task
  handler, tool, or hook that ignores its signal keeps `close()` pending and
  Storage open until it returns; cancelling the close wait does not end it.
- **Objects outliving the Harness:** close the Chord objects and links that expose
  Harness state before closing the Harness. A state ended by close keeps its last value and
  never updates again.
- **Fatal storage errors:** after a storage error the Session has failed and
  closed itself; reopen it (section 10.1). Retrying the failed call cannot
  succeed: retry transient failures inside the Storage.
- **JSONL durability:** default JSONL ordering handles ordinary process crashes;
  without durable mode it does not promise acknowledged commits survive power or
  host failure.

## 13. Non-goals

Durable has no:

- whole-Session DOM;
- visible-undurable publication beyond deferred commits (section 4.1): an
  unmarked commit, and every commit that writes anything but existing latest,
  initial-fork conversation documents, is stored before anything observes it;
- Session-kernel semantic event journal or independently maintained event state;
- session-scoped rewindable documents;
- automatic checkpoint heuristic;
- automatic third-party view mounting;
- CRDT/offline multi-writer merge;
- SQL translation of arbitrary Chord operations;
- JSONL global compaction or automatic corruption repair;
- compatibility layer for earlier harness prototypes;
- forced termination of non-cooperative extension code inside one process.
