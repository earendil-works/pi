// The harness plugin's contract for worker facets (target §19): the registries the harness serves on a session's
// worker. `HarnessPlugins`: extensions installed in every conversation (decision 135). `HarnessSettings`: Durable's run
// settings a plugin gives the session. `HeldThings` and `SessionSettings`: what the agent holds and the session's
// desired model and locations, which the sessions plugin publishes and the harness applies (base-internal; Chord §25:
// an optional dependency is a registry its dependent owns). `SessionHarness`: the open harness, for the transcript and
// the reporter. `/v1/worker` re-exports it.

import { type Context, defineRegistry, type NativeWatchable, type TableItem } from "@earendil-works/p4/v1";
import type { HeldThing } from "@earendil-works/p4/v1/worker";
import type {
	CompactionSettings,
	HarnessSettings as DurableSettings,
	Extension,
	Harness,
	SubmissionId,
} from "@earendil-works/pi-durable";
import type { ConversationKey, Location, ModelChoice } from "./contract.ts";

/**
 * Extensions installed in every conversation of the session, before work resumes: one contribution per facet, an array.
 * By extension name; the first by plugin name wins a name, a second is reported. Their tools are installed as a part's
 * are: behind code mode unless `direct`, `scope: "main"` kept to top-level conversations, `deferred` and `callers` the
 * harness's. The array takes Durable's `Extension`, so a pre-built or Durable-made extension needs no type argument:
 * a tool made without `defineTool` is outside its type check, and one behind code mode without an output schema
 * resolves in a script as its text (Durable's rule for any schema-less tool).
 */
export const HarnessPlugins = defineRegistry<readonly Extension[], ReadonlyMap<string, TableItem<Extension>>>(
	"harness.plugins",
	{ version: 1 },
);

/** Durable's run settings a plugin may give (its extension selection stays the harness's: every installed one). */
export type RunSettings = Omit<DurableSettings, "extensions">;

/**
 * Durable's run settings for the session, read at each use. Each top-level field has one owner: the first contribution
 * by plugin name that sets it; another that sets it too is reported and that field of it left out. An object field
 * (`stream`, `retry`, `compaction`) is one field, not merged across plugins. No contribution: Durable's defaults.
 */
export const HarnessSettings = defineRegistry<RunSettings, RunSettings>("harness.settings", { version: 1 });

/** One value of the holding: the workspace its things are held in, and the held things by kind name. */
export type Holding = {
	readonly workspace: string;
	/**
	 * By kind name, each kind's things nearest last (by depth, then id); a kind whose list didn't change keeps its
	 * array.
	 */
	readonly things: ReadonlyMap<string, readonly HeldThing[]>;
};

/**
 * What the session's agent holds: `undefined` while the holding is not ready yet; `null` when no plugin contributes one
 * (no holding on this worker: the agent holds nothing, no part is called and nothing a part gave stays).
 */
export const HeldThings = defineRegistry<Holding | undefined, Holding | undefined | null>("harness.held", {
	version: 1,
});

/**
 * What the session's people and agents chose, as the sessions plugin follows it from the server's agent row: the model
 * new top-level conversations are made with and the location they work at, and each conversation's own choices, which
 * the harness makes its agent match: its model with its thinking level, once the models have it (`null` or absent:
 * none of its own, the agent's left as it is), and its compaction (`null`: cleared, back to the run settings; absent:
 * none of its own, a fork or subagent keeping the one it inherited); `location: null`: it works nowhere; `archived`:
 * an archived subagent, which the subagents plugin stops; the harness ignores it. A conversation with its own entry
 * follows it: change its model or compaction through the row, as the harness overwrites a change made in Durable
 * directly when it walks the entry next. An unchanged entry keeps its objects. `ended`: the session's work ended (it
 * was archived or removed: the server no longer lets its worker in), so the harness aborts its top-level conversations,
 * refuses sends, resumes nothing and keeps the worker up for nothing, until it is restored.
 */
export type SessionSettings = {
	readonly ended: boolean;
	readonly model: ModelChoice | null;
	readonly location: Location | null;
	readonly conversations: ReadonlyMap<
		ConversationKey,
		{
			readonly model?: ModelChoice | null;
			readonly compaction?: CompactionSettings | null;
			readonly location?: Location | null;
			readonly archived?: true;
		}
	>;
};

/**
 * The session's settings: `undefined` while the sessions plugin has none yet; `null` when nothing contributes them (no
 * session on this worker: no model is chosen, no conversation works anywhere).
 */
export const SessionSettings = defineRegistry<SessionSettings | undefined, SessionSettings | undefined | null>(
	"harness.session-settings",
	{ version: 1 },
);

/**
 * One publication of the earliest sleep's deadline: each change of `at` (a clear included) is a new object, and an
 * acknowledgement names that object, never an equal value published before or after it, nor another harness's (a
 * reload's).
 */
export type Deadline = { readonly at: number | undefined };

/** The session's open harness, for the transcript and the reporter. */
export type OpenHarness = {
	/** Durable's harness, for following conversations and the task graph. */
	readonly durable: Harness;
	/** The earliest sleep's deadline (Durable's `wake().at`), live: the reporter sends each publication's `at`. */
	readonly deadline: NativeWatchable<Deadline>;
	/**
	 * The server applied the report carrying publication `deadline` (the object the reporter read from this harness's
	 * `deadline`): counted only while it is this harness's current publication, so the worker may stop when idle. A
	 * reply for an older publication, or for another harness's, counts for nothing; any later publication with a deadline
	 * keeps the worker busy until that one is acknowledged, so an idle stop never strands a sleep.
	 */
	acknowledged(deadline: Deadline): void;
	/** Where conversation `conversation` works now: its own location, else its owner's, else the session's. */
	location(conversation: ConversationKey, context: Context): Promise<Location | undefined>;
	/**
	 * The one way to start work: waits until what the agent holds is applied, its parts are ready and their effects ran
	 * (each at most the harness's ready bound), then submits `text` to `conversation` (the main one when `undefined`).
	 */
	submit(
		conversation: ConversationKey | undefined,
		input: { readonly text: string; readonly requestId: string },
		context: Context,
	): Promise<SubmissionId>;
};

/** The open harness (see `OpenHarness`); `undefined` until it is open. */
export const SessionHarness = defineRegistry<OpenHarness, OpenHarness | undefined>("harness.session", { version: 1 });
