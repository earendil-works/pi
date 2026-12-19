// Files' contract for server code (`@earendil-works/p4/v1/server/files`): what a person reaches on a machine at a place.
// A person with Use on the machine there reaches all of it; one with Read only the place's folders and the place's
// uploads folder (`<machine uploads>/<workspace>`), every path checked after following its links. Which folders a
// place has is its kind's plugin's to say: each contributes a source to `PlaceFolders` (sessions: where the main
// conversation and each subagent not archived work), and `PlaceFoldersOf` follows them all for a place, live. Files,
// Vcs and the prompt lists check here; a plugin of its own that reads a machine for a person does the same
// (`placeReach` in an admission, `placeReachNow` in a call, then `reachablePath` on each path before it reads).

import {
	type AdmitSelf,
	arr,
	type Caller,
	type Context,
	type Contract,
	type Ctx,
	FolderPath,
	forbidden,
	type KindName,
	pathBelow,
	type Reference,
	resolvedPath,
	type TableItem,
	until,
	type Watchable,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/p4/v1";
import { MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { givesTo, type Things } from "@earendil-works/p4/v1/server";
import {
	type MachineDenial,
	type MachineHost,
	machineAccess,
	machineAnswer,
	machineDenial,
} from "@earendil-works/p4/v1/server/environments";
import { uploadsFolderOn } from "./attachments.ts";
import { messages } from "./messages.ts";
import { must } from "./places.ts";
import { filesPlugin } from "./plugin.ts";

/**
 * What a place kind's folders source declares (its plugin's `<plugin>Plugin.local("place-folders",
 * PLACE_FOLDERS_SOURCE)`): params `{ workspace, machine }`, and `folders`, followed, the place's folders on that
 * machine, placed (`FolderPath`: as the machine spells them, links resolved), none for a workspace not of its kind.
 */
export const PLACE_FOLDERS_SOURCE = {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { folders: whileFollowed(arr(FolderPath)) },
} as const;

/** A source's contract as its plugin declared it, its name any (see `PLACE_FOLDERS_SOURCE`). */
type SourceDeclared = ReturnType<
	typeof filesPlugin.local<
		"place-folders",
		typeof PLACE_FOLDERS_SOURCE.params,
		typeof PLACE_FOLDERS_SOURCE.version,
		typeof PLACE_FOLDERS_SOURCE.members
	>
>;

/** A place kind's folders source: a local contract of `PLACE_FOLDERS_SOURCE`'s shape, whichever plugin declared it. */
export type PlaceFoldersSource = SourceDeclared extends Contract<infer S>
	? Contract<Omit<S, "name"> & { readonly name: string }>
	: never;

/** One place kind's entry: its workspace kind, and the source its plugin serves. */
export type PlaceFoldersEntry = { readonly kind: KindName; readonly source: PlaceFoldersSource };

/**
 * The place kinds' folders sources, by workspace kind (the first by plugin name keeps a kind, a second is reported).
 * Every source is asked for every place and answers none for a workspace not of its kind, so a reader needs no kind.
 */
export const PlaceFolders = filesPlugin.registry<PlaceFoldersEntry, ReadonlyMap<string, TableItem<PlaceFoldersEntry>>>(
	"place-folders",
	{ version: 1 },
);

/**
 * Every source's folders for a place on a machine, followed live (`place-folders.ts`): each once, sorted, the same
 * array while the set is the same. A source added, removed or reloaded is followed from its registration on, so an
 * admission reading this never needs to be declared again for it. Server only.
 */
export const PlaceFoldersOf = filesPlugin.local("place-folders-of", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { folders: whileFollowed(arr(FolderPath)) },
});

/**
 * What a person reaches on a machine at a place: all of it (`use`); only `folders` (`read`: the place's folders, full
 * paths; its uploads folder is reached as well, read from the machine at each check: `reachablePath`); or nothing, why
 * in `denial`.
 */
export type PlaceReach =
	| { readonly kind: "use" }
	// Not a readonly array: a reach is an admission's JSON (immutable by convention).
	| { readonly kind: "read"; readonly folders: string[] }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/** Where a reach is read: a workspace and a machine. */
export type ReachAt = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/**
 * `caller`'s reach on `machine` at `workspace`, live, for an admission: its access from the machine's ticks there
 * (`machineAccess`), and for Read the place's folders (`PlaceFoldersOf`). Nothing here reaches the machine. One value
 * while it says the same: an unchanged reach re-admits nobody.
 */
export function placeReach(
	{ workspace, machine }: ReachAt,
	caller: Caller,
	self: Pick<AdmitSelf, "get" | "derive">,
): Watchable<PlaceReach> {
	const answers = givesTo(self, workspace, caller);
	const folders = self.get(PlaceFoldersOf, { workspace, machine }).folders;
	let last: PlaceReach | undefined;
	return self.derive([answers, folders], ([given, place]) => {
		const answer = Object.hasOwn(given, machine) ? given[machine] : undefined;
		const next = reachOf(caller, machine, answer?.implements === MachineV1.name ? answer : undefined, place);
		if (last === undefined || !sameReach(last, next)) last = next;
		return last;
	});
}

/** `caller`'s reach on `machine` at `workspace` now, for a call naming a machine (`Vcs`): as `placeReach`'s. */
export async function placeReachNow(
	things: Reference<typeof Things>,
	{ workspace, machine }: ReachAt,
	caller: Caller,
	ctx: Ctx,
): Promise<PlaceReach> {
	const answer = await machineAnswer(things, workspace, machine, caller, ctx);
	if (machineAccess(caller, answer) !== "read") return reachOf(caller, machine, answer, []);
	const place = await ctx.get(PlaceFoldersOf, { workspace, machine });
	try {
		return reachOf(caller, machine, answer, await until(place.folders, () => true, ctx));
	} finally {
		place.release();
	}
}

/**
 * Full path `path` on `at` as `reach` at `workspace` lets its caller name it, links resolved (`canonicalPath`):
 * anywhere for Use; for Read only in one of its folders or the place's uploads folder, else refused with Files'
 * `outsideFolders`. A path that names nothing is the machine's not-found only where it would be inside, so a refusal
 * never tells what exists outside.
 */
export async function reachablePath(
	at: MachineHost,
	reach: Exclude<PlaceReach, { readonly kind: "none" }>,
	workspace: WorkspaceId,
	path: string,
	context: Context,
): Promise<string> {
	const real = await at.env.canonicalPath(path, context);
	if (reach.kind === "use") return must(real);
	const folders = [...reach.folders, await uploadsFolderOn(at, workspace, context)];
	if (!real.ok) {
		if (inFolders(folders, resolvedPath(path, "") ?? path)) must(real);
		throw outsideFolders(path);
	}
	if (!inFolders(folders, real.value)) throw outsideFolders(path);
	return real.value;
}

/** Whether full path `path` is one of `folders` or below one. */
export function inFolders(folders: readonly string[], path: string): boolean {
	return folders.some((folder) => pathBelow(folder, path) !== undefined);
}

/** Whether `a` and `b` hold the same folders, each sorted once (`PlaceFoldersOf`'s). */
export function sameFolders(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((folder, at) => folder === b[at]);
}

/** The refusal of a path outside the place's folders, for a caller with Read alone. */
export function outsideFolders(path: string) {
	return forbidden(`files: ${path} is outside this place's folders`, { message: messages.message("outsideFolders") });
}

/** The reach `answer` gives `caller` on `machine`, the place's folders `folders`. */
function reachOf(
	caller: Caller,
	machine: MachineId,
	answer: { readonly ticks: readonly string[] } | undefined,
	folders: string[],
): PlaceReach {
	switch (machineAccess(caller, answer)) {
		case "use":
			return USE;
		case "read":
			return { kind: "read", folders };
		case "none":
			// No access is no Use (no Work for an agent): the machine rule refuses it, so it has its words.
			return { kind: "none", denial: machineDenial(machine, caller, answer)! };
	}
}

/** Use: one value. */
const USE: PlaceReach = { kind: "use" };

/** Whether two reaches say the same, field by field. */
function sameReach(a: PlaceReach, b: PlaceReach): boolean {
	switch (a.kind) {
		case "use":
			return b.kind === "use";
		case "read":
			return b.kind === "read" && sameFolders(a.folders, b.folders);
		case "none":
			return b.kind === "none" && a.denial.text === b.denial.text;
	}
}
