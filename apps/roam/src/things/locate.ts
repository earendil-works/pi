// Where one target sits, by id (target §14, "Locating a target by id"), shared through `/v1`: `Locate`, a keyed live
// read as the caller, for an address or a tab that knows only ids. It answers the path rows of every workspace from Pi
// down to `workspace` (named, each saying whether the caller is present there: an address names this whole path) and
// the target's row, tagged by where a list would show it (a group with no people row there at its home: the group
// itself); or one identical `denied` for every case no list would show (not present, not let in, hidden from a
// non-holder, gone, not under `under`), so it is no existence oracle. Served by the things layer's World; the page's
// hook is `useLocate` (`lists-page.ts`).
//
// Import order: `/v1` is the entry (see `contract.ts`).

import {
	arr,
	bool,
	GroupId,
	KindName,
	lit,
	nul,
	obj,
	oneOf,
	PersonId,
	Server,
	type Static,
	str,
	ThingId,
	union,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { OpensWith } from "./contract.ts";
import { GroupInfo } from "./group.ts";
import { ManagedRow, ShareRow } from "./lists.ts";
import { thingsPlugin } from "./plugin.ts";

/**
 * A workspace on the path from Pi down to a target's workspace, as the reader sees it: its id, workspace kind and name
 * (shown also where the reader isn't present: workspace names on a reader's own path, target §8), whether the reader
 * is present there (`false`: an inert ancestor, which the page names but never opens), and what it opens with (an app
 * named on an inert ancestor still draws the page below it).
 */
export const PathRow = obj({
	workspace: WorkspaceId,
	kind: KindName,
	name: str(),
	present: bool(),
	opensWith: OpensWith,
});

/** A workspace on a target's path (see `PathRow`). */
export type PathRow = Static<typeof PathRow>;

/**
 * Where a target sits: `path`, the path rows from Pi down to `workspace` (the caller present at least there, but for a
 * thing they are let in on by a row on it alone or a group at its home: each row inert where they aren't; and present
 * at `under` when it is given); then, tagged by `placement`, a thing's row as the management listing has it (`here`,
 * `above`, `hidden`; a bare row, `letIn: false`, for a manager not let in), a person's or group's row as Share's list
 * has it (`people`; `through`: `null` for a party present by its own row, else the group a person is present through,
 * for a reader who may see that group's members, the row's `from` where that group's row sits), the group itself at its
 * home when no people row places it there (`group`: its info, as `Group` has it; no role there), or the workspace's own
 * path row, the path's last (`workspace`: no thing, person or group asked).
 */
export const LocateAnswer = union([
	obj({ kind: lit("denied") }),
	obj({ kind: lit("ready"), placement: oneOf("here", "above", "hidden"), path: arr(PathRow), row: ManagedRow }),
	obj({
		kind: lit("ready"),
		placement: lit("people"),
		path: arr(PathRow),
		row: ShareRow,
		through: union([GroupId, nul()]),
	}),
	obj({ kind: lit("ready"), placement: lit("group"), path: arr(PathRow), row: GroupInfo }),
	obj({ kind: lit("ready"), placement: lit("workspace"), path: arr(PathRow), row: PathRow }),
]);

/** Where a target sits (see `LocateAnswer`). */
export type LocateAnswer = Static<typeof LocateAnswer>;

/**
 * Where `thing`, `person` or `group` (at most one; `""` for the others, all three for the workspace itself) sits as
 * seen from `workspace`, under `under` when it is set: live, so a revoke turns it `denied`.
 */
export const Locate = thingsPlugin.remote("locate", {
	// 3: a group at its home with no people row there answers `group`. 4: a people row without `inherited` and
	// `whenPrivate`, with `extrasHere` (`ShareList` 2). 5: a thing row's `kept` (`ThingsList` 3). 6: a thing row's
	// `blocked` (`ThingsList` 4). 7: a thing row's `places` (`ThingsList` 5). 8: a people row's `elevation` (`ShareList`
	// 3).
	version: 8,
	params: { workspace: WorkspaceId, thing: ThingId, person: PersonId, group: GroupId, under: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { located: LocateAnswer },
});

/** What a `Locate` names none of: no thing, person or group (then it locates the workspace itself), under no workspace. */
export const NOT_ASKED = {
	thing: "" as ThingId,
	person: "" as PersonId,
	group: "" as GroupId,
	under: "" as WorkspaceId,
} as const;

/** The thing row `answer` locates (`undefined`: not located, or a person, a group or the workspace itself). */
export function locatedThing(
	answer: LocateAnswer | { readonly kind: "loading" | "unavailable" | "failed" },
): ManagedRow | undefined {
	if (answer.kind !== "ready") return undefined;
	return answer.placement === "here" || answer.placement === "above" || answer.placement === "hidden"
		? answer.row
		: undefined;
}
