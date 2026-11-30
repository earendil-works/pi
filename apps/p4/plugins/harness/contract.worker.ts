// The harness plugin's contract for worker facets (target §19): the registries the harness serves on a session's
// worker. `HarnessPlugins`: extensions installed in every conversation (decision 135). `HarnessSettings`: Durable's run
// settings a plugin gives the session. `SessionSettings`: the session's desired model and locations, which the sessions
// plugin follows from the server and the harness applies (base-internal, beside the holding's `HeldThings`).
// `SessionHarness`: the open harness, for the transcript and the reporter. `/v1/worker` re-exports it.

import { type Context, defineRegistry, type NativeWatchable, type TableItem } from "@earendil-works/p4/v1";
import type { HarnessSettings as DurableSettings, Extension, Harness, SubmissionId } from "@earendil-works/pi-durable";
import type { ConversationKey, Location, ModelChoice } from "./contract.ts";

/**
 * Extensions installed in every conversation of the session, before work resumes: one contribution per facet, an array.
 * By extension name; the first by plugin name wins a name, a second is reported.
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

/**
 * What the session's people and agents chose, as the sessions plugin follows it from the server: the model and the
 * location new top-level conversations start with, and each conversation's own choices (`location: null` there: it
 * works nowhere; `archived`: an archived subagent, which the subagents plugin stops; the harness ignores it).
 */
export type SessionSettings = {
	readonly model: ModelChoice | null;
	readonly location: Location | null;
	readonly conversations: ReadonlyMap<
		ConversationKey,
		{ readonly model?: ModelChoice | null; readonly location?: Location | null; readonly archived?: true }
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

/** The session's open harness, for the transcript and the reporter. */
export type OpenHarness = {
	/** Durable's harness, for following conversations and the task graph. */
	readonly durable: Harness;
	/** The earliest sleep's deadline (Durable's `wake().at`), live: the reporter sends it on every change. */
	readonly deadline: NativeWatchable<number | undefined>;
	/**
	 * The server applied a report carrying deadline `at`: the worker may stop when idle while no other deadline is
	 * pending (an unacknowledged one keeps it busy, so an idle stop never strands a sleep).
	 */
	acknowledged(at: number | undefined): void;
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
