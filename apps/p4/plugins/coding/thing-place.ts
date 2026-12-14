// Where a thing opened in a session's area is seen from (target §14, `Locate`, `ThingPlace`): the area names a thing by
// its id alone (`useSessionSide().open(thing)`, `~thing/<thing>`), and shows it where it lives when the reader's
// `Locate` there gives a usable row (let in, not hidden); only where that refuses, from the session where a usable row
// lets them in (a guest of the session has no role where a thing from above lives); followed live (a move takes the
// view along; a move where the reader isn't let in makes it unavailable); answered in a hold's words, a failed lookup
// in its own (never the session's in its place). The `open` card places its Open by the same rule
// (`plugins/harness/open-card.tsx`).

import type { ManagedRow, SessionId, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThingPlace } from "@earendil-works/p4/v1";
import { type Hold, locatedThing, useHeld, useLocate } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/**
 * Where `thing` is seen from for the reader: loading, unavailable (gone, archived, not let in: one answer), failed (its
 * `ThingPlace`, the home's `Locate` or the session's failed: its words; a failure is never the session's fallback), or a
 * workspace.
 */
export type Placed =
	| { readonly kind: "loading" }
	| { readonly kind: "unavailable" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly workspace: WorkspaceId };

const LOADING: Placed = { kind: "loading" };

const UNAVAILABLE: Placed = { kind: "unavailable" };

/** What the place's hold reads. */
const WORKSPACE = ["workspace"] as const;

/**
 * Where `thing` is seen from for the reader in session `session` (see `Placed`): its place (`ThingPlace`) where the
 * reader's `Locate` there gives a usable row, else the session where its `Locate` gives one (asked only then). One
 * answer per place, so a memo keyed on it runs again only when that changed.
 */
export function useThingPlace(session: SessionId, thing: ThingId): Placed {
	const place = useHeld(ThingPlace, { thing }, WORKSPACE);
	// The frame that denies carries no place (`""`): never asked as one.
	const home = place.kind === "ready" && place.held.data.workspace !== "" ? place.held.data.workspace : undefined;
	const fromHome = useLocate(home === undefined ? undefined : { kind: "thing", workspace: home, thing });
	// The session is asked only once the thing's home refused or gave no usable row; a failure there is its answer.
	const refused =
		place.kind === "unavailable" ||
		(place.kind === "ready" &&
			(home === undefined ||
				(fromHome.kind !== "loading" && fromHome.kind !== "failed" && !usable(locatedThing(fromHome)))));
	const fromSession = useLocate(refused ? { kind: "thing", workspace: session, thing } : undefined);
	const seen = seenFrom(place, home, fromHome, session, fromSession);
	const workspace = seen.kind === "ready" ? seen.workspace : undefined;
	const ready = useMemo(
		(): Placed | undefined => (workspace === undefined ? undefined : { kind: "ready", workspace }),
		[workspace],
	);
	return ready ?? seen;
}

/** The answer of a `Locate` (`useLocate`'s). */
type Located = ReturnType<typeof useLocate>;

/**
 * Where the reader sees the thing from, in order: its home's usable row (`place`'s hold; `home`, none for a denial;
 * `fromHome`), else the session's (`fromSession`), asked only for a refusal or an unusable row; a failure at home is
 * the answer, with its words; loading while a step it needs is.
 */
function seenFrom(
	place: Hold<typeof ThingPlace, typeof WORKSPACE>,
	home: WorkspaceId | undefined,
	fromHome: Located,
	session: SessionId,
	fromSession: Located,
): Placed {
	if (place.kind === "loading") return LOADING;
	if (place.kind === "failed") return place;
	if (home !== undefined) {
		if (fromHome.kind === "loading") return LOADING;
		if (fromHome.kind === "failed") return fromHome;
		if (usable(locatedThing(fromHome))) return { kind: "ready", workspace: home };
	}
	if (fromSession.kind === "loading") return LOADING;
	if (fromSession.kind === "failed") return fromSession;
	return usable(locatedThing(fromSession)) ? { kind: "ready", workspace: session } : UNAVAILABLE;
}

/**
 * Whether `row` lets the reader open the thing where it was located: they are let in on it there and it isn't hidden
 * there (a hidden row says what a Hide holder would get were it shown, not what is there: `override-state.ts`'s rule).
 */
function usable(row: ManagedRow | undefined): row is ManagedRow {
	return row?.letIn === true && !row.hidden;
}
