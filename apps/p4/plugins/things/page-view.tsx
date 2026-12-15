// `PageView` (the token is `/v1/web`'s): the page host's rendering of the page its frame gives it (target §21).
// A replace corrects the current entry only while the page is the one decided for the address (`current`): a page
// still drawn while the next address loads never rewrites that address's entry. Its own address corrects itself once
// it turns current: every hosted route below asks again (`PageCurrent`), with no remount.
//
// The frame keeps the page shown last while the next address loads (`useDrawnPage`), so an app stays the same
// component: a move inside it doesn't blank or rebuild it. It renders again only when its props change, not at each
// change of the frame's own (its bar, a sheet).

import { Settings, useHostedRoute } from "@earendil-works/p4/v1/web";
import { NamedCommandScope, PageCurrent, type PageShown, targetKey, usePageStep } from "@earendil-works/p4/v1/web/kit";
import { useMemo } from "react";
import { SettingsNavigation } from "./contract.web.ts";
import { ErrorLine } from "./error-line.tsx";
import { HostedShown } from "./hosted-view.tsx";
import { NotAvailable, NoView } from "./not-available.tsx";

/**
 * The page it is given: what the page still draws, as its frame follows the rule; `current`, whether it is the page
 * decided for the address now (see the file's head).
 */
export function PageViewPart({ page, current }: { readonly page: PageShown; readonly current: boolean }) {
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
	// The app is a command scope of its own, the main scope's default child, as a target's view is (`HostedShown`).
	const name = `app ${page.app.id}`;
	return useMemo(
		() => (
			<NamedCommandScope name={name}>
				<View focus={focus} path={path} root={root} route={route} />
			</NamedCommandScope>
		),
		[name, View, focus, path, root, route],
	);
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
			// The chrome's title bar names the target along its Settings path: the face draws no head and no way up of
			// its own. Keyed by the target, as a view is: a replaced Settings face's state never shows for the next one.
			return target.kind === "thing" || target.kind === "workspace" ? (
				<SettingsNavigation.Provider value="path">
					<Settings key={targetKey(target)} target={target} titled="host" />
				</SettingsNavigation.Provider>
			) : null;
		case "none":
			return <NoView />;
	}
}
