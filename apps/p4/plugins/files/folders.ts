// A folder's entries as a pane or a picker shows them (`useListings`): one `FolderListing { workspace, machine, path,
// folders, screen }` per folder shown, held while it shows (the server reads the folder once while it is followed and
// again after an upload landed in it, telling only the rows that changed; More widens the list's window, no read), as
// what it shows now (`FolderView`): loading, why not (a failed read with its Retry, `refresh`), or its rows with More
// while the list goes on. A failed read is never an empty folder.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import type { MachineId } from "@earendil-works/p4/v1/environments";
import { type Hold, type PlainAccess, useHeldEach, useScreenId } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type FolderEntry, FolderListing } from "./contract.ts";
import { useFailureText } from "./failure-text.ts";

/** What a listing reads: its entries and how its read stands, in its hold's first answer. */
const READ = ["entries", "status"] as const;

/** What a listing's controls call: `more` and `refresh`. */
export type ListingCalls = PlainAccess<typeof FolderListing>;

/**
 * What a folder's listing shows now: loading; why not (`calls` for its Retry, none where reading again can't help: the
 * reader kept out, the object broken); or its rows, with More while the list goes on.
 */
export type FolderView =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly text: string; readonly calls: ListingCalls | undefined }
	| {
			readonly kind: "listed";
			readonly rows: readonly FolderEntry[];
			readonly more: boolean;
			readonly calls: ListingCalls;
	  };

/** One folder shown: its full path and what its listing shows. */
export type Shown = { readonly path: string; readonly view: FolderView };

/**
 * Folders `paths` of machine `machine` from `workspace` as this screen lists them (only their folders with `folders`),
 * in order: one array while every listing is the same.
 */
export function useListings(
	workspace: WorkspaceId,
	machine: MachineId,
	paths: readonly string[],
	folders: boolean,
): readonly Shown[] {
	const screen = useScreenId();
	const failureText = useFailureText();
	const params = useMemo(
		() => paths.map((path) => ({ workspace, machine, path, folders, screen })),
		[workspace, machine, paths, folders, screen],
	);
	const listings = useHeldEach(FolderListing, params, READ);
	return useMemo(
		() => paths.map((path, at) => ({ path, view: viewOf(listings[at] ?? LOADING, failureText) })),
		[paths, listings, failureText],
	);
}

const LOADING = { kind: "loading" } as const;

/** What `listing` shows (see `FolderView`). */
function viewOf(
	listing: Hold<typeof FolderListing, typeof READ>,
	failureText: ReturnType<typeof useFailureText>,
): FolderView {
	switch (listing.kind) {
		case "loading":
			return LOADING;
		case "unavailable":
			return { kind: "failed", text: listing.why ?? "", calls: undefined };
		case "failed":
			return { kind: "failed", text: listing.error, calls: undefined };
		case "ready": {
			const { entries, status } = listing.held.data;
			const calls = listing.held.plain;
			if (status.kind === "failed") return { kind: "failed", text: failureText(status), calls };
			// Rows in: shown; none yet, read: an empty folder; none yet, reading: loading.
			if (entries.rows.length === 0 && status.kind === "reading") return LOADING;
			return { kind: "listed", rows: entries.rows, more: entries.moreAfter, calls };
		}
	}
}
