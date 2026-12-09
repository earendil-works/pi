// Who has a session open now (target §9, "Who is here"), served on the server: `SessionPresence { session }`, held by
// every page showing the session, says how many people hold it and the first few by name; `SessionHere { session }`,
// held only while someone looks at the list, gives everyone by name, a page at a time. It is Chord's presence (design
// §19): the host's list of the references to `SessionPresence` objects (`host.references`), one entry per tab from the
// moment its hold is allowed until it is released, its link drops or its admission turns to a denial (a revoked
// invite, a removal: the session's `SessionAccess` answer gone). Nothing is stored, sent or timed. One host-wide object
// (`Presences`) groups that list by session once per change, a person once per session however many tabs, by name;
// each session's views read their session's row, kept as the same array while it is unchanged, so a change elsewhere
// tells their holders nothing, and a join tells a `SessionPresence` holder a count (its `first` only when the first
// ones change): never the whole list.

import {
	type Admission,
	type Admit,
	allow,
	arr,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	map,
	ordered,
	type P4Principal,
	type Presence,
	SessionId,
} from "@earendil-works/p4/v1";
import { callerKey, SessionAccess } from "@earendil-works/p4/v1/server";
import { FIRST_HERE, PresentPerson, SessionHere, SessionPresence } from "./contract.ts";
import { sessionsPlugin } from "./plugin.ts";

/** Every session's people here now (see the file's head), for `SessionPresence`'s views. */
const Presences = sessionsPlugin.local("presences", {
	version: 1,
	params: {},
	members: { bySession: map(arr(PresentPerson)) },
});

/** Who is in each session, by session id (plain data, never changed once made). */
type BySession = Record<string, PresentPerson[]>;

/** A session's people in `SessionHere`'s order: by name, then by id (`bySession`'s). */
const HereOrder = ordered(PresentPerson, { key: ["person"], order: ["name", "person"] });

/** A session's people as an ordered member, for `SessionHere`'s pages (a list reads it through a reference). */
const HereRows = sessionsPlugin.local("here-rows", {
	version: 1,
	params: { session: SessionId },
	members: { rows: HereOrder },
});

/** How many people `SessionHere` sends at first, and per `more`. */
const PAGE = 50;

/** Serves `SessionPresence`, `SessionHere` and what is behind them (`Presences`, `HereRows`) on `host`. */
export function servePresence(host: FacetHost<P4Principal>): void {
	host.serve(Presences, (_params, self) => {
		// The rows of the last change: a session's row kept when its people are the same.
		let last: BySession = {};
		return {
			bySession: self.derive([host.references(SessionPresence)], ([references]) => {
				last = bySession(references, last);
				return last;
			}),
		};
	});
	host.serve(
		SessionPresence,
		({ session }, _principal, _admitted, self) => {
			const { bySession: all } = self.get(Presences, {});
			return {
				count: self.derive([all], ([by]) => by[session]?.length ?? 0),
				// Chord sends a derive's change as its diff, an equal value nothing: a join further down tells the count.
				first: self.derive([all], ([by]) => (by[session] ?? NOBODY).slice(0, FIRST_HERE)),
			};
		},
		{ admit: admitted },
	);
	host.serve(HereRows, ({ session }, self) => {
		const { bySession: all } = self.get(Presences, {});
		return {
			// Attached only while a list reads it: the session's row now, then each new one whole.
			rows: self.ordered(async (observer, ctx) => {
				const watch = await all.watch(ctx);
				let shown = watch.value[session] ?? NOBODY;
				watch.start(async (call, context) => {
					if (call.kind === "failed") return observer.advance(call, context);
					const next = call.value[session] ?? NOBODY;
					if (next === shown) return;
					shown = next;
					// A new row whole: a replace (Chord's watch op `r`).
					const replaced: Parameters<FollowObserver<PresentPerson[]>["advance"]>[0] = {
						kind: "value",
						value: next,
						ops: [["r", next]],
						retired: false,
					};
					observer.advance(replaced, context);
				});
				return { value: shown, detach: () => void watch.stop() };
			}),
		};
	});
	host.serve(
		SessionHere,
		({ session }, _principal, _admitted, self) => {
			const list = self.list("here", self.get(HereRows, { session }).rows, { first: PAGE });
			return { list: list.value, more: (ctx) => list.more(ctx) };
		},
		{ admit: admitted },
	);
}

/** Who may hold a session's presence or its list: a person let in on its agent thing (live), the server; no worker. */
const admitted: Admit<typeof SessionPresence | typeof SessionHere, P4Principal> = ({ session }, principal, self) => {
	switch (principal.kind) {
		case "server":
			return constant(HERE);
		case "worker":
			return constant(NOT_HERE);
		case "person": {
			const { answer } = self.get(SessionAccess, { session, callerKey: callerKey(principal) });
			return self.derive([answer], ([given]) => (given === null ? NOT_HERE : HERE));
		}
	}
};

const NOBODY: PresentPerson[] = [];

const HERE: Admission<Record<string, never>> = allow({});

const NOT_HERE: Admission<never> = deny("sessions: no access to this session");

/**
 * The people holding `SessionPresence` (`references`: people only; a server's or a worker's hold names nobody), by
 * session, each person once (their first tab's name), by name; a session's row from `previous` where its people are
 * the same, in the same order.
 */
export function bySession(
	references: readonly Presence<typeof SessionPresence, P4Principal>[],
	previous: BySession,
): BySession {
	const grouped = new Map<SessionId, Map<string, PresentPerson>>();
	for (const { params, principal } of references) {
		if (principal?.kind !== "person") continue;
		let people = grouped.get(params.session);
		if (people === undefined) {
			people = new Map();
			grouped.set(params.session, people);
		}
		if (!people.has(principal.person))
			people.set(principal.person, { person: principal.person, name: principal.name });
	}
	const next: BySession = {};
	for (const [session, people] of grouped) {
		const row = [...people.values()].sort(byName);
		const kept = previous[session];
		next[session] = kept !== undefined && samePeople(kept, row) ? kept : row;
	}
	return next;
}

/** By name, then by id: one order for everyone. */
function byName(a: PresentPerson, b: PresentPerson): number {
	return a.name.localeCompare(b.name) || (a.person < b.person ? -1 : a.person > b.person ? 1 : 0);
}

/** Whether `a` and `b` list the same people with the same names, in the same order. */
function samePeople(a: readonly PresentPerson[], b: readonly PresentPerson[]): boolean {
	return a.length === b.length && a.every((row, i) => row.person === b[i]!.person && row.name === b[i]!.name);
}
