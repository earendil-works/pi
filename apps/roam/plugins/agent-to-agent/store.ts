// The agent to agent store on the server, serving `A2AStore` (`own.server.ts`): each session's inbox where one was set;
// the reply grants, one per message a session sent that started with another, spent by one send back; and a record of
// every send by its request id, so a request seen again (a restart, a repeated call) answers what it was and neither
// grants nor spends again. Rows are keyed by sessions, not things: a session's go with its removal (`forget`, the
// sessions plugin's `SessionRemoved`). It checks no caller: the kind's methods decide.

import {
	and,
	bool,
	EpochMs,
	epochNow,
	eq,
	type FacetHost,
	gt,
	type PiRoamPrincipal,
	query,
	SessionId,
	str,
} from "@earendil-works/pi-roam/v1";
import type { Inbox } from "./contract.ts";
import { A2AStore } from "./own.server.ts";
import { agentToAgentPlugin } from "./plugin.ts";

/** One row per session whose inbox was set: what, and whether the session was Private then. The key. */
const Inboxes = agentToAgentPlugin.table("inboxes", {
	version: 1,
	columns: { session: SessionId, inbox: str<Inbox>(), whilePrivate: bool() },
	key: ["session"],
});

/**
 * One row per grant, keyed by the request id of the message that gave it. `by_pair`: a replier's grants per sender,
 * oldest first (spending, owing, listing); `by_from`: a sender's grants (a removal's).
 */
const Grants = agentToAgentPlugin.table("grants", {
	version: 1,
	columns: { request: str(), from: SessionId, to: SessionId, at: EpochMs },
	key: ["request"],
	indexes: { by_pair: ["to", "from", "at"], by_from: ["from"] },
});

/**
 * One row per send by its request id, kept until either session is removed: who sent it to whom, and whether it
 * started (granting a reply), replied, or is a reply still pending. So a request seen again answers what it was and
 * neither grants nor spends again. `by_from`, `by_to`: a removal's.
 */
const Sends = agentToAgentPlugin.table("sends", {
	version: 1,
	columns: { request: str(), from: SessionId, to: SessionId, as: str<"message" | "reply" | "pending">() },
	key: ["request"],
	indexes: { by_from: ["from"], by_to: ["to"] },
});

/** Serves `A2AStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(A2AStore, (_params, self) => {
		const inboxes = self.table(Inboxes);
		const grants = self.table(Grants);
		const sends = self.table(Sends);
		/** `to`'s grants to send back to `from`, the oldest first: `by_pair`. */
		const pair = (from: SessionId, to: SessionId) =>
			query(Grants)
				.where((row) => and(eq(row.to, to), eq(row.from, from)))
				.orderBy((row) => row.at, "asc");
		return {
			inboxes: self.queries(
				inboxes,
				{ map: ({ inbox, whilePrivate }) => ({ inbox, whilePrivate }), reads: ["inbox", "whilePrivate"] },
				// The key: one row or none.
				{
					ofSession: ({ session }: { session: SessionId }) =>
						query(Inboxes).where((row) => eq(row.session, session)),
				},
			),
			inboxOf: ({ session }, ctx) =>
				self.tx(async (tx) => {
					const row = await tx.get(inboxes, { session });
					return row === undefined ? null : { inbox: row.inbox, whilePrivate: row.whilePrivate };
				}, ctx),
			setInbox: ({ session, inbox, whilePrivate }, ctx) =>
				self.tx(async (tx) => {
					tx.put(inboxes, { session, inbox, whilePrivate });
					return null;
				}, ctx),
			sent: ({ request }, ctx) => self.tx(async (tx) => (await tx.get(sends, { request }))?.as ?? null, ctx),
			started: ({ request, from, to }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(sends, { request });
					if (known !== undefined) return known.as;
					tx.put(sends, { request, from, to, as: "message" });
					tx.put(grants, { request, from, to, at: epochNow() });
					return "message" as const;
				}, ctx),
			replied: ({ request, from, to }, ctx) =>
				self.tx(async (tx) => {
					const known = await tx.get(sends, { request });
					if (known !== undefined) return { kind: "known", as: known.as } as const;
					// The grant `from` holds to answer `to`: given by a message `to` sent `from`.
					const oldest = (await tx.page(grants, pair(to, from), 1)).items[0];
					if (oldest === undefined) return { kind: "none" } as const;
					tx.delete(grants, { request: oldest.request });
					tx.put(sends, { request, from, to, as: "pending" });
					return { kind: "spent", grant: oldest } as const;
				}, ctx),
			placed: ({ request }, ctx) =>
				self.tx(async (tx) => {
					tx.update(sends, { request }, { as: "reply" });
					return null;
				}, ctx),
			unreplied: ({ request, grant }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(sends, { request });
					tx.put(grants, grant);
					return null;
				}, ctx),
			owes: ({ from, to }, ctx) =>
				self.tx(async (tx) => (await tx.page(grants, pair(from, to), 1)).items.length > 0, ctx),
			owedTo: ({ to, after, limit }, ctx) =>
				self.tx(async (tx) => {
					// One seek per sender (`by_pair`): the first grant past the last sender listed, however many each holds.
					const found: SessionId[] = [];
					let last = after;
					while (found.length < limit) {
						const next = (
							await tx.page(
								grants,
								query(Grants)
									.where((row) =>
										last === undefined ? eq(row.to, to) : and(eq(row.to, to), gt(row.from, last)),
									)
									// `by_pair`'s whole order: the senders, then each one's grants.
									.orderBy((row) => row.from, "asc")
									.orderBy((row) => row.at, "asc"),
								1,
							)
						).items[0];
						if (next === undefined) break;
						found.push(next.from);
						last = next.from;
					}
					return found;
				}, ctx),
			forget: ({ session }, ctx) =>
				self.tx(async (tx) => {
					tx.delete(inboxes, { session });
					// `by_pair`'s prefix and `by_from`.
					tx.deleteWhere(grants, (row) => eq(row.to, session));
					tx.deleteWhere(grants, (row) => eq(row.from, session));
					tx.deleteWhere(sends, (row) => eq(row.from, session));
					tx.deleteWhere(sends, (row) => eq(row.to, session));
					return null;
				}, ctx),
		};
	});
}
