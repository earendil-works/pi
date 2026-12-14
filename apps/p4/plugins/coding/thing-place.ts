// Where a thing opened in a session's area is seen from (target §14, `Locate`, `ThingPlace`): the area names a thing by
// its id alone (`useSessionSide().open(thing)`, `~thing/<thing>`), and shows it seen from the session where the reader
// is let in on it there (living in it or coming down to it: a guest of the session has no role where a thing from above
// lives), else from its own place where they are let in on it there; followed live (a move takes the view along; a move
// where the reader isn't let in denies it).

import type { SessionId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import { locatedThing, useHeld, useLocate } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/** Where `thing` is seen from for the reader: loading, denied (gone, archived, not let in: one answer), or a workspace. */
export type Placed =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly workspace: WorkspaceId };

const LOADING: Placed = { kind: "loading" };

const DENIED: Placed = { kind: "denied" };

/** What the place's hold reads. */
const WORKSPACE = ["workspace"] as const;

/**
 * Where `thing` is seen from for the reader in session `session` (see `Placed`): the session where its `Locate` lets
 * them in, else the thing's place (`ThingPlace`, asked only then). One answer per place, so a memo keyed on it runs
 * again only when that changed.
 */
export function useThingPlace(session: SessionId, thing: ThingId): Placed {
	const located = useLocate({ workspace: session, thing });
	const here = located.kind === "loading" ? undefined : locatedThing(located)?.letIn === true;
	const hold = useHeld(ThingPlace, here === false ? { thing } : undefined, WORKSPACE);
	const workspace = hold.kind === "ready" ? hold.held.data.workspace : undefined;
	return useMemo((): Placed => {
		if (here === undefined) return LOADING;
		if (here) return { kind: "ready", workspace: session };
		switch (hold.kind) {
			case "loading":
				return LOADING;
			// A hold the host refused or a broken object places nothing: as denied.
			case "unavailable":
			case "failed":
				return DENIED;
			case "ready":
				// The frame that denies carries no place (`""`): never shown as one.
				return workspace === undefined || workspace === "" ? DENIED : { kind: "ready", workspace };
		}
	}, [here, session, hold.kind, workspace]);
}
