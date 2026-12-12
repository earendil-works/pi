// The view host a component asks to show another target (target §18, §21): `useViewHost().openTarget(target, face?)`,
// in a face as an address names one (`Face`): none (the host resolves what draws it), a view by id (an opener that
// knows the thing's row names the view the order picks from it, so the address names it), an app, or its Settings face.
// A view never writes the address itself; whoever shows it does: the page navigates to the target's address, an app
// with its own panes opens or focuses one. A host showing its own parts provides its own (`ViewHostProvider`); with none above,
// the page's host answers: one per Chord host, navigating from what the page shows (`PageHostBinding`, a page hold,
// binds it). It goes to the target's full path from Pi: a prefix of the shown path where the target's workspace is on
// it, at once; otherwise the path `Locate` answers for it (one hold for the call, released at once). One open is
// pending at a time: a newer one (one asking the same target in the same way joins it instead, so repeated clicks make
// one read), any move to another screen (Back, Forward, a navigation), and the first departure
// from the history entry it was asked from (Back from a sheet over the same screen: a drawer's pick; a return to that
// entry doesn't revive it) drop it, so a late answer never moves the page. Inside an app a move names the app it goes
// to by the one rule of moves and links (`appOfLink`): a workspace's own Opens with's app (its last path row's), else
// the drawing app (a thing, a person or a group always); a view asked
// names that view unless the move stays in the app; an app asked names itself; a Settings face stays in the app where
// it declares its Settings piece (`AppView.settings`), else it is the base's face, with no app; elsewhere it names the
// face asked, or no choice, which the page host resolves in place. A person or group, which has no Settings face, opens
// naming no choice. Leaving for a workspace's own
// address (`useOpenWorkspace`) is the same resolution naming no choice. An app's link (target §21, "An app's links")
// never reads while it renders: `useAppLinks` answers addresses from rows the caller holds, by the drawing app
// (`linkAddressOf`), and a target known by id alone opens at the person's action, `useOpenAppLink`, the same
// resolution with the link's piece. A target `Locate` denies moves nothing: the
// page shows "Not available" in place until the next move. Named apart from Chord React's `useHost`/`HostProvider`,
// which `/v1/web` exports too and which mean a Chord host (where code runs). Browser only, in the base's page code
// (`/v1/web`): the one copy the page's view and every part share.

import {
	BACKGROUND_CONTEXT,
	type Host,
	type PathRow,
	type RegistryValue,
	reportError,
	until,
	type ViewId,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import {
	type AppChoice,
	type Face,
	navigate,
	type Target,
	targetPath,
	useHost,
	useScreenId,
	useWatch,
} from "@earendil-works/p4/v1/web";
import { createContext, useCallback, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { type AppLinkTo, appOfLink, linkAddressOf } from "./app-order.ts";
import { Apps, DrawingApp, type RegisteredApps } from "./apps.ts";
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

/** Provides a view host to the parts below it (an app's own parts). */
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
 * chrome's own pages). One owner only: `PageHostBinding`, the things layer's page hold.
 */
export function useBindPageHost(page: PageShown): void {
	const host = pageHostOf(useHost());
	const screen = useScreenId();
	useLayoutEffect(() => host.show(shownOf(page, screen)), [host, page, screen]);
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
 * The app drawing the page (`?app=`, or an Opens with on the path naming it, as the page host picked it),
 * `undefined` where none draws: what `Recommended` entries naming an app are read against. A reading of the page host's
 * bound `PageShown`, following it.
 */
export function useDrawingApp(): ViewId | undefined {
	const host = pageHostOf(useHost());
	return useSyncExternalStore(host.subscribe, host.drawingApp);
}

/**
 * Opens a workspace at its own address (a history step): `open(workspace)` (target §18, §20). It names no app or view,
 * so the page resolves it in place (an app Opens with on the path, else the view order); a workspace denied or gone moves nothing and shows "Not available" in place. Inside an app, the app opens what
 * it shows with `useViewHost().openTarget`, which keeps it.
 */
export function useOpenWorkspace(): (workspace: WorkspaceId) => void {
	return pageHostOf(useHost()).openWorkspace;
}

/**
 * Links in the app drawing the page, from rows the caller holds (target §21, "An app's links"): taken once per list,
 * one function while the drawing app and the registered apps stay. Inside an app the drawing app is the one drawing
 * that render (`DrawingApp`), so its first links name it too. It reads nothing: a list of links sends no hold. It
 * answers a link's address (`linkAddressOf`), `undefined` while the apps (for a link without a piece) or a workspace's
 * own Opens with aren't in.
 */
export function useAppLinks(): (to: AppLinkTo) => string | undefined {
	// Inside an app its own choice, in the render it draws; elsewhere (the chrome's parts) the page host's.
	const drawn = useContext(DrawingApp);
	const bound = useDrawingApp();
	// The page's one read of the registry: a list mounted after it answered has the apps in its first render.
	const host = pageHostOf(useHost());
	const apps = useWatch(useSyncExternalStore(host.subscribe, host.apps));
	const from = useMemo(
		(): AppChoice | undefined => drawn ?? (bound === undefined ? undefined : { kind: "app", app: bound }),
		[drawn, bound],
	);
	return useCallback((to: AppLinkTo) => linkAddressOf(to, from, apps), [from, apps]);
}

/**
 * Opens `target`, known by id alone, as an app's link to it would go (target §21, "An app's links"), at the person's
 * action, with the drawing app's `piece`: its path from the shown path where its workspace is on it, else one `Locate`
 * for the call (see the file's head). One function for the page's life; never called while rendering.
 */
export function useOpenAppLink(): (target: Target, piece?: readonly string[]) => void {
	return pageHostOf(useHost()).openLink;
}

/**
 * What the page's host navigates from: the shown path's rows, the page an app draws (none where no app draws: a move
 * from it names the app `appOfLink` answers), and the screen (the history entry's key).
 */
type ShownPage = {
	readonly path: readonly PathRow[];
	readonly app: AppPage | undefined;
	readonly screen: string;
};

/** A page an app draws. */
type AppPage = Extract<PageShown, { readonly kind: "app" }>;

const NOTHING_SHOWN: ShownPage = { path: [], app: undefined, screen: "" };

/** What the page's host navigates from while `page` shows on `screen`. */
function shownOf(page: PageShown, screen: string): ShownPage {
	switch (page.kind) {
		case "app":
			return { path: page.path, app: page, screen };
		case "target":
			return { path: page.path, app: undefined, screen };
		default:
			return { path: [], app: undefined, screen };
	}
}

/**
 * What an open names: the face asked (the app kept where it draws the target), an app's link with the drawing app's
 * piece, or nothing (leaving).
 */
type Opening =
	| { readonly kind: "face"; readonly face: Face }
	| { readonly kind: "link"; readonly piece: readonly string[] }
	| { readonly kind: "leave" };

const LEAVE: Opening = { kind: "leave" };

/** The page's view host: one per Chord host (see the file's head). */
class PageHost implements ViewHost {
	readonly #chord: Host;
	#shown: ShownPage = NOTHING_SHOWN;
	/** The open waiting for its path: what it opens, and its abort. */
	#pending: { readonly target: Target; readonly opening: Opening; readonly stop: AbortController } | undefined;
	/** The screen a denied open showed "Not available" on, until a move to another screen. */
	#refused: string | undefined;
	/** The registered apps, once the page's read of them answered (links read them in their first render). */
	#apps: RegistryValue<RegisteredApps> | undefined;
	readonly #listeners = new Set<() => void>();

	constructor(chord: Host) {
		this.#chord = chord;
		chord.registry(Apps, BACKGROUND_CONTEXT).then(
			(apps) => {
				this.#apps = apps;
				this.#tell();
			},
			// No apps served (none answered in time) or the host closed: links name no app's own then, as with none.
			(error: unknown) => reportError("p4 web: the page's apps weren't read", error, BACKGROUND_CONTEXT),
		);
	}

	/** The registered apps' value, once read (`useSyncExternalStore`). */
	readonly apps = (): RegistryValue<RegisteredApps> | undefined => this.#apps;

	/** Opens `target` in `face` (none: resolved). A property: parts keep it and call it alone. */
	readonly openTarget = (target: Target, face?: Face): void => {
		this.#open(target, { kind: "face", face: face ?? NONE });
	};

	/** Opens `target` as an app's link to it, with the drawing app's `piece`. A property, as `openTarget`. */
	readonly openLink = (target: Target, piece: readonly string[] = NO_PIECE): void => {
		this.#open(target, { kind: "link", piece });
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

	/** Opens `target` as `opening` names, from what shows now; an open of the same waiting joins it. */
	#open(target: Target, opening: Opening): void {
		const waiting = this.#pending;
		if (waiting !== undefined && sameTarget(waiting.target, target) && sameOpening(waiting.opening, opening)) return;
		this.#cancel();
		const shown = this.#shown;
		const at = shown.path.findIndex((row) => row.workspace === target.workspace);
		if (at !== -1) {
			navigate(addressOf(target, shown.path.slice(0, at + 1), opening, shown.app));
			return;
		}
		const stop = new AbortController();
		const pending = { target, opening, stop };
		this.#pending = pending;
		// The first departure from the entry it was asked from drops it for good (a return to that entry doesn't bring
		// it back): a sheet's entry shares its screen, so Back from a sheet moves no screen. A replace in place keeps the
		// entry's key, so an address corrected in place drops nothing.
		const from = currentEntry();
		const left = () => {
			if (currentEntry() !== from && this.#pending === pending) this.#cancel();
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
		this.#pending?.stop.abort();
		this.#pending = undefined;
	}
}

/** The key of the history entry the page is on. */
function currentEntry(): string | undefined {
	return window.navigation.currentEntry?.key;
}

/** `target`'s address at `path` (its rows from Pi) as `opening` names it, from a page `app` draws (if any). */
function addressOf(target: Target, path: readonly PathRow[], opening: Opening, app: AppPage | undefined): string {
	const ids = path.map(({ workspace }) => workspace);
	if (opening.kind === "link") {
		// The path's last row is the target's workspace's own (read for a workspace only); with the page's apps the
		// link's address is always known.
		const to = { target, path: ids, opensWith: path.at(-1)!.opensWith, piece: opening.piece };
		return linkAddressOf(to, app?.choice, app?.apps)!;
	}
	if (opening.kind === "face" && opening.face.kind === "settings") {
		if (target.kind !== "workspace" && target.kind !== "thing") return targetPath(ids, target, NONE);
		// The drawing app shows the Settings face in its own piece where it has one; else the base's face, no app.
		if (app?.app.settings === undefined) return targetPath(ids, target, SETTINGS);
		return targetPath(ids, target, app.choice, app.app.settings);
	}
	return targetPath(ids, target, faceOf(target, path, opening, app));
}

/** What `addressOf` names for anything but a Settings face (see the file's head). */
function faceOf(
	target: Target,
	path: readonly PathRow[],
	opening: Exclude<Opening, { readonly kind: "link" }>,
	drawing: AppPage | undefined,
): Exclude<Face, { readonly kind: "settings" }> {
	if (opening.kind === "leave") return NONE;
	const { face } = opening;
	switch (face.kind) {
		case "settings":
			return NONE;
		case "app":
			return face;
		case "view":
		case "none": {
			if (drawing === undefined) return face;
			// A target that opens with an app opens in it; anything else stays in the app it is opened from.
			const to = appOfLink(drawing.choice, target, path.at(-1)!.opensWith, drawing.apps);
			// A view asked names itself unless the move stays in the app it leaves.
			return face.kind === "view" && to.app !== drawing.app.app ? face : to;
		}
	}
}

/** Whether `a` and `b` name the same target, field by field. */
export function sameTarget(a: Target, b: Target): boolean {
	switch (a.kind) {
		case "workspace":
			return b.kind === "workspace" && a.workspace === b.workspace;
		case "thing":
			return b.kind === "thing" && a.workspace === b.workspace && a.thing === b.thing;
		case "person":
			return b.kind === "person" && a.workspace === b.workspace && a.person === b.person;
		case "group":
			return b.kind === "group" && a.workspace === b.workspace && a.group === b.group;
	}
}

/** Whether `a` and `b` open the same way, field by field. */
function sameOpening(a: Opening, b: Opening): boolean {
	switch (a.kind) {
		case "leave":
			return b.kind === "leave";
		case "link":
			return b.kind === "link" && a.piece.length === b.piece.length && a.piece.every((at, i) => at === b.piece[i]);
		case "face":
			return b.kind === "face" && sameFace(a.face, b.face);
	}
}

/** Whether `a` and `b` are the same face, field by field. */
function sameFace(a: Face, b: Face): boolean {
	switch (a.kind) {
		case "settings":
		case "none":
			return b.kind === a.kind;
		case "app":
			return b.kind === "app" && a.app === b.app;
		case "view":
			return b.kind === "view" && a.view === b.view;
	}
}

const SETTINGS = { kind: "settings" } as const;

const NONE = { kind: "none" } as const;

const NO_PIECE: readonly string[] = [];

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
