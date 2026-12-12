// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of the page its frame gives it,
// what the page still draws (`useDrawnPage(usePageView())`, target §21). An app gets its `AppProps` (how the address
// names it, its root, the path rows, the focus, its route over the piece); a target its view with its piece, or the
// Settings face; a denied target, and an address naming another path than its real one, the neutral "Not available".
// Each piece's changes become the page's history, always at the same path with the app (`?app=`) or the view pinned: a
// push is a new entry (`navigate`); a replace corrects the current entry (`redirect`) only while the page is the one
// decided for the address (`current`): one only still drawn while the next address loads never rewrites the next
// address's entry, whatever level of its piece asks (a hosted view's correction comes up through its host's `replace`);
// its own address corrects itself when it is drawn for it again: every hosted route below asks again once the page
// turns current (`PageCurrent`), with no remount. A target the page's view host found denied comes as
// `denied` too (`usePageView` binds the host to what shows). It draws the page as given: the frame keeps the page shown
// last while the next address loads (`useDrawnPage`), so an app stays the same component (its frame and its state
// kept: a move inside an app doesn't blank or rebuild it).

import type { WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	homePath,
	navigate,
	type OnPiece,
	PageCurrent,
	type PageShown,
	redirect,
	Settings,
	type Target,
	targetPath,
	useHostedRoute,
} from "@earendil-works/p4/v1/web";
import { useCallback, useMemo } from "react";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";

/**
 * The page it is given: what the page still draws, as its frame follows the rule; `current` (by default), whether it is
 * the page decided for the address now (see the file's head).
 */
export function PageViewPart({ page, current = true }: { readonly page: PageShown; readonly current?: boolean }) {
	// Every hosted route below asks a correction it owes again once the page turns current (`PageCurrent`).
	return (
		<PageCurrent current={current}>
			<Drawn current={current} page={page} />
		</PageCurrent>
	);
}

/** What `page` draws (see the file's head). */
function Drawn({ page, current }: { readonly page: PageShown; readonly current: boolean }) {
	switch (page.kind) {
		case "loading":
		case "me":
		case "unknown":
		case "nothing":
			return null;
		case "denied":
			return <NotAvailable />;
		case "app":
			return <App current={current} page={page} />;
		case "target":
			return <Shown current={current} page={page} />;
	}
}

/** A page an app draws. */
type AppPage = Extract<PageShown, { readonly kind: "app" }>;

/** The app drawing the main area, its changes at the same path (or home) with it pinned as the address names it. */
function App({ page, current }: { readonly page: AppPage; readonly current: boolean }) {
	const { app, choice, target, path } = page;
	const ids = useMemo(() => path.map(({ workspace }) => workspace), [path]);
	const onPiece = useCallback<OnPiece>(
		(next, how) => step(target === undefined ? homePath(next, choice) : at(ids, target, choice, next), how, current),
		[ids, target, choice, current],
	);
	const route = useHostedRoute(app.route, page.piece, onPiece);
	return <app.View choice={choice} focus={page.focus} path={path} root={page.root} route={route} />;
}

/** `target`'s address at path `ids` drawn by the app `choice` names, with `piece`. */
function at(ids: readonly WorkspaceId[], target: Target, choice: AppChoice, piece: readonly string[]): string {
	return targetPath(ids, target, choice, piece);
}

/** A target's content with no app, its changes at the target's address in its face. */
function Shown({
	page,
	current,
}: {
	readonly page: Extract<PageShown, { readonly kind: "target" }>;
	readonly current: boolean;
}) {
	const { target, face, content, path } = page;
	const view = face.kind === "view" ? face.view : undefined;
	const ids = useMemo(() => path.map(({ workspace }) => workspace), [path]);
	const onPiece = useCallback<OnPiece>(
		(piece, how) =>
			step(targetPath(ids, target, view === undefined ? NONE : { kind: "view", view }, piece), how, current),
		[ids, target, view, current],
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

/**
 * One history step to `path`: a new entry; or the current one corrected, only by the page decided for the address now
 * (`current`): a page only still drawn leaves the next address's entry as it is.
 */
function step(path: string, how: "push" | "replace", current: boolean): void {
	if (how === "push") navigate(path);
	else if (current) redirect(path);
}
