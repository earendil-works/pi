// Links and moves to a target (target §18, §21): `useLinks()` answers `href(target, to?)`, a link's address, and
// `open(target, to?)`, a move, both by the target's ids alone and a `Destination` (`destination.ts`). An `href` reads
// nothing: it is the target's arrival address (`/at/w/<ws>…`) naming what the link asks, made in the app drawing the
// page (`useDrawingApp`), under the host's link base; the page resolves it on arrival by the target's own `Locate`
// and replaces it with the full address (`page-view.ts`), so a list of fifty links sends no hold. `open` asks the
// nearest view host: a host showing targets in its own parts (an app's panes) provides one (`ViewHostProvider`),
// else the page's host moves the page: to the full address at once where the target's workspace is on the path the
// page shows (no read: the same rule the arrival applies, `arrivalOf`), else to the arrival address. A target denied
// there shows "Not available" at that address, a history entry Back leaves. `replace` is `open` in place of the
// current entry (an app correcting an arriving address into its own form, which a push would leave as a wrong Back
// step). The page's host is one per Chord host, bound to what the page still draws (`PageHostBinding`, a page hold),
// which also tells the app drawing the page. Named apart from Chord React's `useHost`/`HostProvider`, which `/v1/web`
// exports too and which mean a Chord host (where code runs). Browser only, in the base's page code (`/v1/web`): the one
// copy the page's view and every part share.

import type { PathRow, ViewId } from "@earendil-works/p4/v1";
import { navigate, redirect, type Target, useHost, useLinkHref, useRegistry } from "@earendil-works/p4/v1/web";
import { createContext, useContext, useLayoutEffect, useMemo, useSyncExternalStore } from "react";
import { atPath, type RouteOf, targetPath } from "../api/v1/web/route.ts";
import { arrivalOf } from "./app-order.ts";
import { Apps, DrawingApp, type RegisteredApps } from "./apps.ts";
import { arrivalAt, type Destination } from "./destination.ts";
import type { PageShown } from "./page-view.ts";

/** Links and moves to a target (see the file's head). */
export type Links = {
	/** A link's `href` to `target` going to `to` (left out: its own app, else the drawing app); reads nothing. */
	href(target: Target, to?: Destination): string;
	/** Moves to `target` going to `to`, through the nearest view host (never while rendering): a history step. */
	open(target: Target, to?: Destination): void;
	/**
	 * `open` in place of the current entry, no history step (an app correcting an arriving address into its own form):
	 * the nearest view host's `replace`, else its `open`; the page's host by the same rule as `open`.
	 */
	replace(target: Target, to?: Destination): void;
};

/** What a view host does for the parts it shows: shows another target there, going to `to`. */
export type ViewHost = {
	/** Shows `target` where this host shows targets, going to `to` (left out: as the host resolves it). */
	open(target: Target, to?: Destination): void;
	/** `open` in place of what shows, where the host keeps a history of its own; without, `open` serves. */
	replace?(target: Target, to?: Destination): void;
};

const ViewHostContext = createContext<ViewHost | undefined>(undefined);

/** Provides a view host to the parts below it (a host showing targets in its own parts: an app's panes). */
export const ViewHostProvider = ViewHostContext.Provider;

/**
 * Links and moves from where the component is drawn (see the file's head): one object while the drawing app, the link
 * base and the nearest view host stay.
 */
export function useLinks(): Links {
	const provided = useContext(ViewHostContext);
	const page = pageHostOf(useHost());
	const drawing = useDrawingApp();
	const based = useLinkHref();
	return useMemo(
		() => ({
			href: (target: Target, to?: Destination) => based(atPath(arrivalAt(target, to, drawing))),
			open: (target: Target, to?: Destination) =>
				provided === undefined ? page.open(arrivalAt(target, to, drawing)) : provided.open(target, to),
			replace: (target: Target, to?: Destination) =>
				provided === undefined
					? page.replace(arrivalAt(target, to, drawing))
					: (provided.replace ?? provided.open)(target, to),
		}),
		[provided, page, drawing, based],
	);
}

/**
 * Binds the page's view host to `page`, what the page still draws on this screen, whatever it is (an app, a target, the
 * chrome's own pages). One owner only: `PageHostBinding`, the things layer's page hold.
 */
export function useBindPageHost(page: PageShown): void {
	const host = pageHostOf(useHost());
	const apps = useRegistry(Apps);
	useLayoutEffect(() => host.show(shownOf(page, apps)), [host, page, apps]);
	useLayoutEffect(() => () => host.show(NOTHING_SHOWN), [host]);
}

/**
 * The app drawing the page (`?app=`, or an Opens with on the path naming it, as the page host picked it),
 * `undefined` where none draws: what `Recommended` entries naming an app are read against, and what links name. Inside
 * the app, its own id in the render it draws (`DrawingApp`); elsewhere (the chrome's parts) a reading of the page
 * host's bound page, following it.
 */
export function useDrawingApp(): ViewId | undefined {
	const drawn = useContext(DrawingApp);
	const host = pageHostOf(useHost());
	const bound = useSyncExternalStore(host.subscribe, host.drawingApp);
	return drawn ?? bound;
}

/**
 * What the page's host moves from: the path rows the page still draws, the app drawing it (none: no app), and the
 * registered apps (`undefined` while they load: every move goes by the arrival address then).
 */
type ShownPage = {
	readonly path: readonly PathRow[];
	readonly app: ViewId | undefined;
	readonly apps: RegisteredApps | undefined;
};

const NOTHING_SHOWN: ShownPage = { path: [], app: undefined, apps: undefined };

/**
 * What the page's host moves from while `page` shows, among `apps` (an app's page: the apps it was picked from, which
 * hold it, whatever this reading of the registry has caught up with).
 */
function shownOf(page: PageShown, apps: RegisteredApps | undefined): ShownPage {
	switch (page.kind) {
		case "app":
			return { path: page.path, app: page.app.app, apps: page.apps };
		case "target":
			return { path: page.path, app: undefined, apps };
		default:
			return { path: [], app: undefined, apps };
	}
}

/** The page's view host: one per Chord host (see the file's head). */
class PageHost {
	#shown: ShownPage = NOTHING_SHOWN;
	readonly #listeners = new Set<() => void>();

	/** Moves the page to the arrival `at` names, a history step (see `#move`). A property: `useLinks` keeps it. */
	readonly open = (at: RouteOf<"at">): void => this.#move(at, navigate);

	/** `open` in place of the current entry, no history step. A property, as `open`. */
	readonly replace = (at: RouteOf<"at">): void => this.#move(at, redirect);

	/**
	 * Moves the page by `step` (a push or a replace) to the arrival `at` names: its full address at once where its
	 * target's workspace is on the shown path (no read) and the apps it names are among the shown page's, else the
	 * arrival address, which the page resolves in place with the live registry (an app the shown page's apps don't
	 * hold yet, as a link drawn in the very commit of its app's first render may name: its Settings piece would be
	 * missed).
	 */
	#move(at: RouteOf<"at">, step: (path: string) => void): void {
		const { path, apps } = this.#shown;
		const end = path.findIndex((row) => row.workspace === at.target.workspace);
		const named = [at.from, at.face.kind === "app" ? at.face.app : undefined];
		if (end === -1 || apps === undefined || named.some((app) => app !== undefined && !apps.byId.has(app))) {
			step(atPath(at));
			return;
		}
		const route = arrivalOf(at, path.slice(0, end + 1), apps);
		step(targetPath(route.path, route.target, route.face, route.piece));
	}

	/** Moves from `shown` from now on; a change of the app drawing tells the readers. */
	show(shown: ShownPage): void {
		const drew = this.#shown.app;
		this.#shown = shown;
		if (drew !== shown.app) for (const changed of this.#listeners) changed();
	}

	/** The app drawing the page, if any. */
	readonly drawingApp = (): ViewId | undefined => this.#shown.app;

	/** Subscribes `changed` to the drawing app's changes (`useSyncExternalStore`). */
	readonly subscribe = (changed: () => void): (() => void) => {
		this.#listeners.add(changed);
		return () => this.#listeners.delete(changed);
	};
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

/** Each Chord host's page host. */
const hosts = new WeakMap<object, PageHost>();

/** `chord`'s page host, made at its first use. */
function pageHostOf(chord: object): PageHost {
	let host = hosts.get(chord);
	if (host === undefined) {
		host = new PageHost();
		hosts.set(chord, host);
	}
	return host;
}
