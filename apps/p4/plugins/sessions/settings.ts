// The settings follower on a session's worker (target §9, "Models and locations: one writer"; §19): `OwnAgent`'s
// settings and choices as the harness takes them (`SessionSettings`, this facet's one contribution): the main
// conversation and the defaults for new top-level conversations (`settings`) and each conversation's own choices by key (`choices`, a whole list: a set
// compaction gives the field, its `null` included, so a clear applies at a worker's first follow too; one never set
// leaves it out, so an inherited compaction stays). The choices' map is made again only when the list changes, so a
// change of the defaults alone keeps it and the harness applies no conversation's entry again. `ended` once `OwnAgent`
// is denied: the session is no workspace of the World (archived or removed), so its work ends, keeping the choices last
// followed (ended before any were known: `known: false`, no main and no choices), and the follower ends the worker (`WorkerRuntime.end`) at once, as the first to see it. This worker then
// only stops; once the session is admitted again (restored), its next worker follows the choices and does the work.
// `undefined` until the agent thing's row is there and both are known.

import {
	type Context,
	contribute,
	type FacetHost,
	type P4Principal,
	type Reference,
	type RefState,
	until,
	untilAborted,
	withCancel,
} from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { WorkerRuntime } from "@earendil-works/p4/v1/worker";
import { SessionSettings, type SessionSettings as Settings } from "@earendil-works/p4/v1/worker/harness";
import type { ConversationInfo, ConversationSetting } from "./contract.ts";
import { type FollowedSettings, OwnAgent } from "./own.ts";
import { sessionsPlugin } from "./plugin.ts";

/** The settings once known. */
type Known = Extract<Settings, { known: true }>;

/** Serves the settings follower on `host`. */
export function serveSettings(host: FacetHost<P4Principal>): void {
	contribute(host, sessionsPlugin.id("settings"), (self) => {
		const runtime = self.registry(WorkerRuntime);
		const published = self.writable<Settings | undefined>(undefined);
		self.contribute(SessionSettings, published);
		/** The settings last followed while admitted (what an ended session keeps). */
		let followed: Known | undefined;
		/** The server's defaults and choices they were made from: unchanged ones make no new settings. */
		let from: FollowedSettings | null | undefined;
		let chosen: readonly ConversationSetting[] | undefined;
		let archived: readonly ConversationInfo[] | undefined;
		/** The choices by conversation, made again only from new `chosen` or `archived` rows. */
		let conversations: Known["conversations"] = new Map();
		/** Publishes the live members (all followed: the choices and the archived are lists, with no value until then). */
		const publishLive = (own: Reference<typeof OwnAgent>) => {
			const value = own.settings.value;
			const rows = own.choices.value.rows;
			const fold = own.archived.value.rows;
			if (value !== from || rows !== chosen || fold !== archived) {
				if (rows !== chosen || fold !== archived) conversations = choicesOf(rows, fold);
				from = value;
				chosen = rows;
				archived = fold;
				followed =
					value === null
						? undefined
						: {
								known: true,
								ended: false,
								main: value.main,
								model: value.model,
								location: value.location,
								conversations,
							};
			}
			published.set(followed);
		};
		// `OwnAgent` is held here, not declared: the contribution stands from the facet's load (the harness waits on it).
		// Its state is followed on its own, from the start, so a denial at any point (while the members are still being
		// opened too) publishes `ended`; the members are followed only while it is live, again after a restore.
		self.onLive(async (ctx) => {
			const own = runtime.value.host.hold(OwnAgent, { session: runtime.value.session }, ctx);
			const states = await own.state.watch(ctx);
			/** Ends the members' follow of the current live spell. */
			let leave: ((reason: Error) => void) | undefined;
			const changed = (state: RefState) => {
				if (state.kind === "live") return;
				leave?.(LEFT);
				if (state.kind === "failed" && state.cause.kind === "denied") {
					published.set(followed === undefined ? { known: false, ended: true } : { ...followed, ended: true });
					// The end is the worker's, at once and for good: a restore before the harness saw it erases nothing.
					runtime.value.end();
				}
			};
			try {
				changed(states.value);
				states.start(async (call) => {
					if (call.kind === "value") changed(call.value);
				});
				for (;;) {
					await until(own.state, (state) => state.kind === "live", ctx);
					const spell = withCancel(ctx);
					leave = spell.cancel;
					// Left again before this turn ran: its observer ended no spell.
					if (own.state.value.kind !== "live") spell.cancel(LEFT);
					await followMembers(own, publishLive, spell.context);
				}
			} finally {
				leave?.(LEFT);
				await states.stop();
				own.release();
			}
		});
	});
}

/**
 * Each conversation's own choices by key (`rows`), the archived subagents (`archived`, A's conversations' rows) marked
 * so, also one with no choice of its own.
 */
function choicesOf(
	rows: readonly ConversationSetting[],
	archived: readonly ConversationInfo[],
): Known["conversations"] {
	const choices = new Map<ConversationKey, Choices>(rows.map((entry) => [entry.conversation, entry]));
	for (const { conversation } of archived) choices.set(conversation, { ...choices.get(conversation), archived: true });
	return choices;
}

/** One conversation's own choices, as the settings give them. */
type Choices = NonNullable<ReturnType<Known["conversations"]["get"]>>;

/** Why a live spell's follow ended: the reference left `live` (denied, ended), or the follower stopped. */
const LEFT = new Error("sessions: OwnAgent is no longer live");

/**
 * Follows `own`'s members until `context` aborts, publishing through `publish` once both have a value and at each
 * change. A denial while they open ends their watch; the state's observer published what it means, so that end is
 * no failure.
 */
async function followMembers(
	own: Reference<typeof OwnAgent>,
	publish: (own: Reference<typeof OwnAgent>) => void,
	context: Context,
): Promise<void> {
	const opened: { stop(): Promise<unknown> }[] = [];
	try {
		const settings = await own.settings.watch(context);
		opened.push(settings);
		const choices = await own.choices.watch(context);
		opened.push(choices);
		const archived = await own.archived.watch(context);
		opened.push(archived);
		publish(own);
		// A denied reference's member gets one failed call: the state's observer handles that.
		for (const member of [settings, choices, archived]) {
			member.start(async () => {
				if (own.state.value.kind === "live") publish(own);
			});
		}
		await untilAborted(context);
	} catch (error) {
		if (context.abortSignal?.aborted !== true && own.state.value.kind === "live") throw error;
	} finally {
		await Promise.all(opened.map((watch) => watch.stop()));
	}
}
