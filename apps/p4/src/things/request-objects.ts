// The signed-in person's Inbox. Opening an asking conversation is a separate permission.

import {
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	forbidden,
	isChordError,
	type P4Principal,
	type SessionId,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { ThingsStore } from "./contract.server.ts";
import { RequestInbox, type RequestView, type StoredRequestView } from "./request-contract.ts";

/** Serves the Inbox under the signed-in person, never a person supplied by the caller. */
export function serveRequestInbox(host: FacetHost<P4Principal>): void {
	host.serve(
		RequestInbox,
		(_params, principal, _admitted, self) => {
			if (principal.kind !== "person") throw forbidden("notGiven");
			const { person } = principal;
			const store = self.get(ThingsStore, {});
			const latest = self.liveQuery(store.inboxChanges.latest, { person }, { first: 1 });
			return {
				revision: self.derive([latest, store.requestAccessRevision], ([page, access]) => {
					const newest = page.rows[0];
					return newest === undefined ? "" : `${newest}:${access}`;
				}),
				count: (_args, ctx) => store.inboxCount({ person }, ctx),
				page: async (args, ctx) => {
					const { rows, ...page } = await store.inboxPage({ ...args, person }, ctx);
					const bySession = new Map<SessionId, Promise<boolean>>();
					const mayRead = (session: SessionId) => {
						let reading = bySession.get(session);
						if (reading === undefined) {
							reading = mayReadTranscript(session, principal, ctx);
							bySession.set(session, reading);
						}
						return reading;
					};
					return { ...page, rows: await Promise.all(rows.map((row) => projectRequest(row, mayRead))) };
				},
			};
		},
		{ admit: (_params, principal) => constant(principal.kind === "person" ? allow({}) : deny("notGiven")) },
	);
}

async function projectRequest(
	{ askingSession, conversation, ...view }: StoredRequestView,
	mayRead: (session: SessionId) => Promise<boolean>,
): Promise<RequestView> {
	if (askingSession !== undefined && !(await mayRead(askingSession))) return { ...view, asker: "Agent" };
	return conversation === undefined ? view : { ...view, conversation };
}

async function mayReadTranscript(session: SessionId, principal: P4Principal, ctx: Ctx<P4Principal>): Promise<boolean> {
	try {
		const { answer } = await ctx.get(
			SessionAccess,
			{ session, callerKey: callerKey(principal) },
			{ readyTimeout: 1_000 },
		);
		const held = await answer.watch(ctx);
		try {
			return held.value?.ticks.includes("read") === true;
		} finally {
			await held.stop();
		}
	} catch (error) {
		if (isChordError(error, "unavailable") || isChordError(error, "not_ready") || isChordError(error, "forbidden"))
			return false;
		throw error;
	}
}
