// Who `Files`, `FolderListing` and `FileShown` let in, and with what reach: a person the machine's ticks at the place
// let in (`placeReach`: Use, or Read with the place's folders), live, the reach as the admitted value. A change of the
// reach (a role, the place's folders: the agent moving, a subagent archived, a place kind's source installed) admits
// them afresh, so each object checks its paths against the folders as they are now; where a path is, is each read's
// to check (`reachablePath`, a listing's `FolderRows`), since only the machine can follow its links.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal } from "@earendil-works/p4/v1/server";
import { type PlaceReach, placeReach } from "./contract.server.ts";
import type { FilesAdmitted } from "./contract.ts";

/** The admission of `Files`, `FolderListing` and `FileShown`: a person, with their reach (see the file's head). */
export function admitFiles(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<FilesAdmitted>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	// One admission per reach (`placeReach` keeps its value while it says the same): an unchanged one re-admits nobody.
	let from: PlaceReach | undefined;
	let last: Admission<FilesAdmitted> = NOT_A_PERSON;
	return self.derive([placeReach(params, caller, self)], ([reach]) => {
		if (reach === from) return last;
		from = reach;
		last = reach.kind === "none" ? deny(reach.denial.text, reach.denial.message) : allow({ reach });
		return last;
	});
}

/** The denial of anyone but a person: Files is for people (agents work with their tools). */
const NOT_A_PERSON: Admission<never> = deny("files: Files is for people");
