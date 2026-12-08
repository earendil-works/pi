// `Folders { workspace, machine }` on the server (target §7, the folder picker's listing): a machine's folders for a
// caller the machine rule lets use it in the workspace (a person's Use, an agent's Work: admitted live from the
// workspace's answers, `givesTo`), read through the keeper's connection (`reachMachine`: one per machine, shared by
// every caller). Holding it reaches the machine, so the picker's first listing doesn't wait for the connection, and
// tells the machine's home once reached (the picker shows a folder below it as `~/…`). A page
// is read now and nothing is kept between pages: the path resolves against the machine's home (`~`, `~/…`, a relative
// path), then to its canonical full path; a folder inside the ones the machine hides (Pi's data) is refused; the
// folder's entries are read once through a directory reader, keeping only the folders (a link to one too) named after
// the page's start in a sorted buffer of at most one page and one more, so a page costs one pass over the folder and
// memory for one page, whatever the folder holds. A link's target is read only when its name would fall on the page; a
// target that is gone, unreadable or no folder leaves it out, any other failure (the machine's I/O, the connection, an
// abort) fails the page.

import { posix } from "node:path";
import {
	type Admission,
	type AdmitSelf,
	allow,
	type Context,
	deny,
	type FacetHost,
	type FolderPath,
	type P4Principal,
	type ThingId,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	callerOfPrincipal,
	type FileError,
	foldName,
	givesTo,
	MachineConnections,
	type MachineHost,
	machineAvailable,
	reachMachine,
	Things,
} from "@earendil-works/p4/v1/server";
import { FOLDERS_PAGE, type FolderPage, Folders, MachineV1 } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves `Folders` on `host`: for a person or an agent the machine rule lets use the machine in the workspace. */
export function serveFolders(host: FacetHost<P4Principal>): void {
	host.serve(
		Folders,
		({ workspace, machine }, _principal, _admitted, self) => {
			const things = self.get(Things, {});
			const keep = self.registry(MachineConnections);
			const reach = (context: Context) => reachMachine(things, keep.value, workspace, machine, context);
			const home = self.writable<FolderPath | null>(null);
			self.open(
				async (context) => {
					// Started, not awaited: the keeper keeps the connection (or its failed status) for the first list, which
					// reports a failure itself (as for a set after this attempt ended); a hold waits for no connect.
					void reach(context)
						.then((host) => home.set(host?.home ?? null))
						.catch(() => {});
				},
				() => {},
			);
			return {
				home: self.derive([home], ([home]) => home),
				list: async ({ path, after }, ctx) => {
					const host = await reach(ctx);
					// The admission let the caller in on a machine, so the server reaches it; gone since: its kind's plugin left.
					if (host === undefined) throw new Error(`environments: machine ${machine} can't be reached now`);
					return listFolders(host, path, after, ctx);
				},
			};
		},
		{ admit: admitUser },
	);
}

/** How many entries one read of a directory takes: a page of the reader's, never the page of folders it answers. */
const ENTRIES_READ = 1_000;

/**
 * Page of `host`'s folders at `path` (see the file's head) after the name `after`: the folder's canonical path, its
 * parent, the machine's home, the folders' names by folded name, and the next page's start.
 */
async function listFolders(
	host: MachineHost,
	path: string,
	after: string | undefined,
	context: Context,
): Promise<FolderPage> {
	const asked = resolvePath(path, host.home);
	const real = await host.env.canonicalPath(asked, context);
	if (!real.ok) return failedOn(asked, real.error);
	// A canonical full path on a POSIX machine (Location's rule).
	const folder = real.value as FolderPath;
	if (inside(folder, host.hidden)) return { kind: "failed", path: folder, reason: "hidden" };
	const info = await host.env.fileInfo(folder, context);
	if (!info.ok) return failedOn(folder, info.error);
	if (info.value.kind !== "directory") return { kind: "failed", path: folder, reason: "notFolder" };
	const opened = await host.env.openDirReader(folder, context);
	if (!opened.ok) return failedOn(folder, opened.error);
	const page = new FirstNames(after);
	try {
		for (;;) {
			const read = await opened.value.next(ENTRIES_READ, context);
			if (!read.ok) return failedOn(folder, read.error);
			for (const entry of read.value.entries) {
				if (entry.kind === "file") continue;
				const name = page.candidate(entry.name);
				if (name !== undefined && (await isShownFolder(host, entry.path, entry.kind, context))) page.add(name);
			}
			if (read.value.done) break;
		}
	} finally {
		await opened.value.close(context);
	}
	const { folders, next } = page.result();
	const parent = folder === "/" ? null : (posix.dirname(folder) as FolderPath);
	return { kind: "listed", path: folder, parent, home: host.home, folders, next };
}

/** `path` as a full path on a machine whose home is `home`: `~` and `~/…` from the home, a relative path below it. */
function resolvePath(path: string, home: FolderPath): string {
	if (path === "~") return home;
	if (path.startsWith("~/")) return posix.join(home, path.slice(2));
	// A full path stays (normalized); a relative one is the home's.
	return posix.resolve(home, path);
}

/** Whether `path` is one of `hidden` or inside one. */
function inside(path: string, hidden: readonly string[]): boolean {
	return hidden.some((folder) => path === folder || path.startsWith(`${folder}/`));
}

/**
 * Whether an entry of a listed folder (its full `path`, its `kind`: a directory or a symbolic link) is shown: a
 * directory the machine doesn't hide, or a link to one (its target read: a broken, unreadable or hidden one, or one to
 * no folder, is not shown; any other failure rejects).
 */
async function isShownFolder(
	host: MachineHost,
	path: string,
	kind: "directory" | "symlink",
	context: Context,
): Promise<boolean> {
	if (kind === "directory") return !inside(path, host.hidden);
	const target = await host.env.canonicalPath(path, context);
	if (!target.ok) return notShown(target.error);
	if (inside(target.value, host.hidden)) return false;
	const info = await host.env.fileInfo(target.value, context);
	if (!info.ok) return notShown(info.error);
	return info.value.kind === "directory";
}

/** A link whose target can't be read for `error`: not shown when the target is gone or unreadable; else it rejects. */
function notShown(error: FileError): false {
	switch (error.code) {
		case "not_found":
		case "not_directory":
		case "permission_denied":
			return false;
		default:
			throw error;
	}
}

/** Why `path` can't be listed, from the file system's refusal; anything else is no answer of the folder's: it rejects. */
function failedOn(path: string, error: FileError): FolderPage {
	switch (error.code) {
		case "not_found":
			return { kind: "failed", path, reason: "missing" };
		case "not_directory":
			return { kind: "failed", path, reason: "notFolder" };
		case "permission_denied":
			return { kind: "failed", path, reason: "denied" };
		default:
			throw error;
	}
}

/**
 * The first `FOLDERS_PAGE` folder names after `after` by folded name (the raw name breaking ties: a folder's names
 * are unique), and whether more follow: a sorted buffer of at most one page and one more. A name is folded once, when
 * it is a candidate; one past a full buffer's last is no candidate, so a link there is never read. An insertion finds
 * its place by binary search and moves the names after it (at most a page).
 */
class FirstNames {
	/** The name the page starts after, folded once. */
	readonly #after: Folded | undefined;
	readonly #names: Folded[] = [];

	constructor(after: string | undefined) {
		this.#after = after === undefined ? undefined : folded(after);
	}

	/** `name` folded when it would fall on the page as it stands (after the start, before a full buffer's last). */
	candidate(name: string): Folded | undefined {
		const entry = folded(name);
		if (this.#after !== undefined && compare(entry, this.#after) <= 0) return undefined;
		const last = this.#names[FOLDERS_PAGE];
		return last !== undefined && compare(entry, last) >= 0 ? undefined : entry;
	}

	/** Adds a candidate's name to the page (one past a full page is dropped). */
	add(entry: Folded): void {
		const names = this.#names;
		let low = 0;
		let high = names.length;
		while (low < high) {
			const middle = (low + high) >>> 1;
			if (compare(names[middle]!, entry) < 0) low = middle + 1;
			else high = middle;
		}
		names.splice(low, 0, entry);
		if (names.length > FOLDERS_PAGE + 1) names.pop();
	}

	/** The page's names, and the name the next page starts after (`null`: none follows). */
	result(): { readonly folders: string[]; readonly next: string | null } {
		const folders = this.#names.slice(0, FOLDERS_PAGE).map(({ name }) => name);
		return { folders, next: this.#names.length > FOLDERS_PAGE ? (folders.at(-1) ?? null) : null };
	}
}

/** A name with its folded form, compared by that first (`compareNames`' order), then by the name. */
type Folded = { readonly name: string; readonly folded: string };

/** `name` with its folded form (`foldName`: the lists' folding, one rule with the page's `compareNames`). */
function folded(name: string): Folded {
	return { name, folded: foldName(name) };
}

/** The order of two folded names: by the folded form, the name breaking ties. */
function compare(a: Folded, b: Folded): number {
	if (a.folded !== b.folded) return a.folded < b.folded ? -1 : 1;
	return a.name < b.name ? -1 : a.name > b.name ? 1 : 0;
}

/** The denial of a caller the machine rule doesn't let use the machine here (or the server, no party there). */
const NOT_USABLE: Admission<never> = deny(
	"environments: this machine is not available to the caller here",
	messages.message("notHere"),
);

/** A usable machine's admission: one value, so an unchanged one re-admits nobody. */
const USABLE: Admission<Record<string, never>> = allow({});

/**
 * `Folders`' admission: a person or an agent whose answer on the machine in the workspace passes the machine rule,
 * live (the server is no party anywhere: it has no answer); the answers are keyed by thing id (`machine` is the
 * caller's text: an inherited property is no row).
 */
function admitUser(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: ThingId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.implements === MachineV1.name && machineAvailable(caller, answer) ? USABLE : NOT_USABLE;
	});
}
