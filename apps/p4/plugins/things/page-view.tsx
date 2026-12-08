// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of what `usePageView()` decided
// (target §21). An app gets its `AppProps` (how the address names it, its root, the path rows, the focus, its route
// over the piece); a target its
// view with its piece, or the Settings face; a denied target, and an address naming another path than its real one,
// the neutral "Not available". Each piece's changes become the page's history: a push is a new entry (`navigate`), a
// replace corrects the current one (`redirect`), always at the same path with the app (as the address names it,
// `?app=` or `?pick=`) or the view pinned. A target
// the page's view host found denied comes as `denied` too (`usePageView` binds the host to what shows). While the next
// address loads, the app shown last stays drawn as it was (the same component, so its frame and its state are kept: a
// move inside an app doesn't blank or rebuild it); nothing of the next address shows before it is decided. A target an
// app shows that turns unreadable at the address it drew (its target, path, app and piece: archived while shown) stays
// in the app, which shows it "Not available" itself (target §21), and comes back there once it is readable again.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	homePath,
	navigate,
	type OnPiece,
	type Route,
	redirect,
	type Target,
	targetPath,
	useRegistry,
	useRoute,
} from "@earendil-works/p4/v1/web";
import { useCallback, useMemo, useRef } from "react";
import { appNamed } from "./app-order.ts";
import { Apps } from "./apps.ts";
import { Settings } from "./contract.web.ts";
import { useHostedRoute } from "./hosted-route.ts";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";
import type { PageShown } from "./page-view.ts";

/** What `usePageView()` decided (see the file's head). */
export function PageViewPart({ page }: { readonly page: PageShown }) {
	// The app page shown last, kept while the next address loads; another page ends it. Written in the render: it only
	// ever holds a page that was decided, so a render React drops leaves a valid one.
	const kept = useRef<AppPage | undefined>(undefined);
	const apps = useRegistry(Apps);
	const route = useRoute();
	// Denied at the address the kept app shows (not an open the view host found denied): the app stays.
	const inApp = page.kind === "denied" && !page.refused && kept.current !== undefined && shows(kept.current, route);
	if (page.kind === "app") kept.current = page;
	else if (page.kind !== "loading" && !inApp) kept.current = undefined;
	// An app gone from the registry (its plugin removed) isn't kept: it draws nothing of a plugin no longer there.
	const still = kept.current !== undefined && apps?.byId.get(kept.current.app.app)?.value === kept.current.app;
	switch (page.kind) {
		case "loading":
			return still ? <App page={kept.current!} /> : null;
		case "me":
		case "unknown":
		case "nothing":
			return null;
		case "denied":
			return inApp && still ? <App page={kept.current!} /> : <NotAvailable />;
		case "app":
			return <App page={page} />;
		case "target":
			return <Shown page={page} />;
	}
}

/**
 * Whether `route` is the address `page` was drawn at: its target at its path, drawn by its app as the address named it
 * with its piece (the target's Settings face, another app or view, or the app named the other way is another address).
 */
function shows(page: AppPage, route: Route): boolean {
	if (route.kind !== "target" || page.target === undefined || !sameTarget(page.target, route.target)) return false;
	const choice = appNamed(route.face);
	if (choice?.kind !== page.choice.kind || choice.app !== page.app.app) return false;
	return (
		sameIds(
			page.path.map((row) => row.workspace),
			route.path,
		) && sameIds(page.piece, route.piece)
	);
}

/** Whether `a` and `b` hold the same ids in the same order. */
function sameIds(a: readonly string[], b: readonly string[]): boolean {
	return a.length === b.length && a.every((id, i) => id === b[i]);
}

/** Whether `a` and `b` name the same target, field by field. */
function sameTarget(a: Target, b: Target): boolean {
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

/** A page an app draws. */
type AppPage = Extract<PageShown, { readonly kind: "app" }>;

/** The app drawing the main area, its changes at the same path (or home) with it pinned as the address names it. */
function App({ page }: { readonly page: AppPage }) {
	const { app, choice, target, path } = page;
	const ids = useMemo(() => path.map(({ workspace }) => workspace), [path]);
	const onPiece = useCallback<OnPiece>(
		(next, how) => step(target === undefined ? homePath(next, choice) : at(ids, target, choice, next), how),
		[ids, target, choice],
	);
	const route = useHostedRoute(app.route, page.piece, onPiece);
	return <app.View choice={choice} focus={page.focus} path={path} root={page.root} route={route} />;
}

/** `target`'s address at path `ids` drawn by the app `choice` names, with `piece`. */
function at(ids: readonly WorkspaceId[], target: Target, choice: AppChoice, piece: readonly string[]): string {
	return targetPath(ids, target, choice, piece);
}

/** A target's content with no app, its changes at the target's address in its face. */
function Shown({ page }: { readonly page: Extract<PageShown, { readonly kind: "target" }> }) {
	const { target, face, content, path } = page;
	const view = face.kind === "view" ? face.view : undefined;
	const ids = useMemo(() => path.map(({ workspace }) => workspace), [path]);
	const onPiece = useCallback<OnPiece>(
		(piece, how) => step(targetPath(ids, target, view === undefined ? NONE : { kind: "view", view }, piece), how),
		[ids, target, view],
	);
	switch (content.kind) {
		case "view":
			return <HostedShown target={target} shown={content.shown} piece={content.piece} onPiece={onPiece} />;
		case "settings":
			// The chrome's title row names the target above it: a thing's face draws no head of its own.
			if (target.kind === "thing") return <Settings target={target} titled="host" />;
			return target.kind === "workspace" ? <Settings target={target} /> : null;
		case "none":
			return <NoView />;
	}
}

const NONE = { kind: "none" } as const;

/** One history step to `path`: a new entry, or the current one corrected. */
function step(path: string, how: "push" | "replace"): void {
	if (how === "push") navigate(path);
	else redirect(path);
}
