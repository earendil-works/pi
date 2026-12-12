// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of what `usePageView()` decided
// (target §21). An app gets its `AppProps` (how the address names it, its root, the path rows, the focus, its route
// over the piece); a target its view with its piece, or the Settings face; a denied target, and an address naming
// another path than its real one, the neutral "Not available". Each piece's changes become the page's history: a push
// is a new entry (`navigate`), a replace corrects the current one (`redirect`), always at the same path with the app
// (`?app=`) or the view pinned. A target the page's view host found denied comes as `denied` too (`usePageView` binds
// the host to what shows). What draws is what the page still draws (`useDrawnPage`, the base's rule): while the next
// address loads, the page shown last stays drawn as it was (the same component, so an app's frame and its state are
// kept: a move inside an app doesn't blank or rebuild it), an app only while its plugin registers it; nothing of the
// next address shows before it is decided. A target an app shows that turns unreadable at the address it drew stays
// drawn by the app while the page goes up to the nearest place the reader still sees; where there is none, the app
// shows it "Not available" itself.

import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	homePath,
	navigate,
	type OnPiece,
	type PageShown,
	redirect,
	Settings,
	type Target,
	targetPath,
	useDrawnPage,
	useHostedRoute,
} from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";

/** What `usePageView()` decided (see the file's head). */
export function PageViewPart({ page }: { readonly page: PageShown }) {
	// What the page still draws: the base's one rule (the frame and the page's view host follow it too).
	const drawn = useDrawnPage(page);
	switch (drawn.kind) {
		case "loading":
		case "me":
		case "unknown":
		case "nothing":
			return null;
		case "denied":
			return <NotAvailable />;
		case "app":
			return <App page={drawn} />;
		case "target":
			return <Shown page={drawn} />;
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
