// The debug plugin's own names, shared by its worker and page facets: `SessionDebug`, the session's worker read for
// debugging, and the shapes its methods answer. Durable's raw values (documents, entries, the task graph) travel as
// `unknown` and are typed here; the page casts each one once, where it reads it.

import { int, method, obj, opt, Session, SessionId, unknown, whileFollowed } from "@earendil-works/pi-roam/v1";
import { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { debugPlugin } from "./plugin.ts";

/** How many entries one `steps` page holds at most. */
export const STEPS_PAGE_MAX = 200;

/** A page of a conversation's entries as steps: the newest before `before` (none: the newest), `limit` of them. */
export const StepsQuery = obj({
	conversation: ConversationKey,
	before: opt(int({ min: 1 })),
	limit: int({ min: 1, max: STEPS_PAGE_MAX }),
});

/** One entry of a conversation, whole. */
export const EntryQuery = obj({ conversation: ConversationKey, entry: int({ min: 1 }) });

/**
 * A session's worker read for debugging (`pi.debug.session-debug`, on the session's worker): what Durable stores and
 * runs for the session. Configure on the session's agent thing (Editor) gives all of it: the prompt it shows holds the
 * agents' instructions and files read from where they work, more than a transcript's reader sees.
 */
export const SessionDebug = debugPlugin.remote("session-debug", {
	version: 1,
	params: { session: SessionId },
	hostAddress: ({ session }) => Session({ session }),
	admission: obj({}),
	state: {
		/** Durable's live task graph (`TaskGraph`), followed while read. */
		tasks: whileFollowed(unknown()),
	},
	methods: {
		/** The worker process, where the session is stored, Durable's scheduling and usage (`WorkerOverview`). */
		overview: method(obj({}), unknown()),
		/** One conversation: its record, resolved agent, prompt and tools in effect, context and documents. */
		conversation: method(obj({ conversation: ConversationKey }), unknown()),
		/** A page of a conversation's entries as steps (`StepsPage`), newest last. */
		steps: method(StepsQuery, unknown()),
		/** One entry whole, its images' bytes left out (`EntryRecord`). */
		entry: method(EntryQuery, unknown()),
		/** Durable's inspection: each task's state and why it is blocked, the queued and placed submissions. */
		inspect: method(obj({}), unknown()),
	},
	ticks: {
		configure: { gives: ["tasks", "overview", "conversation", "steps", "entry", "inspect"] },
	},
});

/** The worker's process and the session's storage, as `SessionDebug.overview` answers them. */
export type WorkerOverview = {
	readonly process: {
		readonly pid: number;
		readonly node: string;
		readonly platform: string;
		readonly arch: string;
		readonly uptimeMs: number;
		readonly rss: number;
		readonly heapUsed: number;
		readonly heapTotal: number;
		readonly external: number;
	};
	/** The worker's private directory (its store, Durable's tables among it) and the files in it with their sizes. */
	readonly storage: {
		readonly dir: string;
		readonly files: readonly { readonly name: string; readonly bytes: number }[];
	};
	readonly durable: {
		readonly scheduling: "paused" | "running" | "closing";
		/** The harness began closing (the session's work ended). */
		readonly closing: boolean;
		/** Some task can run now or runs (Durable's `wake().active`). */
		readonly active: boolean;
		/** The earliest sleep's deadline (epoch ms), if one is armed. */
		readonly wakeAt: number | null;
		readonly tasks: number;
		readonly submissions: number;
		/** Every conversation's `pi.usage` summed (`UsageState`). */
		readonly usage: JsonLike;
	};
	/** Durable's run settings the plugins give (`HarnessSettings`), as JSON. */
	readonly runSettings: JsonLike;
};

/** A JSON value as the worker sends it (functions and images' bytes left out). */
export type JsonLike = null | boolean | number | string | readonly JsonLike[] | { readonly [key: string]: JsonLike };

/** One conversation as `SessionDebug.conversation` answers it. */
export type ConversationDetail = {
	/** Durable's conversation record: its owner task (a subagent's), its fork parent. */
	readonly record: JsonLike;
	readonly agent: AgentDetail;
	readonly prompt: PromptInEffect;
	readonly context: ContextDetail;
	/** Durable's documents of the conversation by kind (`pi.agent`, `pi.provider`, `pi.live`, `pi.inbox`, `pi.usage`). */
	readonly docs: Readonly<Record<string, JsonLike>>;
};

/** The conversation's agent as Durable resolves it now (`Conversation.agent`). */
export type AgentDetail = {
	readonly model: { readonly provider: string; readonly modelId: string } | null;
	readonly thinkingLevel: string;
	readonly cwd: string | null;
	readonly maxTurns: number | null;
	readonly instructions: string | null;
	readonly compaction: JsonLike;
	readonly extensions: readonly ExtensionDetail[];
	/** The tools a request offers the model, in order. */
	readonly tools: readonly string[];
	/** The tools nested calls (code mode's scripts) resolve among. */
	readonly callable: readonly string[];
	/** Section keys the agent renders before each request, in order. */
	readonly sections: readonly string[];
};

/** One extension selected for the conversation, as Durable resolves it. */
export type ExtensionDetail = {
	readonly name: string;
	readonly namespace: string | null;
	readonly tools: readonly string[];
	readonly sections: readonly string[];
	/** Each hook: the task it hooks and its handlers' names (`beforeTool`, ...). */
	readonly hooks: readonly { readonly task: string; readonly handlers: readonly string[] }[];
	readonly tasks: readonly string[];
};

/**
 * The system prompt and tools the model has now, replayed from the `pi.system` entries in context: what the provider
 * was sent, never a fresh render.
 */
export type PromptInEffect = {
	/** The base text before the sections (Durable writes none; another writer may). */
	readonly content: string;
	/** Sections in the order the model has them. */
	readonly sections: readonly { readonly key: string; readonly text: string }[];
	/** Tool declarations in the order the model has them. */
	readonly tools: readonly ToolDeclaration[];
	/** The `pi.system` entries in context, oldest first: the baseline and the changes after it. */
	readonly systemEntries: readonly number[];
};

/** A tool as the model sees it declared. */
export type ToolDeclaration = { readonly name: string; readonly description: string; readonly parameters: JsonLike };

/** The context the next request sends (`Conversation.context`). */
export type ContextDetail = {
	/** The newest head marker (a compaction's summary, a reset), if any. */
	readonly head: number | null;
	/** The active entries, oldest first. */
	readonly entries: readonly number[];
	/** Each model message of the context, in order: its role, size and the tool it is of. */
	readonly messages: readonly ContextMessage[];
	/** The newest model response in context: what its request sent and got, by the provider's count. */
	readonly lastRequest: {
		readonly at: number;
		readonly model: string;
		readonly input: number;
		readonly cacheRead: number;
		readonly cacheWrite: number;
		readonly output: number;
	} | null;
};

/** One model message of the context (see `ContextDetail`). */
export type ContextMessage = {
	readonly role: "system" | "user" | "assistant" | "toolResult";
	/** Characters of its text, thinking, tool arguments and tool output. */
	readonly chars: number;
	readonly images: number;
	/** The tool a result or call is of. */
	readonly tool?: string;
};

/** A page of steps (`SessionDebug.steps`): newest last; `more` while older entries exist. */
export type StepsPage = { readonly steps: readonly Step[]; readonly more: boolean };

/** One entry of a conversation, summarized for the trace: its kind and what its model messages say. */
export type Step = {
	readonly entry: number;
	readonly kind: string;
	/** The task that appended it. */
	readonly task: number | null;
	/** A head marker's first active entry (a compaction's, a reset's). */
	readonly head: number | null;
	/** UTF-8 bytes of its `data`, JSON (0: none). */
	readonly dataBytes: number;
	readonly messages: readonly StepMessage[];
};

/** One model message of a step, by role. */
export type StepMessage =
	| {
			readonly role: "user";
			readonly at: number;
			readonly chars: number;
			readonly images: number;
			readonly preview: string;
	  }
	| {
			readonly role: "assistant";
			readonly at: number;
			readonly durationMs: number | null;
			readonly provider: string;
			readonly model: string;
			readonly responseModel: string | null;
			readonly api: string;
			readonly thinkingLevel: string | null;
			readonly stopReason: string;
			readonly errorMessage: string | null;
			readonly usage: Usage;
			readonly textChars: number;
			readonly thinkingChars: number;
			readonly calls: readonly { readonly id: string; readonly name: string; readonly bytes: number }[];
			readonly preview: string;
	  }
	| {
			readonly role: "toolResult";
			readonly at: number;
			readonly durationMs: number | null;
			readonly call: string;
			readonly tool: string;
			readonly isError: boolean;
			readonly chars: number;
			readonly images: number;
			readonly nested: readonly NestedCall[];
			/** False when the nested calls' record dropped some. */
			readonly nestedComplete: boolean;
			readonly preview: string;
	  }
	| {
			readonly role: "system";
			readonly at: number;
			/** Sections set by this entry (new or changed). */
			readonly sections: readonly string[];
			readonly removed: readonly string[];
			readonly toolsAdded: readonly string[];
			readonly toolsRemoved: readonly string[];
			readonly contentChars: number;
	  };

/** A call a tool made to another tool (code mode's script calls), as the tool's result records it. */
export type NestedCall = {
	readonly name: string;
	/** Its arguments as compact JSON, cut for display (`null`: not recorded). */
	readonly args: string | null;
	/** `unfinished`: still running when the calling tool finished, or cancelled. */
	readonly status: "ok" | "error" | "unfinished";
	readonly durationMs: number | null;
	readonly error: string | null;
};

/** A model response's tokens and cost (pi-ai's `Usage`, the fields shown). */
export type Usage = {
	readonly input: number;
	readonly output: number;
	readonly cacheRead: number;
	readonly cacheWrite: number;
	readonly reasoning: number | null;
	readonly cost: number;
};
