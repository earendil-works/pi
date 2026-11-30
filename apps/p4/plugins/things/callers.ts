// Who calls, as a `Caller` (`contract.ts`), from its other forms: a caller key (`callerKey` of a principal, what
// `Gives` and `Things.answerOf` take; params are server code's, so any other text is refused), a principal, and the
// source a make names (`callerOf`, target §4: whom a kind's `making` writes as); and the source a principal writes as.

import { invalid, type P4Principal } from "@earendil-works/p4/v1";
import { type Caller, type Source, THINGS_PLUGIN } from "./contract.ts";

/** The server as a caller. */
export const SERVER: Caller = { kind: "server" };

/** The caller of a caller key (`person:<id>`, `worker:<session>`, `server`); `invalid` for any other text. */
export function callerOfKey(key: string): Caller {
	if (key.startsWith("person:")) return { kind: "person", person: key.slice("person:".length) };
	if (key.startsWith("worker:")) return { kind: "agent", session: key.slice("worker:".length) };
	if (key === "server") return SERVER;
	throw invalid("params", `things: ${key} is no caller key`);
}

/** Who `principal` is as a caller: a person, a session's agent (its worker), the server. */
export function callerOfPrincipal(principal: P4Principal): Caller {
	switch (principal.kind) {
		case "person":
			return { kind: "person", person: principal.id };
		case "worker":
			return { kind: "agent", session: principal.session };
		case "server":
			return SERVER;
	}
}

/**
 * The source of what `principal` does by hand (a put-in, a member added, a group made): `manual` for a person or a
 * session's agent (their acts for others stay when they go: no cleanup reaches them), the things plugin for the server.
 * Not who made a thing (`madeBy` keeps the person or the agent, as history).
 */
export function sourceOfPrincipal(principal: P4Principal): Source {
	return principal.kind === "server" ? { kind: "plugin", plugin: THINGS_PLUGIN } : MANUAL;
}

/** The source of an act by hand (see `sourceOfPrincipal`). */
const MANUAL: Source = { kind: "manual" };

/**
 * Whom `by` (who makes a thing) writes as in a kind's `making` (a note's author): a person or a session's agent as
 * itself; a thing, a sign-in provider or a plugin as the server.
 */
export function callerOf(by: Source): Caller {
	switch (by.kind) {
		case "person":
			return { kind: "person", person: by.person };
		case "agent":
			return { kind: "agent", session: by.session };
		case "thing":
		case "provider":
		case "plugin":
		// No one's own: an act by hand makes nothing.
		case "manual":
			return SERVER;
	}
}
