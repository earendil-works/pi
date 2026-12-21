// Who `Files`, `FolderListing` and `FileShown` let in, and with what access: a person the machine's ticks at the place
// let in (`placeAccess`: Use, or Read), live, the access as the admitted value. Nothing else is waited on: the place's
// folders, which Read reaches, each object reads at each use (`PlaceFoldersOf`), so a change of them takes effect at
// the next path checked, and a source failing or `pi.files`' sources being slow never hold up Use. Where a path is,
// is each read's to check (`reachablePath`, a listing's `FolderRows`), since only the machine can follow its links.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type PiRoamPrincipal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal } from "@earendil-works/pi-roam/v1/server";
import { placeAccess } from "./contract.server.ts";
import type { FilesAdmitted } from "./contract.ts";

/** The admission of `Files`, `FolderListing` and `FileShown`: a person, with their access (see the file's head). */
export function admitFiles(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<FilesAdmitted>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return self.derive([placeAccess(params, caller, self)], ([access]) => {
		switch (access.kind) {
			case "use":
				return USE;
			case "read":
				return READ;
			case "none":
				return deny(access.denial.text, access.denial.message);
		}
	});
}

/** Use's and Read's allows: one value each. */
const USE: Admission<FilesAdmitted> = allow({ access: "use" });
const READ: Admission<FilesAdmitted> = allow({ access: "read" });

/** The denial of anyone but a person: Files is for people (agents work with their tools). */
const NOT_A_PERSON: Admission<never> = deny("files: Files is for people");
