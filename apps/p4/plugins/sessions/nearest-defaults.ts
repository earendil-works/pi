// The nearest session defaults at or above a workspace, on the page (target §14: `useThings`' rows come nearest last;
// the nearest is the last row not hidden there, as the server's `nearestDefaults` reads it): its row and its values
// while the reader may read them. What a make form prefills from (the defaults' own make step, the coding app's start
// screen and `ProjectMake`), and where the coding app's project screen finds its folder.

import { type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { useHeld, useLive, useThings, useWatch } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { SessionDefaultsKind } from "./contract.ts";

/**
 * The nearest defaults' row (`from` null: living right here) and values, each `undefined` until known; `known` once
 * both are in, or the list says there are none (a person let in on a defaults thing reads it: Read, or Edit with it).
 */
export function useNearestDefaults(workspace: WorkspaceId) {
	const listed = useThings(workspace, { kind: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const ref = useLive(
		useHeld(SessionDefaultsKind.contract, row === undefined ? undefined : { workspace, thing: row.thing }),
	);
	const defaults = useWatch(ref === undefined ? undefined : withTicks(ref, "read")?.defaults);
	const known = listed.kind !== "loading" && (row === undefined || defaults !== undefined);
	// One answer while its parts stay (each one object per change).
	return useMemo(() => ({ row, defaults, known }), [row, defaults, known]);
}
