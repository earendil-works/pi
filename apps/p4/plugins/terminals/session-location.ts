// Where a session works: its own agent thing's location (the main conversation's machine and folder), where a new
// terminal of the pane opens. The pane says so up front when it works nowhere, instead of offering New, and says why
// when the lookup failed (a failure is not "nowhere"). One answer while it says the same.

import { idOf, type SessionId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { AgentKind } from "@earendil-works/p4/v1/sessions";
import { useThing, useThings } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/** Where a session works, as far as the pane needs it: not known yet, at a location, nowhere, or the lookup failed. */
export type SessionWhere =
	| { readonly kind: "loading" }
	| { readonly kind: "somewhere"; readonly location: Location }
	| { readonly kind: "nowhere" }
	/** `failure`: the list's or the hold's, said by `ErrorLine`'s `failure`. */
	| { readonly kind: "failed"; readonly failure: unknown };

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
	const location = agent.kind === "ready" ? agent.held.data.location : null;
	const machine: MachineId | undefined = location?.machine;
	const folder = location?.folder;
	// The answer, by what it says (a new location object at each of the agent's changes says the same place).
	const failed: unknown = agents.kind === "failed" ? agents.error : agent.kind === "failed" ? agent.error : undefined;
	const kind: SessionWhere["kind"] =
		failed !== undefined
			? "failed"
			: own === undefined
				? agents.kind === "loading"
					? "loading"
					: "nowhere"
				: agent.kind === "loading"
					? "loading"
					: location === null
						? "nowhere"
						: "somewhere";
	return useMemo((): SessionWhere => {
		switch (kind) {
			case "loading":
				return LOADING;
			case "nowhere":
				return NOWHERE;
			case "failed":
				return { kind, failure: failed };
			case "somewhere":
				return { kind, location: { machine: machine!, folder: folder! } };
		}
	}, [kind, failed, machine, folder]);
}

/** What the pane reads of the session's agent thing. */
const LOCATION = ["location"] as const;
