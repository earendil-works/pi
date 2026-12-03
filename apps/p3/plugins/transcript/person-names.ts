// The names of a session's people by person id, for the sender lines of every transcript (the pane's and max-roam's),
// offered through `contract.web.tsx`. Imports only the API: other plugins' bundles copy this file.

import { WorkspacePeople } from "@earendil-works/p3/v1";
import { useHold, useLive, useScreenId, useWatch } from "@earendil-works/p3/v1/web";
import { useMemo } from "react";

/** A person's name by their id, as the page knows it now; `undefined` while it is not known. */
export type PersonNameOf = (person: string) => string | undefined;

/**
 * The names of the people of `session`; a new function only when the list changes. `WorkspacePeople` is read whole
 * (it has no further pages), with the same params as the composer's suggestions, so both share one hold on the wire.
 */
export function usePersonNames(session: string): PersonNameOf {
	const list = useWatch(useLive(useHold(WorkspacePeople, { workspace: session, view: useScreenId() }))?.list);
	return useMemo(() => {
		const names = new Map(
			(list?.rows ?? []).flatMap(({ party, name }) =>
				party.kind === "person" && name !== "" ? [[party.person, name] as const] : [],
			),
		);
		return (person) => names.get(person);
	}, [list]);
}
