// A machine's folders on the page, for the folder picker's Browse… (`location-sheet.tsx`): one folder's listing through
// the held `Folders { workspace, machine }` (one reference per page, `useHeld`), read once the reference is live and
// again for another path or a retry, its later pages appended at `more`. A listing answered for a path or a retry that
// is no longer the current one is dropped; a call that fails (the machine's connection, an I/O error) is shown as such,
// with a retry.

import {
	BACKGROUND_CONTEXT,
	type FolderPage,
	type FolderPath,
	Folders,
	type MachineId,
	type Reference,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { useHeld, useLive } from "@earendil-works/p4/v1/web";
import { useEffect, useState } from "react";

/** A folder's listing as the picker shows it. */
export type Listing =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly page: Extract<FolderPage, { readonly kind: "failed" }> }
	| { readonly kind: "unreachable" }
	| {
			readonly kind: "listed";
			readonly path: FolderPath;
			readonly parent: FolderPath | null;
			readonly home: FolderPath;
			readonly folders: readonly string[];
			/** Loads the next page (none: the end); a failed one leaves the listing as it is. */
			readonly more: (() => void) | undefined;
	  };

/** A listing read for `path`, with its pages so far. */
type Read = {
	readonly path: string;
	readonly attempt: number;
	readonly listing: Listing;
};

/** The folders at `path` on `machine` as the caller in `workspace` may browse them (see the file's head), and `retry`. */
export function useFolderListing(
	workspace: WorkspaceId,
	machine: MachineId,
	path: string,
): { readonly listing: Listing; readonly retry: () => void } {
	const folders = useLive(useHeld(Folders, { workspace, machine }));
	const [attempt, setAttempt] = useState(0);
	const [read, setRead] = useState<Read | undefined>(undefined);
	useEffect(() => {
		if (folders === undefined) return;
		const abort = new AbortController();
		const context = withAbortSignal(abort.signal, BACKGROUND_CONTEXT);
		const answer = (listing: Listing) => {
			if (!abort.signal.aborted) setRead({ path, attempt, listing });
		};
		folders.list({ path }, context).then(
			(page) => answer(listed(folders, page, answer)),
			() => answer(UNREACHABLE),
		);
		return () => abort.abort();
	}, [folders, path, attempt]);
	const current = read !== undefined && read.path === path && read.attempt === attempt ? read.listing : LOADING;
	return { listing: current, retry: () => setAttempt((n) => n + 1) };
}

const LOADING: Listing = { kind: "loading" };
const UNREACHABLE: Listing = { kind: "unreachable" };

/** `page` as a listing, its `more` reading the next page from `folders` and handing the grown listing to `answer`. */
function listed(folders: Reference<typeof Folders>, page: FolderPage, answer: (listing: Listing) => void): Listing {
	if (page.kind === "failed") return { kind: "failed", page };
	const { path, parent, home, folders: names, next } = page;
	const more =
		next === null
			? undefined
			: () =>
					void folders.list({ path, after: next }, BACKGROUND_CONTEXT).then(
						(after) =>
							answer(
								after.kind === "listed"
									? listed(folders, { ...after, folders: [...names, ...after.folders] }, answer)
									: listed(folders, page, answer),
							),
						() => answer(listed(folders, page, answer)),
					);
	return { kind: "listed", path, parent, home, folders: names, more };
}
