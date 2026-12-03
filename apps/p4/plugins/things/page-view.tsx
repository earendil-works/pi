// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of what `usePageView()` decided
// (target §21). An app gets its `AppProps` (its root, the path rows, the focus, its route over the piece); a target its
// view with its piece, or the Settings face; a denied target, and an address naming another path than its real one,
// the neutral "Not available". Each piece's changes become the page's history: a push is a new entry (`navigate`), a
// replace corrects the current one (`redirect`), always at the same path with the app's or view's id pinned. A target
// the page's view host found denied comes as `denied` too (`usePageView` binds the host to what shows).

import { homePath, navigate, type OnPiece, redirect, type Target, targetPath } from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import type { RegisteredApp } from "./apps.ts";
import { Settings } from "./contract.web.ts";
import { useHostedRoute } from "./hosted-route.ts";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";
import type { PageShown } from "./page-view.ts";

/** What `usePageView()` decided (see the file's head). */
export function PageViewPart({ page }: { readonly page: PageShown }) {
	switch (page.kind) {
		case "me":
		case "unknown":
		case "loading":
		case "nothing":
			return null;
		case "denied":
			return <NotAvailable />;
		case "app":
			return <App page={page} />;
		case "target":
			return <Shown page={page} />;
	}
}

/** The app drawing the main area, its changes at the same path (or home) with its id pinned. */
function App({ page }: { readonly page: Extract<PageShown, { readonly kind: "app" }> }) {
	const { app, target, path } = page;
	const ids = useMemo(() => path.map(({ id }) => id), [path]);
	const onPiece = useCallback<OnPiece>(
		(next, how) => step(target === undefined ? homePath(next, app.app) : at(ids, target, app, next), how),
		[ids, target, app],
	);
	const route = useHostedRoute(app.route, page.piece, onPiece);
	return <app.View focus={page.focus} path={path} root={page.root} route={route} />;
}

/** `target`'s address at path `ids` drawn by `app`, with `piece`. */
function at(ids: readonly string[], target: Target, app: RegisteredApp, piece: readonly string[]): string {
	return targetPath(ids, target, { kind: "app", app: app.app }, piece);
}

/** A target's content with no app, its changes at the target's address in its face. */
function Shown({ page }: { readonly page: Extract<PageShown, { readonly kind: "target" }> }) {
	const { target, face, content, path } = page;
	const view = face.kind === "view" ? face.view : undefined;
	const ids = useMemo(() => path.map(({ id }) => id), [path]);
	const onPiece = useCallback<OnPiece>(
		(piece, how) => step(targetPath(ids, target, view === undefined ? NONE : { kind: "view", view }, piece), how),
		[ids, target, view],
	);
	switch (content.of) {
		case "view":
			return <HostedShown target={target} shown={content.shown} piece={content.piece} onPiece={onPiece} />;
		case "settings":
			return target.kind === "workspace" || target.kind === "thing" ? <Settings target={target} /> : null;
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
