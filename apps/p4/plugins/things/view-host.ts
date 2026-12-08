// The view host a component asks to show another target (target §18, §21): `useViewHost().openTarget(target, face?)`,
// in a face as an address names one (`Face`): none (the host resolves what draws it), a view by id (an opener that
// knows the thing's row names the view the order picks from it, so the address names it), an app, or its Settings face.
// A view never writes the address itself; whoever shows it does: the page navigates to the target's address, Super
// Admin opens or focuses a tab. A host showing its own parts provides its own (`ViewHostProvider`); with none above,
// the page's host answers: one per Chord host, navigating from what the page shows (`PageHostBinding`, a page hold,
// binds it). It goes to the target's full path from Pi: a prefix of the shown path where the target's workspace is on
// it, at once; otherwise the path `Locate` answers for it (one hold for the call, released at once). One open is
// pending at a time: a newer one, any move to another screen (Back, Forward, a navigation), and the first departure
// from the history entry it was asked from (Back from a sheet over the same screen: a drawer's pick; a return to that
// entry doesn't revive it) drop it, so a late answer never moves the page. Inside an app it names the app the move goes
// to (`appOfMove`: the app the rows of the target's path below the app's root pick, else the app it leaves); a view
// asked names that view unless the move stays in the app; elsewhere it names the face asked, or no choice, which the
// page host resolves in place. The Settings face never keeps an app, and a person or group, which has none, opens
// naming no choice. Leaving for a workspace's own address (`useOpenWorkspace`) is the same resolution naming no choice.
// A target `Locate` denies moves nothing: the page shows "Not available" in place until the next move. Named apart from
// Chord React's `useHost`/`HostProvider`, which `/v1/web` re-exports and which mean a Chord host (where code runs).
// Browser only: the base bundle carries this file through `/v1/web`, the one copy the page's view and every part share.

import {
	BACKGROUND_CONTEXT,
	type Host,
	type PathRow,
	reportError,
	until,
	type ViewId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	type Face,
	navigate,
	type Target,
	targetPath,
	useHost,
	useRegistry,
	useScreenId,
} from "@earendil-works/p4/v1/web";
import { createContext, useContext, useLayoutEffect, useSyncExternalStore } from "react";
import { appOfMove } from "./app-order.ts";
import { Apps, type RegisteredApp, type RegisteredApps } from "./apps.ts";
import { Locate, NOT_ASKED } from "./locate.ts";
import type { PageShown } from "./page-view.ts";
import { locateOf } from "./path-rows.ts";

/** What a view host does for the parts it shows: show another target, in a face. */
export type ViewHost = {
	/**
	 * Shows `target` where this host shows targets, in `face`: none (the default: the host resolves what draws it), the
	 * view of an id, an app, or its Settings face.
	 */
	openTarget(target: Target, face?: Face): void;
};

const ViewHostContext = createContext<ViewHost | undefined>(undefined);

/** Provides a view host to the parts below it (Super Admin's tabs, an app's own parts). */
export const ViewHostProvider = ViewHostContext.Provider;

/** The nearest view host: a provider's above, else the page's own. */
export function useViewHost(): ViewHost {
	const provided = useContext(ViewHostContext);
	// Both read on every render, for the hooks' order; the page's host is made once per Chord host.
	const page = pageHostOf(useHost());
	return provided ?? page;
}

/**
 * Binds the page's view host to `page`, what the page shows on this screen, whatever it is (an app, a target, the
 * chrome's own pages). One owner only: `PageHostBinding`, the things plugin's page hold.
 */
export function useBindPageHost(page: PageShown): void {
	const host = pageHostOf(useHost());
	const screen = useScreenId();
	const apps = useRegistry(Apps);
	useLayoutEffect(() => host.show(shownOf(page, apps, screen)), [host, page, apps, screen]);
	useLayoutEffect(() => () => host.show(NOTHING_SHOWN), [host]);
}

/**
 * Whether a target the page's view host found denied shows "Not available" in place now: from the refusal until the
 * next move to another screen, so Back or Forward to its entry later shows the page again. A reading: any number of
 * callers (`usePageView`'s) follow the host's one refusal.
 */
export function usePageRefused(): boolean {
	const host = pageHostOf(useHost());
	const screen = useScreenId();
	return useSyncExternalStore(host.subscribe, host.refusedOn) === screen;
}

/**
 * The app drawing the page (`?app=`, or an Opens with on the path naming it, as the page host picked it), `undefined`
 * where none draws: what `Recommended` entries naming an app are read against. A reading of
 * the page host's bound `PageShown`, following it.
 */
export function useDrawingApp(): ViewId | undefined {
	const host = pageHostOf(useHost());
	return useSyncExternalStore(host.subscribe, host.drawingApp);
}

/**
 * Opens a workspace at its own address (a history step): `open(workspace)` (target §18, §20). It names no app or view,
 * so the page resolves it in place (an app Opens with on the path, else the view order), as Super Admin's Go to
 * does; a workspace denied or gone moves nothing and shows "Not available" in place. Inside an app, the app opens what
 * it shows with `useViewHost().openTarget`, which keeps it.
 */
export function useOpenWorkspace(): (workspace: WorkspaceId) => void {
	return pageHostOf(useHost()).openWorkspace;
}

/**
 * What the page's host navigates from: the shown path's rows, the app drawing the page with the registered apps a move
 * from it picks among (none where no app draws), and the screen (the history entry's key).
 */
type ShownPage = {
	readonly path: readonly PathRow[];
	readonly app: Drawing | undefined;
	readonly screen: string;
};

/** The app drawing the page, its root (`AppProps.root`) and the registered apps (see `ShownPage`). */
type Drawing = { readonly app: RegisteredApp; readonly root: WorkspaceId | null; readonly apps: RegisteredApps };

const NOTHING_SHOWN: ShownPage = { path: [], app: undefined, screen: "" };

/** What the page's host navigates from while `page` shows on `screen`, `apps` registered. */
function shownOf(page: PageShown, apps: RegisteredApps | undefined, screen: string): ShownPage {
	switch (page.kind) {
		case "app":
			// The page picked the app from the registry: it is in by now.
			return {
				path: page.path,
				app: apps === undefined ? undefined : { app: page.app, root: page.root, apps },
				screen,
			};
		case "target":
			return { path: page.path, app: undefined, screen };
		default:
			return { path: [], app: undefined, screen };
	}
}

/** What an open names: the face asked (the app kept where it draws the target), or nothing (leaving). */
type Opening = { readonly kind: "face"; readonly face: Face } | { readonly kind: "leave" };

const LEAVE: Opening = { kind: "leave" };

/** The page's view host: one per Chord host (see the file's head). */
class PageHost implements ViewHost {
	readonly #chord: Host;
	#shown: ShownPage = NOTHING_SHOWN;
	#pending: AbortController | undefined;
	/** The screen a denied open showed "Not available" on, until a move to another screen. */
	#refused: string | undefined;
	readonly #listeners = new Set<() => void>();

	constructor(chord: Host) {
		this.#chord = chord;
	}

	/** Opens `target` in `face` (none: resolved). A property: parts keep it and call it alone. */
	readonly openTarget = (target: Target, face?: Face): void => {
		this.#open(target, { kind: "face", face: face ?? NONE });
	};

	/** Leaves for `workspace`'s own address, naming no choice. */
	readonly openWorkspace = (workspace: WorkspaceId): void => {
		this.#open({ kind: "workspace", workspace }, LEAVE);
	};

	/**
	 * Navigates from `shown` from now on; a move to another screen drops a pending open and ends a refusal; a change of
	 * the app drawing tells the readers.
	 */
	show(shown: ShownPage): void {
		if (shown.screen !== this.#shown.screen) this.#cancel();
		const drew = this.#shown.app;
		this.#shown = shown;
		if (this.#refused !== undefined && this.#refused !== shown.screen) this.#refuse(undefined);
		else if (drew?.app.app !== shown.app?.app.app) this.#tell();
	}

	/** The app drawing the page, if any. */
	readonly drawingApp = (): ViewId | undefined => this.#shown.app?.app.app;

	/** Subscribes `changed` to the refusal's and the drawing app's changes (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};

	/** The screen a refusal shows on, if any. */
	readonly refusedOn = (): string | undefined => this.#refused;

	/** Opens `target` as `opening` names, from what shows now. */
	#open(target: Target, opening: Opening): void {
		this.#cancel();
		const shown = this.#shown;
		const at = shown.path.findIndex((row) => row.workspace === target.workspace);
		if (at !== -1) {
			navigate(addressOf(target, shown.path.slice(0, at + 1), opening, shown.app));
			return;
		}
		const stop = new AbortController();
		this.#pending = stop;
		// The first departure from the entry it was asked from drops it for good (a return to that entry doesn't bring
		// it back): a sheet's entry shares its screen, so Back from a sheet moves no screen. A replace in place keeps the
		// entry's key, so an address corrected in place drops nothing.
		const from = currentEntry();
		const left = () => {
			if (currentEntry() !== from && this.#pending === stop) this.#cancel();
		};
		window.navigation.addEventListener("currententrychange", left, { signal: stop.signal });
		pathOf(this.#chord, target, stop.signal).then(
			(path) => {
				if (stop.signal.aborted) return;
				this.#pending = undefined;
				// Answered: the listener goes with the open.
				stop.abort();
				if (path === undefined) this.#refuse(shown.screen);
				else navigate(addressOf(target, path, opening, shown.app));
			},
			(error: unknown) => {
				if (stop.signal.aborted) return;
				this.#pending = undefined;
				stop.abort();
				reportError("p4 web: a target's path wasn't found", error, BACKGROUND_CONTEXT);
			},
		);
	}

	/** Shows a refusal on `screen` (none: ends it) and tells the readers. */
	#refuse(screen: string | undefined): void {
		this.#refused = screen;
		this.#tell();
	}

	/** Tells the readers something they read changed. */
	#tell(): void {
		for (const changed of this.#listeners) changed();
	}

	/** Drops the pending open: its hold released, its answer ignored. */
	#cancel(): void {
		this.#pending?.abort();
		this.#pending = undefined;
	}
}

/** The key of the history entry the page is on. */
function currentEntry(): string | undefined {
	return window.navigation.currentEntry?.key;
}

/** `target`'s address at `path` (its rows from Pi) as `opening` names it, from a page `app` draws (if any). */
function addressOf(target: Target, path: readonly PathRow[], opening: Opening, app: Drawing | undefined): string {
	return targetPath(
		path.map(({ workspace }) => workspace),
		target,
		faceOf(target, path, opening, app),
	);
}

/** What `addressOf` names (see the file's head). */
function faceOf(target: Target, path: readonly PathRow[], opening: Opening, drawing: Drawing | undefined): Face {
	if (opening.kind === "leave") return NONE;
	const { face } = opening;
	switch (face.kind) {
		case "settings":
			return target.kind === "workspace" || target.kind === "thing" ? SETTINGS : NONE;
		case "app":
			return face;
		case "view":
		case "none": {
			if (drawing === undefined) return face;
			const to = appOfMove(drawing.app, drawing.root, path, drawing.apps);
			// A view asked names itself unless the move stays in the app it leaves.
			return face.kind === "view" && to !== drawing.app ? face : { kind: "app", app: to.app };
		}
	}
}

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

/** Each Chord host's page host. */
const hosts = new WeakMap<Host, PageHost>();

/** `chord`'s page host, made at its first use. */
function pageHostOf(chord: Host): PageHost {
	let host = hosts.get(chord);
	if (host === undefined) {
		host = new PageHost(chord);
		hosts.set(chord, host);
	}
	return host;
}

/**
 * The path rows from Pi down to `target`'s workspace, as `Locate` answers them for this reader (one hold, released
 * once answered or dropped); `undefined` where it is denied.
 */
async function pathOf(chord: Host, target: Target, signal: AbortSignal): Promise<readonly PathRow[] | undefined> {
	const { thing = NOT_ASKED.thing, person = NOT_ASKED.person, group = NOT_ASKED.group, workspace } = locateOf(target);
	const ref = chord.hold(Locate, { workspace, thing, person, group, under: NOT_ASKED.under }, BACKGROUND_CONTEXT);
	try {
		// A transient failure retries and a waiting one is woken: both still load; a denial or an end answers.
		const state = await until(
			ref.state,
			(state) =>
				state.kind === "live" ||
				state.kind === "ended" ||
				(state.kind === "failed" && state.cause.kind !== "transient" && state.cause.kind !== "waiting"),
			withAbortSignal(signal, BACKGROUND_CONTEXT),
		);
		if (state.kind !== "live") return undefined;
		const located = ref.located.value;
		return located.kind === "ready" ? located.path : undefined;
	} finally {
		ref.release();
	}
}
