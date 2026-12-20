// Files' contract for server code (`@earendil-works/p4/v1/server/files`): what a person reaches on a machine at a place.
// A person with Use on the machine there reaches all of it; one with Read only the place's folders and the place's
// uploads folder (`<machine uploads>/<workspace>`), every path checked after following its links. Which folders a
// place has is its kind's plugin's to say: each contributes a source to `PlaceFolders` (sessions: where the main
// conversation and each subagent not archived work), and `PlaceFoldersOf` follows them all for a place, live. Files,
// Vcs and the prompt lists check here; a plugin of its own that reads a machine for a person does the same
// (`placeAccess` in an admission, then for Read the place's folders from `PlaceFoldersOf`, or `placeReachNow` in a
// call; `reachablePath` on each path before it reads).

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
	parentPath,
	pathBelow,
	type Reference,
	resolvedPath,
	type TableItem,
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
 * The place kinds' folders sources, by workspace kind (the first by plugin name keeps a kind, a second is reported; a
 * contribution of `null` withdraws its plugin's). Every source is asked for every place and answers none for a
 * workspace not of its kind, so a reader needs no kind.
 */
export const PlaceFolders = filesPlugin.registry<
	PlaceFoldersEntry | null,
	ReadonlyMap<string, TableItem<PlaceFoldersEntry>>
>("place-folders", { version: 1 });

/**
 * Every source's folders for a place on a machine, followed live (`place-folders.ts`): each once, sorted, the same
 * array while the set is the same. A source that failed or ended counts as none (Read reaches less, never more), and
 * never fails this member. A source added, removed or reloaded is followed from its registration on. Server only.
 */
export const PlaceFoldersOf = filesPlugin.local("place-folders-of", {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { folders: whileFollowed(arr(FolderPath)) },
});

/**
 * What a person reaches on a machine at a place, as an admission reads it: all of it (`use`), the place's folders
 * (`read`: which, the object reads from `PlaceFoldersOf` when it needs them), or nothing, why in `denial`.
 */
export type PlaceAccess =
	| { readonly kind: "use" }
	| { readonly kind: "read" }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/**
 * What a person reaches on a machine at a place, with the folders Read reaches: all of it (`use`), only `folders`
 * (`read`: the place's folders, full paths; its uploads folder is reached as well, read from the machine at each check:
 * `reachablePath`), or nothing, why in `denial`.
 */
export type PlaceReach =
	| { readonly kind: "use" }
	| { readonly kind: "read"; readonly folders: readonly string[] }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/** Where a reach is read: a workspace and a machine. */
export type ReachAt = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/**
 * `caller`'s access to `machine` at `workspace`, live, for an admission: the machine's ticks there alone
 * (`machineAccess`), so an admission waits on nothing else (the place's folders are Read's object's to read, and
 * `pi.files` being off or a source failing never holds up Use). One value for Use and one for Read.
 */
export function placeAccess(
	{ workspace, machine }: ReachAt,
	caller: Caller,
	self: Pick<AdmitSelf, "get" | "derive">,
): Watchable<PlaceAccess> {
	return self.derive([givesTo(self, workspace, caller)], ([given]) => {
		const answer = Object.hasOwn(given, machine) ? given[machine] : undefined;
		return accessOf(caller, machine, answer?.implements === MachineV1.name ? answer : undefined);
	});
}

/**
 * `caller`'s reach on `machine` at `workspace` now, for a call naming a machine (`Vcs`): its access, and for Read the
 * place's folders as they are now (`foldersNow`).
 */
export async function placeReachNow(
	things: Reference<typeof Things>,
	{ workspace, machine }: ReachAt,
	caller: Caller,
	ctx: Ctx,
): Promise<PlaceReach> {
	const access = accessOf(caller, machine, await machineAnswer(things, workspace, machine, caller, ctx));
	if (access.kind !== "read") return access;
	const place = await ctx.get(PlaceFoldersOf, { workspace, machine });
	try {
		return { kind: "read", folders: await foldersNow(place, ctx) };
	} finally {
		place.release();
	}
}

/**
 * `place`'s folders now: the member's current value, read while followed; none while it has failed (Read reaches less,
 * never more).
 */
export async function foldersNow(
	place: Reference<typeof PlaceFoldersOf>,
	context: Context,
): Promise<readonly string[]> {
	const watch = await place.folders.watch(context);
	try {
		// The member itself, not the watch's value: a watch keeps its last value across a failure.
		return place.folders.value;
	} catch {
		return NONE;
	} finally {
		await watch.stop();
	}
}

/** No folders: one value. */
const NONE: readonly string[] = [];

/**
 * Full path `path` on `at` as `reach` at `workspace` lets its caller name it, links resolved (`canonicalPath`):
 * anywhere for Use; for Read only in one of its folders or the place's uploads folder, else refused with Files'
 * `outsideFolders`. A path that names nothing is the machine's not-found only when the nearest entry on its way that
 * exists is inside and no link (`fileInfo` reads an entry without following it); a link that leads nowhere, or out, is
 * refused the same as one leading to a file outside, so a refusal never tells what exists outside.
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
	if (real.ok) {
		if (!inFolders(folders, real.value)) throw outsideFolders(path);
		return real.value;
	}
	if (await missingInside(at, folders, resolvedPath(path, "") ?? path, context)) must(real);
	throw outsideFolders(path);
}

/**
 * Whether `path`, which doesn't resolve, is missing inside `folders`: the nearest entry on its way that exists (`path`
 * itself, else a folder above it) is no link, and resolves inside them. A dangling link, or a way that leads out, is
 * not.
 */
async function missingInside(
	at: MachineHost,
	folders: readonly string[],
	path: string,
	context: Context,
): Promise<boolean> {
	for (let step: string | undefined = path; step !== undefined; step = parentPath(step)) {
		const entry = await at.env.fileInfo(step, context);
		if (!entry.ok) {
			// Only the machine's not-found lets the walk go on: any other failure is no proof of absence.
			if (entry.error.code !== "not_found") return false;
			continue;
		}
		if (entry.value.kind === "symlink") return false;
		const real = await at.env.canonicalPath(step, context);
		return real.ok && inFolders(folders, real.value);
	}
	return false;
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

/** The access `answer` gives `caller` on `machine`. */
function accessOf(
	caller: Caller,
	machine: MachineId,
	answer: { readonly ticks: readonly string[] } | undefined,
): PlaceAccess {
	switch (machineAccess(caller, answer)) {
		case "use":
			return USE;
		case "read":
			return READ;
		case "none":
			// No access is no Use (no Work for an agent): the machine rule refuses it, so it has its words.
			return { kind: "none", denial: machineDenial(machine, caller, answer)! };
	}
}

/** Use and Read: one value each, which saves Chord comparing an unchanged access with the last. */
const USE = { kind: "use" } as const;
const READ = { kind: "read" } as const;
