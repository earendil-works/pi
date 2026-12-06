// The session's row facts (target §9, "The session's row facts"; §14): what every list shows of a session, derived from
// its agent thing's row and published to the World after A's own commits (`setRowFacts`: its own commit, idempotent).
// One object publishes them (`FactsPublisher`): after each applied report, and once at its start for every row (the
// start pass), so a crash between a report's commit and its publication leaves no stale row past the next start.
//
// The rule (one source of truth, no order to keep across callers): a session's publications run one at a time, and each
// reads, at its own turn, A's row as committed now and the World's facts of the session, and writes only when they
// differ. So the last publication of a session always shows its newest committed row: a start pass that compared an
// older row can never write that row's facts over a report's, a publication that failed is made by the next one (it
// still differs), and a change the World already shows (a subagent's activity) writes nothing. Nothing is recorded per
// publication: a report costs one keyed read of A's row and a read of the World's memory, and a things commit only when
// the facts changed.

import {
	type Attention,
	type Context,
	type EpochMs,
	type FacetHost,
	method,
	obj,
	type P4Principal,
	type Reference,
	reportError,
	SessionId,
} from "@earendil-works/p4/v1";
import { setRowFacts, Things } from "@earendil-works/p4/v1/server";
import { type RunState, type SessionSummary, SessionWorkspace } from "./contract.ts";
import { pages } from "./pages.ts";
import { sessionsPlugin } from "./plugin.ts";
import { AgentStore } from "./store.ts";

/** A session's facts: when it was last active, what it asks of its viewers, its summary. */
type Facts = { readonly touchedAt: EpochMs; readonly attention: Attention; readonly summary: SessionSummary };

/** The sessions' facts publisher (server code of this plugin): see the file's head. */
export const FactsPublisher = sessionsPlugin.local("facts-publisher", {
	version: 1,
	params: {},
	members: {
		/** Publishes session `session`'s facts as its agent thing's row says now, if the World shows others. */
		publish: method(obj({ session: SessionId })),
	},
});

/** What the facts are derived from: an agent thing's row. */
type FactsSource = {
	readonly createdAt: EpochMs;
	readonly lastMessageAt: EpochMs;
	readonly run: RunState;
	readonly busy: number;
	readonly answeredAt: EpochMs;
};

/**
 * The facts of a session whose agent thing's row is `row`: last active at its newest message (its making before the
 * first); failed, else working, else nothing (the World's `needs-you` has no producer in a session); the summary
 * without a failure's detail.
 */
export function factsOf(row: FactsSource): Facts {
	const { run, busy, answeredAt } = row;
	const reason = run.kind === "failed" || run.kind === "stopped" ? run.reason : undefined;
	const attention: Attention = run.kind === "failed" ? "failed" : busy > 0 ? "working" : "none";
	return {
		touchedAt: row.lastMessageAt || row.createdAt,
		attention,
		summary: { run: run.kind, ...(reason === undefined ? {} : { reason }), busy, answeredAt },
	};
}

/** Whether `a` and `b` are the same facts, field by field. */
export function sameFacts(a: Facts, b: Facts): boolean {
	return a.touchedAt === b.touchedAt && a.attention === b.attention && sameSummary(a.summary, b.summary);
}

/** Whether `a` and `b` are the same summary, field by field. */
function sameSummary(a: SessionSummary, b: SessionSummary): boolean {
	return a.run === b.run && a.reason === b.reason && a.busy === b.busy && a.answeredAt === b.answeredAt;
}

/**
 * Serves `FactsPublisher` on `host`: a `local` with empty params lives as long as the host, so its start pass runs once
 * at the host's start.
 */
export function serveFacts(host: FacetHost<P4Principal>): void {
	host.serve(FactsPublisher, (_params, self) => {
		const store = self.get(AgentStore, {});
		const things = self.get(Things, {});
		/** Each session's publication under way: the next waits for it (the entry goes when the last one settles). */
		const turns = new Map<SessionId, Promise<void>>();
		const publish = (session: SessionId, context: Context): Promise<void> => {
			// `publishNow` reports its failures and never rejects.
			const run = (turns.get(session) ?? Promise.resolve()).then(() => publishNow(store, things, session, context));
			turns.set(session, run);
			void run.then(() => {
				if (turns.get(session) === run) turns.delete(session);
			});
			return run;
		};
		self.onLive(async (ctx) => void (await healFacts(store, things, publish, ctx)));
		return { publish: async ({ session }, ctx) => publish(session, ctx).then(() => null) };
	});
}

/**
 * Publishes session `session`'s facts now (a turn of its own: see the file's head): A's row read now and the World's
 * facts of the session read now (none: archived or gone, nothing to publish), set when they differ. A refusal or
 * failure is reported, A's commit stands, and the next publication makes it.
 */
async function publishNow(
	store: Reference<typeof AgentStore>,
	things: Reference<typeof Things>,
	session: SessionId,
	context: Context,
): Promise<void> {
	try {
		const [row] = (await store.agents.ofSession.page({ session }, 1, context)).items;
		if (row === undefined) return;
		const [world] = await things.factsOf({ rows: [session] }, context);
		if (world === undefined || sameAsWorld(factsOf(row), world)) return;
		await setRowFacts(things, SessionWorkspace, { row: session, ...factsOf(row) }, context);
	} catch (error) {
		// Ending with the caller (a reload, the server's close) is no failure: the next start's pass publishes them.
		if (context.abortSignal?.aborted !== true) {
			reportError(`sessions: ${session}'s facts were not published`, error, context);
		}
	}
}

/** The World's facts of a row, as `Things.factsOf` answers them. */
type WorldFacts = Awaited<ReturnType<Reference<typeof Things>["factsOf"]>>[number];

/** Whether the World shows `facts` (its summary is the kind's in use: this plugin's `SessionSummary`, or none yet). */
function sameAsWorld(facts: Facts, world: WorldFacts): boolean {
	const summary = world.summary as SessionSummary | null;
	return summary !== null && sameFacts(facts, { touchedAt: world.touchedAt, attention: world.attention, summary });
}

/**
 * The start pass: every agent thing's row in key order, a page at a time; for each the World's facts of its session
 * (keyed reads of its cached lines: an archived or gone session is none, healed at the first start after its restore),
 * published through `publish` where they differ from what the row derives (which reads the row again at its turn).
 * Answers how many it asked to publish.
 */
export async function healFacts(
	store: Reference<typeof AgentStore>,
	things: Reference<typeof Things>,
	publish: (session: SessionId, context: Context) => Promise<void>,
	context: Context,
): Promise<number> {
	let asked = 0;
	for await (const rows of pages(store.agents.all, {}, context)) {
		const held = await things.factsOf({ rows: rows.map(({ session }) => session) }, context);
		const world = new Map(held.map((facts) => [facts.row, facts]));
		for (const row of rows) {
			const now = world.get(row.session);
			if (now === undefined || sameAsWorld(factsOf(row), now)) continue;
			await publish(row.session, context);
			asked++;
		}
	}
	return asked;
}
