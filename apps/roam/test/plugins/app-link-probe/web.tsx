// The links probe (test code, plain elements with `data-` hooks; `test/app-links.test.ts`): the app
// `roam-app-link-probe.app` (not listed), whose piece is its segments as they are (`data-link-probe-piece-now`) and which
// declares its Settings piece (`~settings`). From its first render it records the link to its path's last workspace
// that render gave (`data-link-probe-first`, read in its first commit). Once Show is pressed it draws links by ids
// alone (`useLinks().href`): one to each workspace on its path (`[data-link-probe-path="<id>"]`); to its last with a
// piece of its own (`[data-link-probe-piece]`), its Settings face (`[data-link-probe-settings]`), its defaults
// (`[data-link-probe-default]`), the test app outright (`[data-link-probe-app]`) and the view `roam-test-app.wide`
// (`[data-link-probe-view]`); to the workspace typed into `[data-link-probe-away]` (`[data-link-probe-away-link]`);
// and to each of `ROWS` things there (`[data-link-probe-row]`); and `ROWS` buttons opening the typed workspace
// (`useLinks().open`, `[data-link-probe-open="<n>"]`), with one opening the workspace above the last, which is on the
// shown path (`[data-link-probe-open-up]`). Bump renders it again (`data-link-probe-bumps` counts the renders it
// caused).

import { defineFacet, type ThingId, Translations, type ViewId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { type AppProps, appView, FolderIcon, type RouteShape, useLinks } from "@earendil-works/pi-roam/v1/web";
import { useLayoutEffect, useRef, useState } from "react";
import { appLinkProbePlugin } from "./plugin.ts";

/** How many rows of links, and of open buttons, it draws. */
const ROWS = 50;

/** The app's title, a catalog of its own, so a page that names it reports nothing. */
const messages = appLinkProbePlugin.messages({ en: { app: "Links" } });

/** Its piece: the segments as they are. */
const SEGMENTS: RouteShape<readonly string[]> = {
	parse: (segments) => ({ value: segments, inner: [] }),
	format: (value) => value,
};

/** The test app and its all-workspace view, by id: another plugin's ids, written here as the address carries them. */
const TEST_APP = "roam-test-app.app" as ViewId;
const WIDE = "roam-test-app.wide" as ViewId;

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		id: appLinkProbePlugin.app("app"),
		title: messages.message("app"),
		icon: FolderIcon,
		component: LinksApp,
		route: SEGMENTS,
		settingsPiece: ["~settings"],
		listed: false,
	});
});

/** The probe's app (see the file's head). */
function LinksApp({ path, route }: AppProps<readonly string[]>) {
	const [shown, setShown] = useState(false);
	const [bumps, setBumps] = useState(0);
	const [away, setAway] = useState("");
	const links = useLinks();
	const last = path.at(-1);
	const first = last === undefined ? undefined : links.href({ kind: "workspace", workspace: last.workspace });
	const root = useRef<HTMLDivElement>(null);
	// The first commit's link only: what a list drawn with the app shows before any later render.
	useLayoutEffect(() => {
		if (root.current !== null && root.current.dataset.linkProbeFirst === undefined)
			root.current.dataset.linkProbeFirst = first ?? "";
	}, [first]);
	return (
		<div
			data-link-probe=""
			data-link-probe-bumps={bumps}
			data-link-probe-piece-now={route.value.join("/")}
			ref={root}
		>
			<input data-link-probe-away="" onChange={(event) => setAway(event.currentTarget.value)} value={away} />
			<button data-link-probe-show="" onClick={() => setShown(true)} type="button">
				Show
			</button>
			<button data-link-probe-bump="" onClick={() => setBumps((n) => n + 1)} type="button">
				Bump
			</button>
			{shown && path.length > 0 ? <Links away={away} path={path} /> : null}
		</div>
	);
}

/** The links and the open buttons over `path` (see the file's head); `away` the workspace the buttons open. */
function Links({ path, away }: { readonly path: AppProps["path"]; readonly away: string }) {
	const links = useLinks();
	const here = path.at(-1)!.workspace;
	const last = { kind: "workspace", workspace: here } as const;
	const rows = Array.from({ length: ROWS }, (_, at) => at);
	// The address's ids are typed in by the test: a test plugin makes its ids where they come in.
	const typed = { kind: "workspace", workspace: away as WorkspaceId } as const;
	return (
		<>
			<ul>
				{path.map((row) => (
					<li key={row.workspace}>
						<a
							data-link-probe-path={row.workspace}
							href={links.href({ kind: "workspace", workspace: row.workspace })}
						>
							{row.name}
						</a>
					</li>
				))}
				<li>
					<a data-link-probe-piece="" href={links.href(last, { kind: "piece", piece: ["inside"] })}>
						piece
					</a>
				</li>
				<li>
					<a data-link-probe-settings="" href={links.href(last, { kind: "settings" })}>
						settings
					</a>
				</li>
				<li>
					<a data-link-probe-default="" href={links.href(last, { kind: "default" })}>
						default
					</a>
				</li>
				<li>
					<a data-link-probe-app="" href={links.href(last, { kind: "app", app: TEST_APP })}>
						app
					</a>
				</li>
				<li>
					<a data-link-probe-view="" href={links.href(last, { kind: "view", view: WIDE })}>
						view
					</a>
				</li>
				<li>
					<a data-link-probe-away-link="" href={links.href(typed)}>
						away
					</a>
				</li>
				{rows.map((at) => (
					<li key={at}>
						<a
							data-link-probe-row={String(at)}
							// A thing of the row's own, by a made-up id: a link reads nothing, so none is looked up.
							href={links.href({ kind: "thing", workspace: here, thing: `t${at}` as ThingId })}
						>
							{`t${at}`}
						</a>
					</li>
				))}
			</ul>
			{rows.map((at) => (
				<button data-link-probe-open={at} key={at} onClick={() => links.open(typed)} type="button">
					{`open ${at}`}
				</button>
			))}
			<button
				data-link-probe-open-up=""
				onClick={() => links.open({ kind: "workspace", workspace: path.at(-2)?.workspace ?? here })}
				type="button"
			>
				open up
			</button>
		</>
	);
}
