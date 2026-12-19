// A folder's entries (`FolderListing`) and what a shown path names (`FileShown`), on the server.
// One private source per folder (`FolderRows`), shared by every screen of it, attached only while a list reads it: the
// folder is read whole once, again only after an upload landed in it or at `refresh`, each read told as the splices of
// the rows that changed; `more` widens Chord's list window, no read per page. A read that fails is a value
// (`ReadFailure`), the rows kept as the last read left them, so a holder shows the failure and its Retry, never an
// empty folder and never a load that doesn't end. Both are admitted as `Files` is, with the path's check for Read
// (`admitPath`); a person with Read lists only placed folders (a folder's own path, never a link to it: a link's target
// is what the pane opens) and sees a shown path only where its links lead inside the reach (`reachablePath`).

import {
	type Admission,
	type AdmitSelf,
	bool,
	type Context,
	type FacetHost,
	type FollowObserver,
	int,
	method,
	obj,
	type P4Principal,
	type Reference,
	type RegistryValue,
	type Static,
	sortedSplices,
	str,
	type Watchable,
	WorkspaceId,
	type Writable,
} from "@earendil-works/p4/v1";
import { MachineId } from "@earendil-works/p4/v1/environments";
import { Things } from "@earendil-works/p4/v1/server";
import { MachineConnections, type MachineHost, type MachineKeep } from "@earendil-works/p4/v1/server/environments";
import { outsideFolders, type ReachedFolders, reachablePath } from "./contract.server.ts";
import {
	FILES_PAGE,
	FilePath,
	FileShown,
	type FilesAdmitted,
	type FolderEntry,
	FolderEntryOrder,
	FolderListing,
	FolderRead,
	type ShownEntry,
} from "./contract.ts";
import { entryOf, type Listed } from "./files-object.ts";
import { hiddenName } from "./hidden-names.ts";
import { failureOf, must, reached, realPathOn } from "./places.ts";
import { filesPlugin } from "./plugin.ts";

/** A machine's last change made through this Pi: its path, its folder, its number (0, with no path: none yet). */
const Changed = obj({ path: str(), folder: str(), seq: int({ min: 0 }) });

/**
 * A machine's changes made through this Pi that shown folders and files take (the upload route's landings): the last
 * one, numbered, and `tell`, which the upload route calls after a landing.
 */
export const FileChanges = filesPlugin.local("file-changes", {
	version: 1,
	params: { machine: MachineId },
	members: { changed: Changed, tell: method(obj({ path: str(), folder: str() })) },
});

/** No change yet. */
const NO_CHANGE: Static<typeof Changed> = { path: "", folder: "", seq: 0 };

/**
 * A folder's rows as a source and how its read stands (see the file's head): `refresh` reads it again. With `placed`
 * (a person with Read), a path that is no placed folder's (a link, another spelling) fails its read.
 */
const FolderRows = filesPlugin.local("folder-rows", {
	// 2: a path in either system's spelling (`FilePath`: a Windows one too); 3: `hidden`; 4: `placed`.
	version: 4,
	params: {
		workspace: WorkspaceId,
		machine: MachineId,
		path: FilePath,
		folders: bool(),
		hidden: bool(),
		placed: bool(),
	},
	members: { rows: FolderEntryOrder, status: FolderRead, refresh: method(obj({})) },
});

/** How the server reaches a machine from a workspace: the World and the keeper, for `reached`. */
type Reach = {
	readonly workspace: WorkspaceId;
	readonly machine: MachineId;
	readonly things: Reference<typeof Things>;
	readonly keep: RegistryValue<MachineKeep>;
};

/** A read's first state: under way. */
const READING: FolderRead = { kind: "reading" };

/** Serves `FolderListing`, `FileShown` and what is behind them on `host`, admitted by `admit` (`Files`' rule). */
export function serveFolderListing(
	host: FacetHost<P4Principal>,
	admit: (
		params: { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly path: string },
		principal: P4Principal,
		self: AdmitSelf,
	) => Watchable<Admission<FilesAdmitted>>,
): void {
	host.serve(FileChanges, (_params, self) => {
		const changed = self.writable<Static<typeof Changed>>(NO_CHANGE);
		return {
			changed: self.derive([changed], ([value]) => value),
			tell: async ({ path, folder }) => {
				changed.set({ path, folder, seq: changed.value.seq + 1 });
				return null;
			},
		};
	});
	host.serve(FolderRows, ({ workspace, machine, path, folders, hidden, placed }, self) => {
		const reach: Reach = {
			workspace,
			machine,
			things: self.get(Things, {}),
			keep: self.registry(MachineConnections),
		};
		const { changed } = self.get(FileChanges, { machine });
		const status = self.writable<FolderRead>(READING);
		// The attachment reading now, while a list reads the rows.
		let reader: FolderReader | undefined;
		return {
			rows: self.ordered(async (observer: FollowObserver<FolderEntry[]>, ctx) => {
				const attached = new FolderReader(reach, path, { folders, hidden, placed }, status, observer, ctx);
				const first = await attached.read();
				const watch = await changed.watch(ctx);
				watch.start(async (call) => {
					// A landing in this folder (its path's parent is it): read again.
					if (call.kind === "value" && call.value.folder === attached.folder) await attached.refresh();
				});
				reader = attached;
				return {
					value: first,
					detach: () => {
						attached.stop();
						void watch.stop();
						if (reader === attached) reader = undefined;
					},
				};
			}),
			status: self.derive([status], ([value]) => value),
			// Nothing reads the rows: the next attachment reads the folder anew.
			refresh: async () => {
				await reader?.refresh();
				return null;
			},
		};
	});
	host.serve(
		FolderListing,
		({ workspace, machine, path, folders, hidden }, _principal, { reach }, self) => {
			const placed = reach.kind === "read";
			const source = self.get(FolderRows, { workspace, machine, path, folders, hidden, placed });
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
		{ admit },
	);
	host.serve(
		FileShown,
		({ workspace, machine, path }, _principal, { reach: reaches }, self) => {
			const reach: Reach = {
				workspace,
				machine,
				things: self.get(Things, {}),
				keep: self.registry(MachineConnections),
			};
			const { changed } = self.get(FileChanges, { machine });
			const asked = self.writable(0);
			return {
				// What the path names now; a landing on it (or a refresh) reads it again.
				entry: self.follow(asked, async (_asked, observer, ctx) => {
					const first = await shown(reach, reaches, path, ctx);
					const watch = await changed.watch(ctx);
					watch.start(async (call, context) => {
						if (call.kind !== "value" || first.kind !== "found" || call.value.path !== first.entry.path) return;
						const next = await shown(reach, reaches, path, context);
						observer.advance({ kind: "value", value: next, ops: [["r", next]], retired: false }, context);
					});
					return { value: first, detach: () => void watch.stop() };
				}),
				refresh: async () => {
					asked.set(asked.value + 1);
					return null;
				},
			};
		},
		{ admit },
	);
}

/** What `path` names on the machine now, placed (links resolved) as `reaches` lets it be, or why not. */
async function shown(reach: Reach, reaches: ReachedFolders, path: string, context: Context): Promise<ShownEntry> {
	try {
		const at = await reached(reach.things, reach.keep.value, reach.workspace, reach.machine, context);
		return {
			kind: "found",
			entry: entryOf(must(await at.env.fileInfo(await reachablePath(at, reaches, path, context), context))),
		};
	} catch (error) {
		context.abortSignal?.throwIfAborted();
		return failureOf(error);
	}
}

/**
 * Which entries a folder's rows hold: only its folders (`folders`); hidden ones too (`hidden`, see `hiddenName`); and
 * whether the folder must be placed (`placed`: its path its own, no link on the way).
 */
type Shown = { readonly folders: boolean; readonly hidden: boolean; readonly placed: boolean };

/** A change of a folder's rows as the source tells it. */
type Told = Extract<Parameters<FollowObserver<FolderEntry[]>["advance"]>[0], { readonly kind: "value" }>;

/**
 * One attachment's reader of a folder: read now, again at `refresh` (one read at a time: a refresh while one runs reads
 * once more after it); a change told as the splices of the rows before, each read's end set as the status (a failure
 * keeps the rows as they were).
 */
class FolderReader {
	readonly #reach: Reach;
	readonly #path: string;
	readonly #shown: Shown;
	readonly #status: Writable<FolderRead>;
	readonly #observer: FollowObserver<FolderEntry[]>;
	readonly #context: Context;
	#rows: FolderEntry[] = [];
	#stopped = false;
	#reading: Promise<void> | undefined;
	/** The folder's full path, resolved (its rows' parent), once read. */
	folder: string | undefined;

	constructor(
		reach: Reach,
		path: string,
		shown: Shown,
		status: Writable<FolderRead>,
		observer: FollowObserver<FolderEntry[]>,
		context: Context,
	) {
		this.#reach = reach;
		this.#path = path;
		this.#shown = shown;
		this.#status = status;
		this.#observer = observer;
		this.#context = context;
	}

	/** The first read's rows (none when it failed: the status says why). */
	async read(): Promise<FolderEntry[]> {
		this.#status.set(READING);
		const read = await this.#readRows();
		if (read === undefined) return this.#rows;
		this.#rows = read;
		this.#status.set({ kind: "read", count: read.length });
		return read;
	}

	/** Reads nothing more; a read under way tells nothing. */
	stop(): void {
		this.#stopped = true;
	}

	/** Reads again once the read under way (if any) ended: a read that starts after this call. */
	async refresh(): Promise<void> {
		while (this.#reading !== undefined) await this.#reading;
		const reading = this.#reread().finally(() => {
			if (this.#reading === reading) this.#reading = undefined;
		});
		this.#reading = reading;
		await reading;
	}

	async #reread(): Promise<void> {
		const next = await this.#readRows();
		if (next === undefined || this.#stopped) return;
		const splices = sortedSplices(this.#rows, next, FolderEntryOrder);
		this.#rows = next;
		if (splices.length > 0) {
			const told: Told = { kind: "value", value: next, ops: splices, retired: false };
			this.#observer.advance(told, this.#context);
		}
		this.#status.set({ kind: "read", count: next.length });
	}

	/**
	 * The folder's entries now, as rows in their order (only those `Shown` lets through); `undefined` when the read
	 * failed, its failure set as the status.
	 */
	async #readRows(): Promise<FolderEntry[] | undefined> {
		const context = this.#context;
		try {
			const { things, keep, workspace, machine } = this.#reach;
			const at = await reached(things, keep.value, workspace, machine, context);
			const folder = await realPathOn(at, this.#path, context);
			if (this.#shown.placed && folder !== this.#path) throw outsideFolders(this.#path);
			this.folder = folder;
			const listed = await readFolder(at, folder, context);
			const rows: FolderEntry[] = [];
			for (const entry of listed) {
				if (this.#shown.folders && entry.kind !== "directory") continue;
				if (!this.#shown.hidden && hiddenName(entry.name)) continue;
				rows.push({ ...entryOf(entry), bucket: entry.kind === "directory" ? 0 : 1 });
			}
			return rows.sort((a, b) => FolderEntryOrder.compare(a, b));
		} catch (error) {
			// An attachment ended meanwhile (its context aborted, or stopped): nothing to tell.
			if (!this.#stopped && context.abortSignal?.aborted !== true) this.#status.set(failureOf(error));
			return undefined;
		}
	}
}

/** How many entries one read of a folder asks the machine for. */
const READ_BATCH = 1000;

/** Folder `folder`'s entries on `at`, read whole. */
async function readFolder(at: MachineHost, folder: string, context: Context): Promise<Listed[]> {
	const reader = must(await at.env.openDirReader(folder, context));
	const listed: Listed[] = [];
	try {
		for (;;) {
			const { entries, done } = must(await reader.next(READ_BATCH, context));
			listed.push(...entries);
			if (done) break;
		}
	} finally {
		await reader.close(context);
	}
	return listed;
}
