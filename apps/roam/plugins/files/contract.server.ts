// Files' contract for server code (`@earendil-works/pi-roam/v1/server/files`): what a person reaches on a machine at a place.
// A person with Use on the machine there reaches all of it; one with Read only the place's folders and the place's
// uploads folder (`<machine uploads>/<workspace>`), every path checked after following its links. Which folders a
// place has is its kind's plugin's to say: each contributes a source to `PlaceFolders` (sessions: where the main
// conversation and each subagent not archived work), and `PlaceFoldersOf` follows them all for a place, live. Files,
// Vcs and the prompt lists check by `PlaceRules`; a plugin of its own that reads a machine for a person does the same:
// its admission by `MachineRules`, then in each call its reach (`PlaceRules.reach`) and each path before it reads it
// (`realPath`).

import {
	arr,
	type Caller,
	type Contract,
	type Ctx,
	FolderPath,
	type KindName,
	type TableItem,
	WorkspaceId,
	whileFollowed,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { MachineDenial } from "@earendil-works/pi-roam/v1/server/environments";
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

/** Where a reach is read: a workspace and a machine. */
export type ReachAt = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/** Who asks for a machine's files, and the place they ask at. */
export type PlaceAt = ReachAt & { readonly caller: Caller };

/**
 * What a caller reaches on a machine at a place, with the folders Read reaches: all of it (`use`), only `folders`
 * (`read`: the place's folders, full paths; its uploads folder is reached as well, read from the machine at each check:
 * `PlaceRules.realPath`), or nothing, why in `denial`.
 */
export type PlaceReach =
	| { readonly kind: "use" }
	| { readonly kind: "read"; readonly folders: readonly string[] }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/**
 * Which files of a machine a caller reaches from a place. These are the running plugin's functions, whatever plugin
 * asks.
 */
export type PlaceRules = {
	/** `caller`'s reach on `machine` at `workspace`, asked now: by the machine rule, and for Read the place's folders. */
	reach(at: PlaceAt, ctx: Ctx): Promise<PlaceReach>;
	/**
	 * Full path `path` on `machine` as `caller` may name it at `workspace` now, links followed: anywhere for Use; for
	 * Read only in one of the place's folders or its uploads folder, else refused (`outside`); refused for a caller who
	 * reaches nothing there. One that names nothing is the machine's not-found only inside those, so a refusal never
	 * tells what exists outside. Read the file by the path it answers.
	 */
	realPath(of: PlaceAt & { readonly path: string }, ctx: Ctx): Promise<string>;
	/**
	 * Whether full path `path`, its links followed already, is one of `folders` (a reach's) or below one. The place's
	 * uploads folder is none of them: a path that may be an upload goes through `realPath`.
	 */
	inside(of: { readonly folders: readonly string[]; readonly path: string }): boolean;
	/** The refusal of `path`, outside the place's folders, for a caller with Read alone. */
	outside(path: string): Error;
};

/**
 * Which files a caller reaches, for other plugins' server code (see the type): `self.registry(PlaceRules)` in an object,
 * `ctx.registry(PlaceRules)` in a call. Read `.value` at each use: a function kept from it is the old one once this
 * plugin is updated. Without this plugin it is not there: a caller with Use on the machine (`MachineRules`) needs it
 * for nothing, one with Read alone reaches nothing. Work that has only a `Context` (a watcher, a timer) asks in
 * `host.root(…)`, which gives a `Ctx`.
 */
export const PlaceRules = filesPlugin.registry<never, PlaceRules>("place-rules", { version: 1 });

/** Whether `a` and `b` hold the same folders, each sorted once (`PlaceFoldersOf`'s). */
export function sameFolders(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((folder, at) => folder === b[at]);
}
