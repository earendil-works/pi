// The sessions right below a place as the command menu's Switch session… shows them: the place's `Workspace` children,
// whole and live, one level (the list the coding rail holds for that level, the same reference), the sessions the
// person is present in and that have a name, with when each was last touched. A place that is a session itself looks at
// its parent, so inside a session its siblings are found. Every session of the Pi needs a server search (ERNDL-1634
// Session search, planned).

import type { EpochMs, SessionId, WorkspaceId } from "@earendil-works/p4/v1";
import { useErrorText, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { SessionWorkspace } from "./contract.ts";

/** One session found: its id, name and last touch. */
export type SessionHere = { readonly session: SessionId; readonly name: string; readonly touchedAt: EpochMs };

/** The sessions below a place: loading, none to read (the place or its list refused), failed with why, or found. */
export type SessionsHere =
	| { readonly kind: "loading" }
	| { readonly kind: "none" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly rows: readonly SessionHere[] };

/** The sessions right below `workspace`, its parent's for a session (see the file's head); none asked: loading. */
export function useSessionsHere(workspace: WorkspaceId | undefined): SessionsHere {
	const own = useWorkspace(workspace, INFO);
	const info = own.kind === "ready" ? own.held.data.info : undefined;
	const place = info === undefined ? undefined : info.kind === SessionWorkspace.name ? info.parent : info.workspace;
	const hold = useWorkspace(place ?? undefined, CHILDREN);
	const children = hold.kind === "ready" ? hold.held.data.children.rows : undefined;
	const errorText = useErrorText();
	const error = hold.kind === "failed" ? errorText(hold.error) : undefined;
	const settled = own.kind !== "loading" && (info === undefined || place === null || hold.kind !== "loading");
	return useMemo((): SessionsHere => {
		if (!settled) return LOADING;
		if (error !== undefined) return { kind: "failed", error };
		if (children === undefined) return NONE;
		const rows: SessionHere[] = [];
		for (const row of children) {
			if (row.kind !== SessionWorkspace.name || row.presence.kind !== "present" || row.name === "") continue;
			// The only place a session's id is had here: a child of the session kind is a session.
			rows.push({ session: row.workspace as SessionId, name: row.name, touchedAt: row.presence.touchedAt });
		}
		return { kind: "ready", rows };
	}, [settled, error, children]);
}

const INFO = ["info"] as const;

const CHILDREN = ["children"] as const;

const LOADING = { kind: "loading" } as const;

const NONE = { kind: "none" } as const;
