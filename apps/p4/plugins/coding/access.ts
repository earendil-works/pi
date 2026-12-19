// A session's own access for its chip (`session-here.tsx`): whether it is Private, how many people and groups have
// a role set right there, and whether the reader may share it (its Share tick), read from what its Share reads
// (`ShareList`, whole and live, and its `info`): one place, one list held, never one per row. The rule is the children list's (`RowAccess`, the World's
// `ownAccess`), which the rail's mark reads: rows set at the place itself (Share's `from` null; access from above shows
// on the place that gives it), owners, agents and the reader left out.

import type { PersonId, ShareRow, WorkspaceId } from "@earendil-works/p4/v1";
import { usePeople, useWorkspace } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";

/** What the hook reads of the place's workspace. */
const INFO = ["info"] as const;

/** The workspace grants Share independently of the count, which waits for the people list. */
export type PlaceAccess = {
	readonly private: boolean;
	readonly count: number | undefined;
	readonly shares: boolean;
};

/** Workspace `workspace`'s own access; none without its info or if the people list fails or is refused. */
export function usePlaceAccess(workspace: WorkspaceId, reader: PersonId | undefined): PlaceAccess | undefined {
	const held = useWorkspace(workspace, INFO);
	const people = usePeople(workspace);
	const info = held.kind === "ready" ? held.held.data.info : undefined;
	const shares = held.kind === "ready" && held.held.can.share !== undefined;
	return useMemo(() => {
		if (info === undefined || people.kind === "failed" || people.kind === "unavailable") return undefined;
		return {
			private: info.present && info.private,
			count: people.kind === "ready" ? people.rows.filter((row) => grantedHere(row, reader)).length : undefined,
			shares,
		};
	}, [info, people, reader, shares]);
}

/**
 * Whether Share's `row` of a place is a person or group given a role at the place itself, other than `reader` or an
 * owner (a None row's party isn't listed: it isn't present there).
 */
function grantedHere(row: ShareRow, reader: PersonId | undefined): boolean {
	if (row.from !== null || row.owner) return false;
	return row.party.kind === "group" || (row.party.kind === "person" && row.party.person !== reader);
}
