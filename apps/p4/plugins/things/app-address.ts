// Reading an app view's address (target §21, "App addresses"): an app view declares no route of its own; its piece is
// `open` (none: the app's start, or one workspace id), then the opened workspace's `Pane`'s piece, read by the base
// without the app's code. At most two keyed reads, in order: the opened workspace O's `info.app` first (a guest present
// only in O never holds the app's workspace), the host's workspace only when O decides nothing. The opened id is valid
// only if O's `info.app` names this app's view and this app's workspace, and the app's registry shows O's workspace
// kind and every one between: the inherited-app check, the same full page and in a tab. An invalid id gives a reader
// present in the app's workspace the app's start, anyone else O's own address (or, in a tab, the tab's own view).
// Pure: the base's app route (`app-route.tsx`) gathers the reads and acts on the answer.

import type { Face, Target } from "@earendil-works/p4/v1/web";
import { appOf, type WorkspaceInfo } from "./workspace.ts";

/** One workspace's `Workspace` hold as the reading needs it: loading, denied, or its info. */
export type InfoRead =
	| { readonly kind: "loading" }
	| { readonly kind: "denied" }
	| { readonly kind: "ready"; readonly info: WorkspaceInfo };

/** A workspace's id with its hold: the opened workspace O, the piece's first segment. */
export type OpenedRead = { readonly workspace: string; readonly info: InfoRead };

/** Who shows the app: the page at the address's workspace F, or a host's tab on target workspace X. */
export type AppHost =
	| { readonly kind: "page"; readonly workspace: string }
	| { readonly kind: "tab"; readonly target: string };

/** What the reading takes. */
export type AppAddress = {
	/** The app view's id (the address's `?view=`, or a tab's face). */
	readonly view: string;
	readonly host: AppHost;
	/** The app's piece: `open`, then the opened workspace's piece. */
	readonly piece: readonly string[];
	/** O (the piece's `open`) with its hold; `undefined` exactly when the piece opens nothing. */
	readonly opened: OpenedRead | undefined;
	/** The host's workspace's hold (F, or the tab's X); `undefined` while not held. */
	readonly at: InfoRead | undefined;
	/** The app view a workspace kind declares, if its look is on this page. */
	readonly declares: (kind: string) => string | undefined;
	/** Whether the app's registry shows `kind` and every one of `between` (`undefined`: the registry is loading). */
	readonly shown: (kind: string, between: readonly string[]) => boolean | undefined;
};

/**
 * What the reading answers: loading; hold the host's workspace (O decided nothing: the page reads F next); run the
 * app (at the app's workspace, for `workspace`, the highest workspace the reader is present in from there down to
 * `open`, with what follows `open`); replace the app's piece in place (`[]`: its start at the same app workspace; in a
 * tab on X inheriting the app, `[X]`); replace the page's
 * address (a canonical form, or O's own address); give the tab its target's own view; denied.
 */
export type AppReading =
	| { readonly kind: "loading" }
	| { readonly kind: "hold" }
	| {
			readonly kind: "run";
			readonly appKind: string;
			readonly workspace: string;
			readonly open: string | undefined;
			readonly inner: readonly string[];
	  }
	| { readonly kind: "piece"; readonly piece: readonly string[] }
	| { readonly kind: "address"; readonly target: Target; readonly face: Face; readonly piece: readonly string[] }
	| { readonly kind: "own" }
	| { readonly kind: "denied" };

/** Reads an app view's address (see the file's head). */
export function readAppAddress(address: AppAddress): AppReading {
	const { opened } = address;
	const open = opened?.workspace;
	const inner = address.piece.slice(1);
	const decided = opened === undefined ? undefined : byOpened(address, opened.workspace, inner, opened.info);
	if (decided !== undefined) return decided;
	return address.host.kind === "page"
		? onPage(address, address.host.workspace, open, inner)
		: inTab(address, address.host.target, open);
}

const LOADING = { kind: "loading" } as const;

const HOLD = { kind: "hold" } as const;

const START = { kind: "piece", piece: [] } as const;

const OWN = { kind: "own" } as const;

const DENIED = { kind: "denied" } as const;

const NO_VIEW = { kind: "view", view: undefined } as const;

/**
 * Step 1: O decides when the reader may read it and its `info.app` is this app at the host's app workspace (on the
 * page that is F itself; in a tab, the tab target's app workspace, which the tab's hold tells). `undefined`: O decides
 * nothing.
 */
function byOpened(
	address: AppAddress,
	open: string,
	inner: readonly string[],
	opened: InfoRead,
): AppReading | undefined {
	if (opened.kind === "loading") return LOADING;
	if (opened.kind === "denied") return undefined;
	const app = appOf(opened.info);
	const appWorkspace = appWorkspaceOf(address);
	if (app === null || app.view !== address.view) return undefined;
	if (appWorkspace === LOADING) return LOADING;
	if (app.workspace !== appWorkspace) return undefined;
	const shown = address.shown(opened.info.kind, app.between);
	if (shown === undefined) return LOADING;
	if (shown) return { kind: "run", appKind: app.kind, workspace: app.highest, open, inner };
	return invalid(address, open);
}

/** The app workspace the opened id must name: F on the page; in a tab, the target's own or its inherited app's. */
function appWorkspaceOf(address: AppAddress): string | typeof LOADING | undefined {
	if (address.host.kind === "page") return address.host.workspace;
	if (address.at?.kind !== "ready") return LOADING;
	const { info } = address.at;
	if (address.declares(info.kind) === address.view) return info.id;
	const app = appOf(info);
	return app?.view === address.view ? app.workspace : undefined;
}

/**
 * An invalid opened id: the app's start for a reader present in the app's workspace; otherwise O's own address (the
 * page) or the tab's own view.
 */
function invalid(address: AppAddress, open: string): AppReading {
	if (address.host.kind === "tab") return presentInAppWorkspace(address) ? START : OWN;
	if (address.at === undefined) return HOLD;
	if (address.at.kind === "loading") return LOADING;
	// The app's start for whom is present at F; anyone else (denied there, or holding it inert) the opened one's own.
	if (address.at.kind === "ready" && address.at.info.present) return START;
	return { kind: "address", target: { kind: "workspace", workspace: open }, face: NO_VIEW, piece: [] };
}

/** In a tab on X: whether the reader is present in X's app workspace (X itself, or the highest present is it). */
function presentInAppWorkspace(address: AppAddress): boolean {
	// Held inert there (an anchor on the reader's path): not present, so its start is none of theirs.
	if (address.at?.kind !== "ready" || !address.at.info.present) return false;
	const { info } = address.at;
	const app = appOf(info);
	return address.declares(info.kind) === address.view || app?.highest === app?.workspace;
}

/** Steps 2 to 4 on the page: F must be readable; F declares the app, F inherits it, or V isn't F's view. */
function onPage(
	address: AppAddress,
	workspace: string,
	open: string | undefined,
	inner: readonly string[],
): AppReading {
	const at = address.at;
	if (at === undefined) return HOLD;
	if (at.kind !== "ready") return at.kind === "loading" ? LOADING : DENIED;
	const { info } = at;
	if (address.declares(info.kind) === address.view) {
		// F is an instance's own workspace: the address is taken as it is, its opened id checked (step 1 found it invalid).
		if (open === undefined) return { kind: "run", appKind: info.kind, workspace, open: undefined, inner: [] };
		return invalid(address, open);
	}
	const app = appOf(info);
	if (app?.view === address.view) {
		// F inherits the app: F becomes `open`, the piece follows as F's pane's, an F already in front not repeated.
		const piece = open === workspace ? inner : address.piece;
		return {
			kind: "address",
			target: { kind: "workspace", workspace: app.workspace },
			face: { kind: "view", view: address.view },
			piece: [workspace, ...piece],
		};
	}
	return { kind: "address", target: { kind: "workspace", workspace }, face: NO_VIEW, piece: address.piece };
}

/** In a tab on X: X declares the app (its start), inherits it (the tab opens X), or V isn't X's view. */
function inTab(address: AppAddress, target: string, open: string | undefined): AppReading {
	const at = address.at;
	if (at === undefined || at.kind === "loading") return LOADING;
	if (at.kind === "denied") return DENIED;
	const { info } = at;
	if (address.declares(info.kind) === address.view) {
		if (open === undefined) return { kind: "run", appKind: info.kind, workspace: target, open: undefined, inner: [] };
		return presentInAppWorkspace(address) ? START : OWN;
	}
	if (appOf(info)?.view !== address.view) return OWN;
	// The inherited app chosen in X's tab opens X (written in place when the tab's piece lacks it); an invalid opened id
	// gives X's tab the app's start or X's own view.
	if (open === undefined) return { kind: "piece", piece: [target] };
	return presentInAppWorkspace(address) ? START : OWN;
}
