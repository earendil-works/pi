// `PageView` (the token is `/v1/web`'s, `contract.web.ts`): the page host's rendering of the page its frame gives it,
// what the page still draws (`useDrawnPage(usePageView())`, target §21). An app gets its `AppProps` (how the address
// names it, its root, the path rows, the focus, its route over the piece); a target its view with its piece, or the
// Settings face; a denied target, and an address naming another path than its real one, the neutral "Not available".
// Each piece's changes become the page's history, always at the same path with the app (`?app=`) or the view pinned: a
// push is a new entry (`navigate`); a replace corrects the current entry (`redirect`) only while the page is the one
// decided for the address (`current`): one only still drawn while the next address loads never rewrites the next
// address's entry, whatever level of its piece asks (a hosted view's correction comes up through its host's `replace`);
// its own address corrects itself when it is drawn for it again: every hosted route below asks again once the page
// turns current (`PageCurrent`), with no remount (the base's `usePageStep` maps each change to the address).
// It draws the page as given: the frame keeps the page shown last while the next address loads (`useDrawnPage`), so an
// app stays the same component (its frame and its state kept: a move inside an app doesn't blank or rebuild it), and
// renders again only when its props change (the frame renders at every change of its own: its bar, a sheet).

import { Settings, useHostedRoute } from "@earendil-works/p4/v1/web";
import { PageCurrent, type PageShown, targetKey, usePageStep } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import { ErrorLine } from "./error-line.tsx";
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
		case "unavailable":
			return <NotAvailable />;
		case "failed":
			return <ErrorLine text={page.error} />;
		case "app":
			return <App current={current} page={page} />;
		case "target":
			return <Shown current={current} page={page} />;
	}
}

/** The app drawing the main area, its changes at the same path (or home) with it pinned as the address names it. */
function App({
	page,
	current,
}: {
	readonly page: Extract<PageShown, { readonly kind: "app" }>;
	readonly current: boolean;
}) {
	const route = useHostedRoute(page.app.route, page.piece, usePageStep(page, current));
	const { component: View } = page.app;
	const { focus, path, root } = page;
	// The frame renders this at every change of its own (its bar, a sheet): the app renders again only for its props.
	return useMemo(() => <View focus={focus} path={path} root={root} route={route} />, [View, focus, path, root, route]);
}

/** A target's content with no app, its changes at the target's address in its face. */
function Shown({
	page,
	current,
}: {
	readonly page: Extract<PageShown, { readonly kind: "target" }>;
	readonly current: boolean;
}) {
	const { target, content } = page;
	const onPiece = usePageStep(page, current);
	switch (content.kind) {
		case "view":
			return <HostedShown target={target} shown={content.shown} piece={content.piece} onPiece={onPiece} />;
		case "settings":
			// The chrome's title row names the target above it: a thing's face draws no head of its own. Keyed by the
			// target, as a view is: a replaced Settings face's state never shows for the next one.
			if (target.kind === "thing") return <Settings key={targetKey(target)} target={target} titled="host" />;
			return target.kind === "workspace" ? <Settings key={targetKey(target)} target={target} /> : null;
		case "none":
			return <NoView />;
	}
}
