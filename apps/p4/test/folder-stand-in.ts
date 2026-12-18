// A machine's folders as page stand-ins serve them (`FolderListing`, the contract the Files pane and the pickers list
// folders through): each folder's rows answered by the test (`answer`: its entries, held back, or a failure), counted
// per read, served as the server serves them: one source per folder and listing kind, read once while a list reads it,
// `more` a wider window (no read), `refresh` a new read, a failed read the status's value (its rows kept), in the
// words the test gives, and as many entries it can't read as the test says (`unreadable`). A listing without `hidden`
// leaves out every dotted name (the real one keeps a project's own: the files plugin's server tests pin its rule).

import {
	allow,
	bool,
	constant,
	type EpochMs,
	type FollowObserver,
	method,
	obj,
	plugin,
	sortedSplices,
	str,
} from "@earendil-works/p4/v1";
import {
	FILES_PAGE,
	type FileEntry,
	type FolderEntry,
	FolderEntryOrder,
	FolderListing,
	FolderRead,
	type ReadFailure,
} from "@earendil-works/p4/v1/files";
import type { StandIn } from "@earendil-works/p4/v1/testing/page";

/** The maker of this stand-in's own names. */
const testNames = plugin("test");

/** A folder's rows as the test's machine reads them, and how the read stands. */
const TestFolderRows = testNames.local("folder-rows", {
	version: 1,
	params: { path: str(), folders: bool(), hidden: bool() },
	members: { rows: FolderEntryOrder, status: FolderRead, refresh: method(obj({})) },
});

/** Entry `name` of folder `folder`. */
export function entry(folder: string, name: string, kind: FileEntry["kind"]): FileEntry {
	return { name, path: `${folder === "/" ? "" : folder}/${name}`, kind, size: 1, modified: 1 as EpochMs };
}

/** A failed read's value: its error's message as the details (a plugin's test gives its own words: `failure`). */
const detailsOf = (error: unknown): ReadFailure => ({
	kind: "failed",
	details: error instanceof Error ? error.message : String(error),
});

/**
 * Folders whose entries `answer(path)` gives at each read (a rejection: the read failed, its value `failure(error)`,
 * by default the error's message as the details), each read recorded in `asked` as `entries <path>`, and
 * `unreadable(path)` more entries a read names but can't read.
 */
export function servedFolders(
	answer: (path: string) => Promise<readonly FileEntry[]>,
	asked: string[],
	failure: (error: unknown) => ReadFailure = detailsOf,
	unreadable: (path: string) => number = () => 0,
): StandIn {
	return {
		serve: (host) => {
			host.serve(TestFolderRows, ({ path, folders, hidden }, self) => {
				const status = self.writable<FolderRead>({ kind: "reading" });
				let rows: FolderEntry[] = [];
				let attached: FollowObserver<FolderEntry[]> | undefined;
				const read = async (): Promise<FolderEntry[] | undefined> => {
					asked.push(`entries ${path}`);
					try {
						const next = rowsOf(await answer(path), { folders, hidden });
						status.set({ kind: "read", count: next.length, unreadable: unreadable(path) });
						return next;
					} catch (error) {
						status.set(failure(error));
						return undefined;
					}
				};
				return {
					rows: self.ordered(async (observer: FollowObserver<FolderEntry[]>) => {
						status.set({ kind: "reading" });
						rows = (await read()) ?? [];
						attached = observer;
						return {
							value: rows,
							detach: () => {
								attached = undefined;
							},
						};
					}),
					status: self.derive([status], ([value]) => value),
					refresh: async (_args, ctx) => {
						const next = await read();
						if (next === undefined || attached === undefined) return null;
						const ops = sortedSplices(rows, next, FolderEntryOrder);
						rows = next;
						if (ops.length > 0) attached.advance({ kind: "value", value: next, ops, retired: false }, ctx);
						return null;
					},
				};
			});
			host.serve(
				FolderListing,
				({ path, folders, hidden }, _principal, _admitted, self) => {
					const source = self.get(TestFolderRows, { path, folders, hidden });
					const list = self.list("entries", source.rows, { first: FILES_PAGE });
					return {
						entries: list.value,
						status: self.derive([source.status], ([value]) => value),
						more: async (_args, ctx) => {
							await list.more(ctx);
							return null;
						},
						refresh: (args, ctx) => source.refresh(args, ctx),
					};
				},
				{ admit: () => constant(allow({})) },
			);
		},
	};
}

/** `entries` as a listing's rows, in its order (only the folders with `folders`; dotted names only with `hidden`). */
function rowsOf(
	entries: readonly FileEntry[],
	shown: { readonly folders: boolean; readonly hidden: boolean },
): FolderEntry[] {
	return entries
		.filter((each) => !shown.folders || each.kind === "directory")
		.filter((each) => shown.hidden || !each.name.startsWith("."))
		.map((each) => ({ ...each, bucket: each.kind === "directory" ? 0 : 1 }))
		.sort((a, b) => FolderEntryOrder.compare(a, b));
}
