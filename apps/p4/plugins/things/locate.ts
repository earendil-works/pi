// Where one target sits, by id (target §14, "Locating a target by id"), shared through `/v1`: `Locate`, a keyed live
// read as the caller, for a deep-linked or restored tab that knows only ids. It answers the unbroken chain of
// workspaces the caller is present in ending at `workspace` and the target's row, tagged by where a list would show
// it; or one identical `denied` for every case no list would show (not present, not let in without a management tick,
// hidden from a non-holder, gone, not under `under`), so it is no existence oracle. Served by the things layer's World
// (ERNDL-1379); the page's hook is `useLocate` (`lists-page.ts`).
//
// Import order: `/v1` is the entry (see `contract.ts`).

import { arr, lit, obj, oneOf, remote, Server, type Static, str, union } from "@earendil-works/p4/v1";
import { ManagedRow, PartyRow } from "./lists.ts";

/** A workspace of a located target's path: its id, workspace kind and name. */
export const PathRow = obj({ id: str(), kind: str(), name: str() });

/** A workspace of a located target's path (see `PathRow`). */
export type PathRow = Static<typeof PathRow>;

/**
 * Where a target sits: `path`, the rows of the chain of workspaces the caller is present in ending at
 * `workspace` (from the highest such, or from `under`); then, tagged by `placement`, a thing's row as the management
 * listing has it (`here`, `above`, `hidden`), a person's or group's row as Who is here has it (`people`), or the
 * workspace's own path row (`workspace`: no thing, person or group asked).
 */
export const LocateAnswer = union([
	obj({ kind: lit("denied") }),
	obj({ kind: lit("ready"), placement: oneOf("here", "above", "hidden"), path: arr(PathRow), row: ManagedRow }),
	obj({ kind: lit("ready"), placement: lit("people"), path: arr(PathRow), row: PartyRow }),
	obj({ kind: lit("ready"), placement: lit("workspace"), path: arr(PathRow), row: PathRow }),
]);

/** Where a target sits (see `LocateAnswer`). */
export type LocateAnswer = Static<typeof LocateAnswer>;

/**
 * Where `thing`, `person` or `group` (at most one; `""` for the others, all three for the workspace itself) sits as
 * seen from `workspace`, under `under` when it is set: live, so a revoke turns it `denied`.
 */
export const Locate = remote("things.locate", {
	version: 1,
	params: { workspace: str(), thing: str(), person: str(), group: str(), under: str() },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { located: LocateAnswer },
});

/** The thing row `answer` locates (`undefined`: denied, or a person, a group or the workspace itself). */
export function locatedThing(answer: LocateAnswer | { readonly kind: "loading" }): ManagedRow | undefined {
	if (answer.kind !== "ready") return undefined;
	return answer.placement === "here" || answer.placement === "above" || answer.placement === "hidden"
		? answer.row
		: undefined;
}
