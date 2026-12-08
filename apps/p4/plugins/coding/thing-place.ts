// Where a thing opened in a session's area lives (target §14, `ThingPlace`): the area names a thing by its id alone
// (`useSessionSide().open(thing)`, `~thing/<thing>`), and shows it seen from its place, followed live (a move takes
// the view along; a move where the reader isn't let in denies it).

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import { useHeldOutcome, useLive, useRefState, useWatch } from "@earendil-works/p4/v1/web";

/** Where `thing` lives for the reader: loading, denied (gone, archived, not let in: one answer), or its workspace. */
export type Placed =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly workspace: WorkspaceId };

const LOADING: Placed = { kind: "loading" };

const DENIED: Placed = { kind: "denied" };

/** Where `thing` lives for the reader (see `Placed`), through the page's one reference to its `ThingPlace`. */
export function useThingPlace(thing: ThingId): Placed {
	const outcome = useHeldOutcome(ThingPlace, { thing });
	const ref = outcome.kind === "held" ? outcome.ref : undefined;
	const state = useRefState(ref);
	const live = useLive(ref);
	const workspace = useWatch(live?.workspace);
	if (outcome.kind === "refused") return DENIED;
	// The frame that denies carries no place (`""`): never shown as one.
	if (live !== undefined && workspace !== undefined) return workspace === "" ? DENIED : { kind: "ready", workspace };
	// A transient failure retries and one waiting is woken: both still load; a denial or an end does not.
	if (state?.kind === "ended") return DENIED;
	if (state?.kind === "failed" && state.cause.kind !== "transient" && state.cause.kind !== "waiting") return DENIED;
	return LOADING;
}
