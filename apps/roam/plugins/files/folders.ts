// A folder's entries as a pane or a picker shows them (`useListings`): one `FolderListing` held per folder shown, its
// hidden entries left out unless the person shows them (`ShowHidden`, one choice for every listing on the page; a
// change holds each folder anew, which the server reads again). More widens the list's window, no read. A failed read
// is never an empty folder.

import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { type Hold, type PlainAccess, useHeldEach, usePageSlot, useScreenId } from "@earendil-works/pi-roam/v1/web";
import { createContext, useContext, useMemo, useState } from "react";
import { type FolderEntry, FolderListing } from "./contract.ts";
import { FilesPane } from "./contract.web.ts";
import { useFailureText } from "./failure-text.ts";
import { ShowHidden } from "./hidden-files.tsx";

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
 * Folders `paths` of machine `machine` from `workspace` as this screen lists them (a Files pane's own, `PaneScreen`,
 * else the history entry's; only their folders with `folders`; hidden entries as the person's `ShowHidden` says), in
 * order: one array while every listing is the same.
 */
export function useListings(
	workspace: WorkspaceId,
	machine: MachineId,
	paths: readonly string[],
	folders: boolean,
): readonly Shown[] {
	const entry = useScreenId();
	const at = useContext(PaneScreen) ?? entry;
	const failureText = useFailureText();
	const [hidden] = usePageSlot(ShowHidden);
	const params = useMemo(
		() => paths.map((path) => ({ workspace, machine, path, folders, hidden, screen: at })),
		[workspace, machine, paths, folders, hidden, at],
	);
	const listings = useHeldEach(FolderListing, params, READ);
	return useMemo(
		() => paths.map((path, at) => ({ path, view: viewOf(listings[at] ?? LOADING, failureText) })),
		[paths, listings, failureText],
	);
}

/**
 * The screen a Files pane lists its folders as, its own for its life (`usePaneScreen`), the same across the page's
 * history steps: a history entry's would change at every step elsewhere in the session's area (a tab shown in another
 * group is one), and every listing the pane shows would be held anew, read again and drawn from loading. None outside
 * a pane (a picker): the history entry's.
 */
export const PaneScreen = createContext<string | undefined>(undefined);

/**
 * A Files pane's own screen, made once as it mounts from the history entry it mounts in (one per document and mount,
 * so two panes elsewhere don't share a list's window).
 */
export function usePaneScreen(): string {
	const entry = useScreenId();
	const [screen] = useState(() => `${FilesPane.part}:${entry}`);
	return screen;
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
