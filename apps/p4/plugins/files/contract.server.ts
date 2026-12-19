// Files' contract for server code (`@earendil-works/p4/v1/server/files`): what a person reaches on a machine at a place.
// A person with Use on the machine there reaches all of it; one with Read only the place's folders and the place's
// uploads folder (`<machine uploads>/<workspace>`), every path checked after following its links. Which folders a
// place has is its kind's plugin's to say: each contributes a source to `PlaceFolders` (sessions: where the main
// conversation and each subagent not archived work). Files, Vcs and the prompt lists read it here; a plugin of its own
// that reads a machine for a person checks the same way (`placeReach` in an admission, `placeReachNow` in a call, then
// `reachablePath` on each path before it reads).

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
import { messages } from "./messages.ts";
import { PlaceUploads, uploadsFolderOn } from "./place-uploads.ts";
import { must } from "./places.ts";
import { filesPlugin } from "./plugin.ts";

/**
 * What a place kind's folders source declares (its plugin's `<plugin>Plugin.local("place-folders",
 * PLACE_FOLDERS_SOURCE)`): params `{ workspace, machine }`, and `folders`, live, the place's folders on that machine,
 * placed (`FolderPath`: as the machine spells them, links resolved), none for a workspace not of its kind.
 */
export const PLACE_FOLDERS_SOURCE = {
	version: 1,
	params: { workspace: WorkspaceId, machine: MachineId },
	members: { folders: arr(FolderPath) },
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
 * What a person reaches on a machine at a place: all of it (`use`); only `folders` (`read`: full paths, the place's
 * folders, then its uploads folder; `generation` counts the changes of `PlaceFolders` seen, see `placeReach`); or
 * nothing, why in `denial`.
 */
export type PlaceReach =
	| { readonly kind: "use" }
	// Not a readonly array: a reach is an admission's JSON (immutable by convention).
	| { readonly kind: "read"; readonly folders: string[]; readonly generation: number }
	| { readonly kind: "none"; readonly denial: MachineDenial };

/** What a person let in reaches: all of the machine, or only `folders` (a `PlaceReach` but `none`, `Files.access`). */
export type ReachedFolders = { readonly kind: "use" } | { readonly kind: "read"; readonly folders: readonly string[] };

/** Where a reach is read: a workspace and a machine. */
export type ReachAt = { readonly workspace: WorkspaceId; readonly machine: MachineId };

/**
 * `caller`'s reach on `machine` at `workspace`, live, for an admission: its access from the machine's ticks there
 * (`machineAccess`), and for Read the folders every `PlaceFolders` source gives plus the place's uploads folder. The
 * registry is read once, when this is declared: an admission's references are fixed for its attempt, so an entry
 * added or reloaded later is declared only by the next attempt. A Read reach carries `generation`, raised when the
 * entries change, so an allow made of it changes then and Chord admits afresh (a rebuild that declares the new
 * entries). One value while it says the same: an unchanged reach re-admits nobody.
 */
export function placeReach(
	{ workspace, machine }: ReachAt,
	caller: Caller,
	self: Pick<AdmitSelf, "get" | "registry" | "derive">,
): Watchable<PlaceReach> {
	const answers = givesTo(self, workspace, caller);
	const registry = self.registry(PlaceFolders);
	const declared = entriesOf(registry.value);
	const sources = declared.map((entry) => self.get(entry.source, { workspace, machine }).folders);
	const folders = self.derive(sources, (lists) => lists.flat());
	const uploads = self.get(PlaceUploads, { workspace, machine }).folder;
	let generation = 0;
	let seen = declared;
	let last: PlaceReach | undefined;
	return self.derive([answers, registry, folders, uploads], ([given, table, place, upload]) => {
		const entries = entriesOf(table);
		if (!sameEntries(entries, seen)) {
			seen = entries;
			generation += 1;
		}
		const next = reachOf(caller, machine, machineOf(given, machine), [...place, ...(upload === "" ? [] : [upload])]);
		const reach = next.kind === "read" ? { ...next, generation } : next;
		if (last === undefined || !sameReach(last, reach)) last = reach;
		return last;
	});
}

/**
 * `caller`'s reach on `machine` at `workspace` now, for a call naming a machine (`Vcs`): as `placeReach`, the machine
 * reached for its uploads folder only for Read. `entries` is `PlaceFolders`' value; each source is held for the read
 * alone.
 */
export async function placeReachNow(
	things: Reference<typeof Things>,
	entries: ReadonlyMap<string, TableItem<PlaceFoldersEntry>>,
	at: ReachAt & { readonly host: () => Promise<MachineHost> },
	caller: Caller,
	ctx: Ctx,
): Promise<PlaceReach> {
	const answer = await machineAnswer(things, at.workspace, at.machine, caller, ctx);
	const access = machineAccess(caller, answer);
	if (access !== "read") return reachOf(caller, at.machine, answer, []);
	const folders: string[] = [];
	for (const entry of entriesOf(entries)) {
		const source = await ctx.get(entry.source, { workspace: at.workspace, machine: at.machine });
		try {
			folders.push(...(await until(source.folders, () => true, ctx)));
		} finally {
			source.release();
		}
	}
	const upload = await uploadsFolderOn(await at.host(), at.workspace, ctx);
	return { kind: "read", folders: [...folders, upload], generation: 0 };
}

/**
 * Full path `path` on `at` as `reach` lets its caller name it, links resolved (`canonicalPath`): anywhere for Use;
 * for Read only in one of its folders, else refused with Files' `outsideFolders`. A path that names nothing is the
 * machine's not-found only where it would be inside, so a refusal never tells what exists outside.
 */
export async function reachablePath(
	at: MachineHost,
	reach: ReachedFolders,
	path: string,
	context: Context,
): Promise<string> {
	const real = await at.env.canonicalPath(path, context);
	if (reach.kind === "use") return must(real);
	if (!real.ok) {
		const typed = resolvedPath(path, "") ?? path;
		if (inFolders(reach.folders, typed)) must(real);
		throw outsideFolders(path);
	}
	if (!inFolders(reach.folders, real.value)) throw outsideFolders(path);
	return real.value;
}

/** Whether full path `path` is one of `folders` or below one. */
export function inFolders(folders: readonly string[], path: string): boolean {
	return folders.some((folder) => pathBelow(folder, path) !== undefined);
}

/** The refusal of a path outside the place's folders, for a caller with Read alone. */
export function outsideFolders(path: string) {
	return forbidden(`files: ${path} is outside this place's folders`, { message: messages.message("outsideFolders") });
}

/** The entries of `table` in its order, their contributions alone. */
function entriesOf(table: ReadonlyMap<string, TableItem<PlaceFoldersEntry>>): readonly PlaceFoldersEntry[] {
	return [...table.values()].map((item) => item.value);
}

/** Whether `a` and `b` are the same contributions in the same order (a reload contributes a new entry object). */
function sameEntries(a: readonly PlaceFoldersEntry[], b: readonly PlaceFoldersEntry[]): boolean {
	return a.length === b.length && a.every((entry, at) => entry === b[at]);
}

/** A thing's answer as `givesTo` gives it, what a reach reads of it. */
type Given = { readonly ticks: readonly string[]; readonly implements: KindName };

/** `given`'s answer on `machine` when it is a machine's (`machine` is the caller's text: own keys only). */
function machineOf(given: Readonly<Record<string, Given>>, machine: MachineId): Given | undefined {
	const answer = Object.hasOwn(given, machine) ? given[machine] : undefined;
	return answer?.implements === MachineV1.name ? answer : undefined;
}

/** The reach `answer` gives `caller` on `machine`, its Read folders `folders` (each once, in order). */
function reachOf(
	caller: Caller,
	machine: MachineId,
	answer: { readonly ticks: readonly string[] } | undefined,
	folders: readonly string[],
): PlaceReach {
	switch (machineAccess(caller, answer)) {
		case "use":
			return USE;
		case "read":
			return { kind: "read", folders: [...new Set(folders)], generation: 0 };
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
			return (
				b.kind === "read" &&
				a.generation === b.generation &&
				a.folders.length === b.folders.length &&
				a.folders.every((folder, at) => folder === b.folders[at])
			);
		case "none":
			return b.kind === "none" && a.denial.text === b.denial.text;
	}
}
