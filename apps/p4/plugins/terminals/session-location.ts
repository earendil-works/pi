// Where a session works: its own agent thing's location (the main conversation's machine and folder), where a new
// terminal of the pane opens. The pane says so up front when it works nowhere, instead of offering New.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import type { Location } from "@earendil-works/p4/v1/harness";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { useThing, useThings } from "@earendil-works/p4/v1/web";

/** Where a session works, as far as the pane needs it: not known yet, at a location, or nowhere. */
export type SessionWhere =
	| { readonly kind: "loading" }
	| { readonly kind: "somewhere"; readonly location: Location }
	| { readonly kind: "nowhere" };

/** Not known yet. */
const LOADING: SessionWhere = { kind: "loading" };

/** Nowhere. */
const NOWHERE: SessionWhere = { kind: "nowhere" };

/** Where session `session` works (see `SessionWhere`). */
export function useSessionWhere(session: SessionId): SessionWhere {
	// The session's own agent thing: its kind's last row, linked right here (rows come nearest last).
	const agents = useThings(session, { kind: AgentKind });
	const nearest = agents.kind === "ready" ? agents.rows.at(-1) : undefined;
	const own = nearest?.from === null ? idOf(AgentKind, nearest) : undefined;
	const agent = useThing(AgentKind, session, own, LOCATION);
	// No agent thing of its own the reader sees (the list answered without one), or one they can't read: nowhere to
	// open.
	if (own === undefined) return agents.kind === "loading" ? LOADING : NOWHERE;
	if (agent.kind === "loading") return LOADING;
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	return location === null ? NOWHERE : { kind: "somewhere", location };
}

/** What the pane reads of the session's agent thing. */
const LOCATION = ["location"] as const;
