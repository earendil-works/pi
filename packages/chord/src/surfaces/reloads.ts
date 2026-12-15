// A client host's reloads as page state (decision "Retired generations collected after a client reload"): a revision
// that moves when the client starts applying new plugin scripts and again once the host's reload resolved, and whether
// an apply is under way. What the UI keeps of a retired generation (a reader's previous snapshot, a lingering held
// reference) is let go against it: `chord/react`'s readers settle a value they committed during an apply or first
// after it, an app's held references drain at each move. Read and followed by anyone, moved only by the client.

import type { Principal } from "../data/index.ts";
import type { Host } from "../host/index.ts";
import { type PageState, pageState } from "./page-state.ts";

/**
 * Where a client host's reloads stand: `revision` moves (by one) when an apply starts and again when it ends;
 * `applying` holds in between.
 */
export type ReloadState = { readonly revision: number; readonly applying: boolean };

/** The page state key of a host's reloads. */
const RELOADS = "chord.reloads";

/** No apply yet. */
const NONE: ReloadState = { revision: 0, applying: false };

/** `host`'s reloads (see `ReloadState`), kept as its page state: read and subscribe; only the client sets it. */
export function reloadState<P extends Principal>(host: Host<P>): PageState<ReloadState> {
	return pageState<ReloadState, P>(host, RELOADS, NONE);
}

/**
 * Runs `apply` (a reload of `host`'s plugins) inside an apply: the revision moves before it and once it settled. One at
 * a time: the client's updates apply one after another.
 */
export async function applying<T, P extends Principal>(host: Host<P>, apply: () => Promise<T>): Promise<T> {
	const state = reloadState(host);
	state.set({ revision: state.read().revision + 1, applying: true });
	try {
		return await apply();
	} finally {
		state.set({ revision: state.read().revision + 1, applying: false });
	}
}
