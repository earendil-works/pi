// The harness plugin's contract for worker facets (`@earendil-works/p4/v1/worker/harness`, target §6, §19): what the
// things a session's agent gets are made of (a kind's part, the tools of acting kinds, the session's objects,
// `defineTool`), and the registries the harness serves on a session's worker. `HarnessPlugins`: extensions installed in
// every conversation (decision 135). `HarnessSettings`: Durable's run settings a plugin gives the session. `HeldThings`
// and `SessionSettings`: what the agent holds and the session's desired model and locations, which the sessions plugin
// publishes and the harness applies (Chord §25: an optional dependency is a registry its dependent owns).
// `SessionHarness`: the open harness, for the transcript and the reporter.

import type {
	Context,
	EpochMs,
	NativeWatchable,
	Reference,
	TableItem,
	Watchable,
	Workspace,
} from "@earendil-works/p4/v1";
import type { AgentKind } from "@earendil-works/p4/v1/sessions";
import type {
	CompactionSettings,
	HarnessSettings as DurableSettings,
	EntryId,
	Extension,
	Harness,
	SubmissionId,
	ToolExecutionApi,
} from "@earendil-works/pi-durable";
import type { ExecutionEnv } from "@earendil-works/pi-durable/env";
import type {
	ConversationKey,
	ExpandedInput,
	InputAuthor,
	Location,
	LocationInput,
	ModelChoice,
	ToolsAllowlist,
} from "./contract.ts";
import type { HeldThing, SessionObjects } from "./harness-part.ts";
import { harnessPlugin } from "./plugin.ts";

export { againWhen } from "./again-when.ts";
// The things a session's agent gets: its kinds' parts, the tools of acting kinds, the session's objects, a make as the
// agents and a thing opened for one call.
export {
	inEffectAt,
	MAKER_NOTE,
	makeAsAgents,
	makeWorkspaceAsAgents,
	noPlace,
	WORKSPACE_FROM,
} from "./agent-make.ts";
export { getThing, getThingWith } from "./get-thing.ts";
export {
	answered,
	type CodeModeReply,
	type CodeModeTool,
	type DirectTool,
	defineTool,
	type GivenAnswer,
	type HarnessEffects,
	type HarnessLocation,
	type HarnessPart,
	type HarnessTool,
	type HeldThing,
	type InterfaceHeld,
	type SessionObjects,
} from "./harness-part.ts";
export {
	type ExactPart,
	type InterfaceHarness,
	InterfaceHarnessParts,
	interfaceSlot,
	type KindPart,
	type ThingHarness,
	ThingHarnessParts,
	thingHarness,
} from "./thing-harness.ts";
export {
	type KindTool,
	KindTools,
	type KindToolsDeclaration,
	type KindToolsEntry,
	thingTools,
	workspaceTools,
} from "./thing-tools.ts";

/**
 * Extensions installed in every conversation of the session, before work resumes: one contribution per facet, an array.
 * By extension name; the first by plugin name wins a name, a second is reported. Their tools are installed as a part's
 * are: behind code mode unless `direct`, `scope: "main"` kept to top-level conversations, `deferred` and `callers` the
 * harness's. The array takes Durable's `Extension`, so a pre-built or Durable-made extension needs no type argument:
 * a tool made without `defineTool` is outside its type check, and one behind code mode without an output schema
 * resolves in a script as its text (Durable's rule for any schema-less tool).
 */
export const HarnessPlugins = harnessPlugin.registry<readonly Extension[], ReadonlyMap<string, TableItem<Extension>>>(
	"plugins",
	{ version: 1 },
);

/**
 * The text tagged section `key` showed last (`shown`, Durable's sections in effect: each as `<key>\n…\n</key>`), its
 * tags taken off; `undefined` when it shows none. What a section renders while what it reads is not there yet (a cold
 * worker's first request): kept, never dropped and added again later, which would make Durable send the whole prompt
 * again.
 */
export function shownText(shown: Readonly<Record<string, string>>, key: string): string | undefined {
	const text = shown[key];
	return text?.slice(`<${key}>\n`.length, -`\n</${key}>`.length);
}

/** Durable's run settings a plugin may give (its extension selection stays the harness's: every installed one). */
export type RunSettings = Omit<DurableSettings, "extensions">;

/**
 * Durable's run settings for the session, read at each use. Each top-level field has one owner: the first contribution
 * by plugin name that sets it; another that sets it too is reported and that field of it left out. An object field
 * (`stream`, `retry`, `compaction`) is one field, not merged across plugins. No contribution: Durable's defaults.
 */
export const HarnessSettings = harnessPlugin.registry<RunSettings, RunSettings>("settings", { version: 1 });

/**
 * One value of the holding: the held things by slot, and the session's objects it holds as the worker (its
 * `Workspace` and its agent thing), both live when it is published (the harness gives parts nothing without them).
 */
export type Holding = {
	readonly here: Reference<typeof Workspace>;
	readonly agent: Reference<typeof AgentKind.contract>;
	/**
	 * By slot (a kind's name for its part, `interfaceSlot` for an interface-wide part), each slot's things nearest last
	 * (by depth, then id); a slot whose list didn't change keeps its array.
	 */
	readonly things: ReadonlyMap<string, readonly HeldThing[]>;
};

/**
 * What the session's agent holds: `undefined` until the holding first published (it publishes only once its objects
 * are live); `null` when no plugin contributes one (no holding on this worker, or a moment of a reload). A published
 * value stays while its objects go down: the harness follows their states, gives the parts only a live pair, and keeps
 * the holding it applied last while no new one is published and that one's pair stays live (a hand-over); the old
 * holding releasing its objects (after the hand-over, or at once when its plugin goes) withdraws everything.
 */
export const HeldThings = harnessPlugin.registry<Holding | undefined, Holding | undefined | null>("held", {
	version: 1,
});

/**
 * What the session's people and agents chose, as the sessions plugin follows it from the server's agent row: which
 * conversation is the main one (`main`: the session's model and location are its, a send without a conversation goes
 * to it), the model new top-level conversations are made with and the location they work at, and each conversation's
 * own choices, which
 * the harness makes its agent match: its model with its thinking level, once the models have it (`null` or absent:
 * none of its own, the agent's left as it is), and its compaction (`null`: cleared, back to the run settings; absent:
 * none of its own, a fork or subagent keeping the one it inherited); `location: null`: it works nowhere; `tools`: a
 * subagent's allowlist, made its Durable tools filter (`tool-allowlist.ts`; `null`: cleared); `archived`: an archived
 * subagent, which the subagents plugin stops; `name` (and `forkedAt`, a fork's entry): a subagent, named by the
 * main agent at its spawn (the session's registry of subagents, which the reporter follows), which the harness ignores;
 * `reply`: a one-shot subagent's reply schema, which the harness gives that conversation as its `reply` tool
 * (`reply.ts`). A conversation with its own entry
 * follows it: change its model or compaction through the row, as the harness overwrites a change made in Durable
 * directly when it walks the entry next. An unchanged entry keeps its objects. `ended`: the session's work ended (it
 * was archived or removed: the server no longer lets its worker in), so the harness freezes it: it closes Durable
 * (stopped tasks written back as pending, queued inputs kept) and stops the worker; a worker started after a restore
 * resumes where it was. `known: false`: the work ended before any settings were known, so there is no main conversation
 * and nothing to run on (Durable closes as at any end).
 */
export type SessionSettings = KnownSettings | { readonly known: false; readonly ended: true };

/** The session's settings once known (see `SessionSettings`). */
export type KnownSettings = {
	readonly known: true;
	readonly ended: boolean;
	readonly main: ConversationKey;
	readonly model: ModelChoice | null;
	readonly location: Location | null;
	readonly conversations: ReadonlyMap<
		ConversationKey,
		{
			readonly model?: ModelChoice | null;
			readonly compaction?: CompactionSettings | null;
			readonly location?: Location | null;
			readonly tools?: ToolsAllowlist | null;
			readonly archived?: true;
			readonly name?: string;
			readonly forkedAt?: EntryId;
			readonly reply?: object;
		}
	>;
};

/**
 * Whether the calling conversation (`api.conversationId`, a script's nested call's too) is top-level: no task owns it
 * (the main one, or a branch of the session's tree), unlike a subagent's. Only the conversation's record says it: a
 * session has several top-level conversations, so an id (the main one's among them) can't tell. The commit writes
 * nothing and never reaches storage.
 */
export async function topLevel(
	api: Pick<ToolExecutionApi, "commit" | "conversationId">,
	context: Context,
): Promise<boolean> {
	const record = await api.commit((tx) => tx.conversation(api.conversationId), context);
	return record?.owner === undefined;
}

/**
 * The session's settings: `undefined` while the sessions plugin has none yet; `null` when nothing contributes them (no
 * session on this worker: no model is chosen, no conversation works anywhere).
 */
export const SessionSettings = harnessPlugin.registry<SessionSettings | undefined, SessionSettings | undefined | null>(
	"session-settings",
	{ version: 1 },
);

/** The earliest sleep's deadline (`undefined`: no sleep armed), published anew at each change of `wakeAt`. */
export type Deadline = { readonly wakeAt: EpochMs | undefined };

/** The session's open harness, for the transcript and the reporter. */
export type OpenHarness = {
	/** Durable's harness, for following conversations and the task graph. */
	readonly durable: Harness;
	/**
	 * Whether this harness began closing its Durable (the session's work ended: archived or removed), for good: a read
	 * of its Durable refused from then on is the close's expected outcome, no failure.
	 */
	readonly closing: boolean;
	/** The earliest sleep's deadline (Durable's `wake().at`), live: the reporter sends each change. */
	readonly deadline: NativeWatchable<Deadline>;
	/**
	 * The session's objects the parts and kind tools get (`SessionObjects`), for work done as the agents outside a part
	 * (a mention's check and expansion): `undefined` while no holding is applied (before the first, once withdrawn).
	 */
	readonly objects: SessionObjects | undefined;
	/**
	 * Where conversation `conversation` works now: while a run is under way, where that run started (a move applies
	 * from its next run); else its own location, else its owner's, else the session's.
	 */
	location(conversation: ConversationKey, context: Context): Promise<Location | undefined>;
	/**
	 * Where each conversation works now, live, by its key (a JSON record, as every watchable's value): a running one
	 * where its run started (pinned at the run's first call for its environment, until the run ends), else the root and
	 * each conversation with a location of its own where the settings want them; a conversation working nowhere is left
	 * out. What follows the places the agents work in (the prompt plugin's AGENTS.md loads) opens and closes by it.
	 */
	readonly locations: Watchable<Readonly<Record<ConversationKey, Location>>>;
	/** The execution environment at `location`, as the agents' tools get it there (`undefined`: none there). */
	env(location: LocationInput, context: Context): Promise<ExecutionEnv | undefined>;
	/**
	 * Waits until what the agent holds is applied, its parts are ready and their effects ran, and the settings are
	 * applied: at most the harness's ready bound (past it, or on a failure, it goes on, reported), at once once the
	 * session's work ended; rejects only when `context` is cancelled. What `submit` waits before it places an input.
	 */
	ready(context: Context): Promise<void>;
	/**
	 * The one way to start work: waits as `ready` does, then has `mentions` expand the send (given the send's one
	 * deadline: the ready bound from the call, what readiness left of it; answering the text to place, which a
	 * rewrite at send may have replaced, and the mentions at their places in it), fits their images to the
	 * conversation's model, and submits that text by `author` to `conversation` (the main one when `undefined`), placed
	 * as an input entry with the sender block first and the expansions last (`inputDraft`). While the conversation
	 * works, `whenBusy` says how the input reaches it (Durable's: `steer`, at its next step; `followUp`, the default,
	 * once the run ended). One readiness per send; the end of the session's work is checked again at the write.
	 */
	submit(
		conversation: ConversationKey | undefined,
		input: {
			readonly text: string;
			readonly requestId: string;
			readonly author: InputAuthor;
			readonly whenBusy?: "steer" | "followUp";
			readonly mentions?: (deadline: EpochMs, context: Context) => Promise<ExpandedInput>;
		},
		context: Context,
	): Promise<SubmissionId>;
};

/** The open harness (see `OpenHarness`); `undefined` until it is open. */
export const SessionHarness = harnessPlugin.registry<OpenHarness, OpenHarness | undefined>("session", { version: 1 });
