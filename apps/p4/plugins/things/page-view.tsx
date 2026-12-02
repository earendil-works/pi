// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of what `usePageView()` decided
// (target §21). Home renders the home view the order picked with its piece, its `?view=` kept; a target its view with
// its piece, an app view through the base's app route, or the Settings face; a denied target the neutral "Not
// available". Each view's changes become the page's history: a push is a new entry (`navigate`), a replace corrects the
// current one (`redirect`), always at the target's own address with the view's id pinned.

import { homePath, navigate, type OnPiece, redirect, type Target, targetPath } from "@earendil-works/p4/v1/web";
import { useCallback } from "react";
import { AppRun } from "./app-route.tsx";
import { Settings } from "./contract.web.ts";
import { useHostedRoute } from "./hosted-route.ts";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";
import type { PageShown } from "./page-view.ts";
import type { HomeEntry } from "./views.ts";

/** What `usePageView()` decided, rendered (see the file's head). */
export function PageViewPart({ page }: { readonly page: PageShown }) {
	switch (page.kind) {
		case "home":
			return page.home.kind === "shown" ? <Home home={page.home.entry} piece={page.piece} /> : null;
		case "me":
		case "unknown":
		case "loading":
			return null;
		case "denied":
			return <NotAvailable />;
		case "target":
			return <Shown page={page} />;
	}
}

/** The home view with its piece, its changes at `/` with its id pinned. */
function Home({ home, piece }: { readonly home: HomeEntry; readonly piece: readonly string[] }) {
	const onPiece = useCallback<OnPiece>((next, how) => step(homePath(next, home.view), how), [home.view]);
	const route = useHostedRoute(home.route, piece, onPiece);
	return <home.View route={route} />;
}

/** A target's content, its changes at the target's own address in its face. */
function Shown({ page }: { readonly page: Extract<PageShown, { readonly kind: "target" }> }) {
	const { target, face, content } = page;
	const onPiece = useTargetPiece(target, face.kind === "view" ? face.view : undefined);
	switch (content.of) {
		case "view":
			return <HostedShown target={target} shown={content.shown} piece={content.piece} onPiece={onPiece} />;
		case "app":
			return <AppRun entry={content.entry} run={content.run} onPiece={onPiece} />;
		case "settings":
			return target.kind === "workspace" || target.kind === "thing" ? <Settings target={target} /> : null;
		case "none":
			return <NoView />;
	}
}

/** Where a page-level view's piece goes: `target`'s own address with `view` pinned. */
function useTargetPiece(target: Target, view: string | undefined): OnPiece {
	return useCallback<OnPiece>(
		(piece, how) => step(targetPath(target, { kind: "view", view }, piece), how),
		[target, view],
	);
}

/** One history step to `path`: a new entry, or the current one corrected. */
function step(path: string, how: "push" | "replace"): void {
	if (how === "push") navigate(path);
	else redirect(path);
}
