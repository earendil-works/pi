// Resolves ranked transcript matches as the person asking, without holding a session worker.

import {
	allow,
	type Ctx,
	callerKeyOf,
	constant,
	deny,
	type FacetHost,
	isChordError,
	Locate,
	NOT_ASKED,
	type PersonId,
	type PiRoamPrincipal,
	type Reference,
	type SessionId,
	type ThingId,
} from "@earendil-works/pi-roam/v1";
import { SessionAccess } from "@earendil-works/pi-roam/v1/server";
import { type SearchHit, type SearchPlace, type SearchQuery, SessionSearch } from "./contract.ts";
import { SearchIndex } from "./own.server.ts";

/** Serves transcript search to a person; no method takes a caller or session filter from the wire. */
export function serveSessionSearch(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(
		SessionSearch,
		(_params, _principal, { person }, self) => {
			const index = self.get(SearchIndex, {});
			return { search: (args, ctx) => search(index, person, args, ctx) };
		},
		{
			admit: (_params, principal) =>
				constant(principal.kind === "person" ? allow({ person: principal.person }) : deny("search: people only")),
		},
	);
}

/** Bounds the number of live references under way at once, not the number of sessions checked. */
const ACCESS_BATCH = 16;

async function search(
	index: Reference<typeof SearchIndex>,
	person: PersonId,
	{ query, limit }: SearchQuery,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<SearchHit[]> {
	const candidates = await index.matchingSessions({ query }, ctx);
	const visible = new Set<SessionId>();
	for (let at = 0; at < candidates.length; at += ACCESS_BATCH) {
		ctx.abortSignal?.throwIfAborted();
		const batch = candidates.slice(at, at + ACCESS_BATCH);
		const readable = await Promise.all(batch.map((session) => mayReadLive(person, session, ctx)));
		for (const [i, allowed] of readable.entries()) if (allowed) visible.add(batch[i]!);
	}
	while (visible.size > 0) {
		const hits = await index.visibleMatches({ query, sessions: [...visible], limit }, ctx);
		// Authorization may change during the first pass. Refresh only the sessions about to be returned.
		const sessions = [...new Set(hits.map(({ session }) => session))];
		const current = new Map<SessionId, SearchPlace>();
		for (let at = 0; at < sessions.length; at += ACCESS_BATCH) {
			for (const [session, place] of await places(person, sessions.slice(at, at + ACCESS_BATCH), ctx)) {
				current.set(session, place);
			}
		}
		if (current.size === sessions.length) return hits.map((hit) => ({ ...hit, place: current.get(hit.session)! }));
		for (const session of sessions) if (!current.has(session)) visible.delete(session);
	}
	return [];
}

async function mayReadLive(person: PersonId, session: SessionId, ctx: Ctx<PiRoamPrincipal>): Promise<boolean> {
	const access = await sessionAccess(session, person, ctx);
	try {
		return hasRead(access) !== null;
	} finally {
		access.release();
	}
}

async function places(
	person: PersonId,
	sessions: readonly SessionId[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Map<SessionId, SearchPlace>> {
	const values = await Promise.all(sessions.map((session) => searchPlace(person, session, ctx)));
	const found = new Map<SessionId, SearchPlace>();
	for (const [i, place] of values.entries()) if (place !== null) found.set(sessions[i]!, place);
	return found;
}

async function searchPlace(
	person: PersonId,
	session: SessionId,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<SearchPlace | null> {
	const access = await sessionAccess(session, person, ctx);
	try {
		const given = hasRead(access);
		if (given !== null) {
			const located = await locateSession(session, given.agentThing, ctx);
			if (located === null || hasRead(access) === null) return null;
			const title = located.path.at(-1)?.name;
			if (title === undefined) return null;
			const path = located.path.slice(0, -1).map(({ workspace, kind, name }) => ({ workspace, kind, name }));
			return { title, path, placement: { kind: "live" } };
		}
	} finally {
		access.release();
	}
	return null;
}

function sessionAccess(session: SessionId, person: PersonId, ctx: Ctx<PiRoamPrincipal>) {
	return ctx.get(SessionAccess, { session, callerKey: callerKeyOf({ kind: "person", person }) });
}

function hasRead(access: Reference<typeof SessionAccess>) {
	const given = access.state.value.kind === "live" ? access.answer.value : null;
	return given?.ticks.includes("read") === true ? given : null;
}

async function locateSession(session: SessionId, thing: ThingId, ctx: Ctx<PiRoamPrincipal>) {
	try {
		const locate = await ctx.get(Locate, { ...NOT_ASKED, workspace: session, thing });
		try {
			const located = locate.state.value.kind === "live" ? locate.located.value : null;
			return located?.kind === "ready" ? located : null;
		} finally {
			locate.release();
		}
	} catch (error) {
		if (isChordError(error) && error.code === "forbidden") return null;
		throw error;
	}
}
