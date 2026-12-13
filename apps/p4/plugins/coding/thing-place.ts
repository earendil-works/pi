// Where a thing opened in a session's area lives (target §14, `ThingPlace`): the area names a thing by its id alone
// (`useSessionSide().open(thing)`, `~thing/<thing>`), and shows it seen from its place, followed live (a move takes
// the view along; a move where the reader isn't let in denies it).

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import { useHeld } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/** Where `thing` lives for the reader: loading, denied (gone, archived, not let in: one answer), or its workspace. */
export type Placed =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly workspace: WorkspaceId };

const LOADING: Placed = { kind: "loading" };

const DENIED: Placed = { kind: "denied" };

/** What the place's hold reads. */
const WORKSPACE = ["workspace"] as const;

/**
 * Where `thing` lives for the reader (see `Placed`), through the page's one reference to its `ThingPlace`: one answer
 * per place, so a memo keyed on it runs again only when the thing moved.
 */
export function useThingPlace(thing: ThingId): Placed {
	const hold = useHeld(ThingPlace, { thing }, WORKSPACE);
	const workspace = hold.kind === "ready" ? hold.held.data.workspace : undefined;
	return useMemo((): Placed => {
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
	}, [hold.kind, workspace]);
}
