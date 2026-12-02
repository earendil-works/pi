// The session's row facts (target §9, "The session's row facts"; §14): what every list shows of a session, derived from
// its agent thing's row and published to the World after A's own commits (`setRowFacts`: its own commit, idempotent).
// A report whose facts differ from the row's before publishes them before it answers (`own-agent.ts`); once the
// plugin's server part is live, one pass over A's rows compares each with the World's facts (keyed reads of its
// cached lines) and publishes only the stale ones, so a crash between a report's commit and its publication leaves no
// stale row past the next start. Nothing is recorded per publication.

import {
	ATTENTION,
	type Attention,
	type Context,
	int,
	obj,
	oneOf,
	type Reference,
	reportError,
	type Static,
} from "@earendil-works/p4/v1";
import { setRowFacts, type Things } from "@earendil-works/p4/v1/server";
import { type RunState, type SessionSummary, SessionWorkspace, SessionSummary as Summary } from "./contract.ts";
import type { AgentStore } from "./store.ts";

/** A session's facts: when it was last active, what it asks of its viewers, its summary. */
export const SessionFacts = obj({
	touchedAt: int({ min: 0 }),
	attention: oneOf(...ATTENTION),
	summary: Summary.schema,
});

/** A session's facts (see `SessionFacts`). */
export type SessionFacts = Static<typeof SessionFacts>;

/** What the facts are derived from: an agent thing's row. */
export type FactsSource = {
	readonly createdAt: number;
	readonly lastMessage: number;
	readonly run: RunState;
	readonly busy: number;
	readonly waiting: number;
	readonly answeredAt: number;
};

/** The longest reason a summary carries (its schema's bound). */
const REASON_MAX = 200;

/**
 * The facts of a session whose agent thing's row is `row`: last active at its newest message (its making before the
 * first); failed, else waiting for someone, else working, else nothing; the summary without a failure's detail.
 */
export function factsOf(row: FactsSource): SessionFacts {
	const { run, busy, answeredAt } = row;
	const reason = run.kind === "failed" || run.kind === "stopped" ? run.reason : undefined;
	return {
		touchedAt: row.lastMessage || row.createdAt,
		attention: attentionOf(row),
		summary: {
			run: run.kind,
			...(reason === undefined ? {} : { reason: reason.slice(0, REASON_MAX) }),
			busy,
			answeredAt,
		},
	};
}

/** What a session asks of its viewers (see `factsOf`). */
function attentionOf({ run, busy, waiting }: FactsSource): Attention {
	if (run.kind === "failed") return "failed";
	if (waiting > 0) return "needs-you";
	return busy > 0 ? "working" : "none";
}

/** Whether `a` and `b` are the same facts, field by field. */
export function sameFacts(a: SessionFacts, b: SessionFacts): boolean {
	return a.touchedAt === b.touchedAt && a.attention === b.attention && sameSummary(a.summary, b.summary);
}

/** Whether `a` and `b` are the same summary, field by field. */
function sameSummary(a: SessionSummary, b: SessionSummary): boolean {
	return a.run === b.run && a.reason === b.reason && a.busy === b.busy && a.answeredAt === b.answeredAt;
}

/**
 * Publishes session `session`'s facts (after A's commit): a refusal or failure is reported, and A's commit stands; the
 * next report, or the next start's pass, publishes again.
 */
export async function publishFacts(
	things: Reference<typeof Things>,
	session: string,
	facts: SessionFacts,
	context: Context,
): Promise<void> {
	try {
		await setRowFacts(things, SessionWorkspace, { row: session, ...facts }, context);
	} catch (error) {
		// Ending with the caller (a reload, the server's close) is no failure: the next start's pass publishes them.
		if (context.abortSignal?.aborted !== true)
			reportError(`sessions: ${session}'s facts were not published`, error, context);
	}
}

/**
 * How many agent things' rows the start pass reads at a time: a batch of keyed reads, every row visited (not a
 * bound on what is healed).
 */
const PASS_PAGE = 500;

/**
 * The start pass: every agent thing's row in key order, a page at a time; for each the World's facts of its session
 * (keyed reads of its cached lines: an archived or gone session is none, healed at the first start after its restore),
 * published only where they differ from what the row derives. Answers how many it published.
 */
export async function healFacts(
	store: Reference<typeof AgentStore>,
	things: Reference<typeof Things>,
	context: Context,
): Promise<number> {
	let published = 0;
	let after: string | undefined;
	do {
		const page = await store.agents.all.page({}, PASS_PAGE, context, after === undefined ? {} : { after });
		const held = await things.factsOf({ rows: page.items.map(({ session }) => session) }, context);
		const world = new Map(held.map((facts) => [facts.row, facts]));
		for (const row of page.items) {
			const now = world.get(row.session);
			if (now === undefined) continue;
			const facts = factsOf(row);
			// The World's summary is the kind's in use: this plugin's `SessionSummary`, or none yet.
			const summary = now.summary as SessionSummary | null;
			if (summary !== null && sameFacts(facts, { touchedAt: now.touchedAt, attention: now.attention, summary }))
				continue;
			await publishFacts(things, row.session, facts, context);
			published++;
		}
		after = page.next;
	} while (after !== undefined);
	return published;
}
