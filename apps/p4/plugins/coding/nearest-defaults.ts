// The nearest session defaults at or above a workspace, on the page (D761: `useThings`' rows come nearest last): the
// last row of the list of `sessions.defaults`, and its values while the reader may read them. What a make form
// prefills from (the new-session sheet, `ProjectMake`), and where the project screen finds its folder.

import { SessionDefaultsKind, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive, useThings, useWatch } from "@earendil-works/p4/v1/web";

/** The nearest defaults' row (`from` null: linked right here) and values; each `undefined` until known. */
export function useNearestDefaults(workspace: string) {
	const listed = useThings(workspace, { of: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.at(-1) : undefined;
	const ref = useLive(
		useHeld(SessionDefaultsKind.contract, row === undefined ? undefined : { workspace, thing: row.id }),
	);
	const defaults = useWatch(ref === undefined ? undefined : withTicks(ref, "read")?.defaults);
	return { row, defaults };
}
