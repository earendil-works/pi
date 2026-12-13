// The folders the Files pane has listed, by full path (`useFolders`): each folder's entries as the machine answers them
// through `Files.entries`, a page at a time (folders first, then by name), its later pages appended at More; read
// again from its first page after an upload landed in it. A failed listing stays until its Retry (`reload`): opening it
// again (a re-render, an expand) asks nothing. An answer for a folder read again since (a reload, or the pane gone) is
// dropped.

import { BACKGROUND_CONTEXT, withAbortSignal } from "@earendil-works/p4/v1";
import { useCallback, useEffect, useRef, useState } from "react";
import type { FileEntry, FilesCursor } from "./contract.ts";
import type { FilesAccess } from "./machine-files.ts";

/** A folder's listing as the pane shows it. */
export type Listing =
	| { readonly kind: "loading" }
	| {
			readonly kind: "listed";
			readonly entries: readonly FileEntry[];
			readonly next?: FilesCursor;
			/** Whether its next page is being read. */
			readonly more: boolean;
	  }
	| { readonly kind: "failed"; readonly error: unknown };

/** The listed folders and how to read them. */
export type Folders = {
	readonly listings: ReadonlyMap<string, Listing>;
	/** Reads folder `path` from its first page unless it is listed, being read, or failed (that waits for `reload`). */
	open(path: string): void;
	/** Reads folder `path`'s next page. */
	more(path: string): void;
	/** Reads folder `path` again from its first page (an upload landed in it; a Retry). */
	reload(path: string): void;
};

/** The folders of machine `files` the pane lists (see the file's head). */
export function useFolders(files: FilesAccess): Folders {
	const [listings, setListings] = useState<ReadonlyMap<string, Listing>>(new Map());
	// Each folder's read: a newer one (or the pane's end) drops an older one's answer.
	const reads = useRef(new Map<string, AbortController>());
	useEffect(() => {
		const all = reads.current;
		return () => {
			for (const read of all.values()) read.abort();
		};
	}, []);
	const set = useCallback((path: string, listing: Listing) => {
		setListings((shown) => new Map(shown).set(path, listing));
	}, []);
	const read = useCallback(
		(path: string, after: FilesCursor | undefined, before: readonly FileEntry[]) => {
			reads.current.get(path)?.abort();
			const aborted = new AbortController();
			reads.current.set(path, aborted);
			files
				.entries(
					{ path, ...(after === undefined ? {} : { after }) },
					withAbortSignal(aborted.signal, BACKGROUND_CONTEXT),
				)
				.then(
					(page) => {
						if (aborted.signal.aborted) return;
						const entries = [...before, ...page.entries];
						set(
							path,
							page.next === undefined
								? { kind: "listed", entries, more: false }
								: { kind: "listed", entries, next: page.next, more: false },
						);
					},
					(error: unknown) => {
						if (!aborted.signal.aborted) set(path, { kind: "failed", error });
					},
				);
		},
		[files, set],
	);
	const reload = useCallback(
		(path: string) => {
			set(path, { kind: "loading" });
			read(path, undefined, []);
		},
		[read, set],
	);
	const open = useCallback(
		(path: string) => {
			if (!listings.has(path)) reload(path);
		},
		[listings, reload],
	);
	const more = useCallback(
		(path: string) => {
			const shown = listings.get(path);
			if (shown?.kind !== "listed" || shown.next === undefined || shown.more) return;
			set(path, { ...shown, more: true });
			read(path, shown.next, shown.entries);
		},
		[listings, read, set],
	);
	return { listings, open, more, reload };
}
