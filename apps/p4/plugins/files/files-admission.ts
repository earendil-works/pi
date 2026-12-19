// Who `Files`, `FolderListing` and `FileShown` let in, and with what reach: a person the machine's ticks at the place
// let in (`placeReach`: Use, or Read with the place's folders), live, the reach as the admitted value. A listing or a
// shown path of a person with Read is denied while its path (as given, `.` and `..` resolved) is in none of the
// folders, so the agent moving the place's folder elsewhere ends it at once; a path inside by its spelling that leads
// out through a link is the object's read to refuse (`reachablePath`, a listing's placed folder).

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type P4Principal,
	resolvedPath,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal } from "@earendil-works/p4/v1/server";
import { inFolders, type PlaceReach, placeReach } from "./contract.server.ts";
import type { FilesAdmitted } from "./contract.ts";
import { messages } from "./messages.ts";

/** `Files`' admission: a person the machine's ticks at the place let in, with their reach (see the file's head). */
export function admitFiles(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<FilesAdmitted>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	return admitted(placeReach(params, caller, self), () => true, self);
}

/**
 * A listing's or a shown path's admission: as `Files`', and for Read only while `path` is in one of the reach's
 * folders (see the file's head).
 */
export function admitPath(
	params: { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly path: string },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<FilesAdmitted>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_A_PERSON);
	// The params' path is the caller's text: taken as it resolves, never through the machine (an admission is sync).
	const path = resolvedPath(params.path, "") ?? params.path;
	return admitted(
		placeReach(params, caller, self),
		(reach) => reach.kind !== "read" || inFolders(reach.folders, path),
		self,
	);
}

/**
 * The admission `reach` gives while `inside` holds for it: one value per reach (`placeReach` keeps its value while it
 * says the same), so an unchanged reach re-admits nobody.
 */
function admitted(
	reach: Watchable<PlaceReach>,
	inside: (reach: Exclude<PlaceReach, { readonly kind: "none" }>) => boolean,
	self: Pick<AdmitSelf, "derive">,
): Watchable<Admission<FilesAdmitted>> {
	let from: PlaceReach | undefined;
	let last: Admission<FilesAdmitted> = NOT_A_PERSON;
	return self.derive([reach], ([now]) => {
		if (now === from) return last;
		from = now;
		last = admissionOf(now, inside);
		return last;
	});
}

/** The admission of `reach`. */
function admissionOf(
	reach: PlaceReach,
	inside: (reach: Exclude<PlaceReach, { readonly kind: "none" }>) => boolean,
): Admission<FilesAdmitted> {
	switch (reach.kind) {
		case "none":
			return deny(reach.denial.text, reach.denial.message);
		case "use":
			return USE;
		case "read":
			if (!inside(reach)) return OUTSIDE;
			return allow({ reach: { kind: "read", folders: [...reach.folders], generation: reach.generation } });
	}
}

/** Use's admission: one value. */
const USE: Admission<FilesAdmitted> = allow({ reach: { kind: "use" } });

/** The denial of anyone but a person: Files is for people (agents work with their tools). */
const NOT_A_PERSON: Admission<never> = deny("files: Files is for people");

/** The denial of a path outside the reach's folders, for a person with Read. */
const OUTSIDE: Admission<never> = deny(
	"files: the path is outside this place's folders",
	messages.message("outsideFolders"),
);
