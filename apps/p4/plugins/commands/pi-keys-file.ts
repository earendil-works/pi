// How the Pi's `keybindings.json` stands, on the page, for its owners only (target §21, "Commands and keys"): its path
// and its status (`PiKeysFile`: missing, read with the entries skipped, or broken with whether the last good file's
// changes are in effect), which the keys editor shows them. Nobody else holds it: for them it is nothing to show.

import { useHeld, useMe } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type FileStatus, PiKeysFile } from "./own.ts";

/** The file as an owner sees it; `none` for anyone else, while it loads, or where it can't be had. */
export type PiKeysFileShown =
	| { readonly kind: "none" }
	| { readonly kind: "file"; readonly path: string; readonly status: FileStatus };

/** The Pi's file for an owner (see the file's head); one object while it stays. */
export function usePiKeysFile(): PiKeysFileShown {
	const me = useMe();
	const owner = me?.kind === "person" && me.owner;
	const hold = useHeld(PiKeysFile, owner ? {} : undefined, READ);
	const path = hold.kind === "ready" ? hold.held.data.path : undefined;
	const status = hold.kind === "ready" ? hold.held.data.status : undefined;
	return useMemo(
		() => (path === undefined || status === undefined ? NONE : { kind: "file", path, status }),
		[path, status],
	);
}

const READ = ["path", "status"] as const;

const NONE: PiKeysFileShown = { kind: "none" };
