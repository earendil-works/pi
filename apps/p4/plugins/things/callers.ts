// Who calls, as a `Caller` (`contract.ts`), from its other forms: a caller key (`callerKey` of a principal, what
// `Gives` and `Things.answerOf` take; params are server code's, so any other text is refused), a principal, and the
// source a make names (`callerOf`, target §4: whom a kind's `making` writes as); and the source a principal writes as
// (`sourceOfPrincipal`) and the one its acts are kept as in history (`actorOfPrincipal`).

import { type CallerKey, invalid, type P4Principal, type PersonId, type SessionId } from "@earendil-works/p4/v1";
import { AGENTS_CALLER, type Caller, type Source, THINGS_PLUGIN } from "./contract.ts";

/** The server as a caller. */
export const SERVER: Caller = { kind: "server" };

/**
 * Who asks what a workspace gives (`Gives`): a caller, or the Agents party (`AGENTS`, its caller key `agents`: what
 * every session's agents get there, target §11). Only server code names the Agents party; no principal is it.
 */
export type Asker = Caller | { readonly kind: "agents" };

/** The Agents party as an asker. */
export const THE_AGENTS: Asker = { kind: "agents" };

/** The asker of a `Gives` caller key: a caller key's caller (`callerOfKey`), or the Agents party for `agents`. */
export function askerOfKey(key: CallerKey): Asker {
	return key === AGENTS_CALLER ? THE_AGENTS : callerOfKey(key);
}

/** The caller of a caller key (`person:<id>`, `worker:<session>`, `server`); `invalid` for any other text. */
export function callerOfKey(key: CallerKey): Caller {
	// The ids `callerKey` wrote after the prefix, typed as they were (the key's text holds no type).
	if (key.startsWith("person:")) return { kind: "person", person: key.slice("person:".length) as PersonId };
	if (key.startsWith("worker:")) return { kind: "agent", session: key.slice("worker:".length) as SessionId };
	if (key === "server") return SERVER;
	throw invalid("params", `things: ${key} is no caller key`);
}

/** Who `principal` is as a caller: a person, a session's agent (its worker), the server. */
export function callerOfPrincipal(principal: P4Principal): Caller {
	switch (principal.kind) {
		case "person":
			return { kind: "person", person: principal.person };
		case "worker":
			return { kind: "agent", session: principal.session };
		case "server":
			return SERVER;
	}
}

/** The source of what the things plugin itself writes: Pi, the first start's owner, a workspace's Guests group. */
export const THINGS: Source = { kind: "plugin", plugin: THINGS_PLUGIN };

/**
 * The source of what `principal` does by hand (a put-in, a member added, a group made): `manual` for a person or a
 * session's agent (their acts for others stay when they go: no cleanup reaches them), the things plugin (`THINGS`) for
 * the server. Not who made a thing: that is `actorOfPrincipal`.
 */
export function sourceOfPrincipal(principal: P4Principal): Source {
	return principal.kind === "server" ? THINGS : MANUAL;
}

/** The source of an act by hand (see `sourceOfPrincipal`): who did it is not recorded, and no cleanup takes it back. */
export const MANUAL: Source = { kind: "manual" };

/**
 * Whose act something done in `by`'s name is, as a row's source: a person's or an agent's is by hand (`MANUAL`), as
 * `sourceOfPrincipal` says of a principal; an automated source's (a thing, a provider, a plugin) its own.
 */
export function actsAs(by: Source): Source {
	return by.kind === "person" || by.kind === "agent" ? MANUAL : by;
}

/**
 * Who acts as `principal`, kept as history (a thing's or a workspace's `madeBy`): a person, a session's agent, or (the
 * server) the things plugin (`THINGS`).
 */
export function actorOfPrincipal(principal: P4Principal): Source {
	switch (principal.kind) {
		case "person":
			return { kind: "person", person: principal.person };
		case "worker":
			return { kind: "agent", session: principal.session };
		case "server":
			return THINGS;
	}
}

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
