// The nearest session defaults at or above a workspace, on the page (target §14: `useThings`' rows come nearest last;
// the nearest is the last row not hidden there, as the server's `nearestDefaults` reads it): its row and its values
// while the reader may read them. What a make form prefills from (the defaults' own make step, the coding app's start
// screen and `ProjectMake`), and where the coding app's project screen finds its folder.

import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { useThing, useThings } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { SessionDefaultsKind } from "./contract.ts";

/** What the nearest defaults are read for: their values (Read's). */
const DEFAULTS = ["defaults"] as const;

/**
 * The nearest defaults' row (`from` null: living right here) and values, each `undefined` until known; `known` once
 * both are in, or the list says there are none, or the reader can't read them (a person let in on a defaults thing
 * reads it: Read, or Edit with it; one not let in gets no values).
 */
export function useNearestDefaults(workspace: WorkspaceId) {
	const listed = useThings(workspace, { kind: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const hold = useThing(
		SessionDefaultsKind,
		workspace,
		row === undefined ? undefined : idOf(SessionDefaultsKind, row),
		DEFAULTS,
	);
	const defaults = hold.kind === "ready" ? hold.held.data.defaults : undefined;
	const known = listed.kind !== "loading" && (row === undefined || hold.kind !== "loading");
	return useMemo(() => ({ row, defaults, known }), [row, defaults, known]);
}
