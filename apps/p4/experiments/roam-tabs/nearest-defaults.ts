// The session defaults nearest a workspace, on the page: what a session made there starts with (its model, where it
// starts). `useThings`' rows come nearest last; the nearest is the last not hidden there, as the server reads it.

import { SessionDefaultsKind, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive, useThings, useWatch } from "@earendil-works/p4/v1/web";

/** The nearest session defaults at or above `workspace`, while the reader may read them; `undefined` while unknown. */
export function useNearestDefaults(workspace: string) {
	const listed = useThings(workspace, { of: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const ref = useLive(
		useHeld(SessionDefaultsKind.contract, row === undefined ? undefined : { workspace, thing: row.id }),
	);
	return useWatch(withTicks(ref, "read")?.defaults);
}
