// The app links probe (test code, plain elements with `data-` hooks; `test/app-links.test.ts`): the app
// `p4-app-link-probe.app` (not listed). From its first render it records the link to its path's last workspace that
// render gave (`data-link-probe-first`, read in its first commit). Once Show is pressed it draws an app's links over
// the rows it holds (`useAppLinks`, its `AppProps.path`), in the guides' form (a link once its address is known, plain
// text before): one to each workspace on its path (`[data-link-probe-path="<id>"]`), one to its last with a piece of its
// own (`[data-link-probe-piece]`), one to its last with its own Opens with not in yet (`[data-link-probe-unknown]`), and
// one to each of `ROWS` things there (`[data-link-probe-row]`); and `ROWS` buttons opening the workspace typed into
// `[data-link-probe-away]`, known by id alone (`useOpenAppLink`, `[data-link-probe-open="<n>"]`), with one opening
// the workspace above the last, which is on the shown path (`[data-link-probe-open-up]`). Bump renders it again
// (`data-link-probe-bumps` counts the renders it caused).

import { defineFacet, type ThingId, Translations, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppProps,
	appView,
	FolderIcon,
	useAppLinks,
	useLinkHref,
	useOpenAppLink,
} from "@earendil-works/p4/v1/web";
import { type ReactNode, useLayoutEffect, useRef, useState } from "react";
import { appLinkProbePlugin } from "./plugin.ts";

/** How many rows of links, and of open buttons, it draws. */
const ROWS = 50;

/** The app's title, a catalog of its own, so a page that names it reports nothing. */
const messages = appLinkProbePlugin.messages({ en: { app: "Links" } });

export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		app: appLinkProbePlugin.app("app"),
		title: messages.message("app"),
		Icon: FolderIcon,
		View: LinksApp,
		listed: false,
	});
});

/** The probe's app (see the file's head). */
function LinksApp({ path }: AppProps) {
	const [shown, setShown] = useState(false);
	const [bumps, setBumps] = useState(0);
	const [away, setAway] = useState("");
	const linkTo = useAppLinks();
	const last = path.at(-1);
	const first =
		last === undefined
			? undefined
			: linkTo({
					target: { kind: "workspace", workspace: last.workspace },
					path: path.map((row) => row.workspace),
					opensWith: last.opensWith,
				});
	const root = useRef<HTMLDivElement>(null);
	// The first commit's link only: what a list drawn with the app shows before any later render.
	useLayoutEffect(() => {
		if (root.current !== null && root.current.dataset.linkProbeFirst === undefined)
			root.current.dataset.linkProbeFirst = first ?? "";
	}, [first]);
	return (
		<div data-link-probe="" data-link-probe-bumps={bumps} ref={root}>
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
	const linkTo = useAppLinks();
	const linkHref = useLinkHref();
	// Once per list, as the guides take them: a link's `href` under the link base once its address is known.
	const hrefOf = (to: string | undefined) => (to === undefined ? undefined : linkHref(to));
	const open = useOpenAppLink();
	const ids = path.map((row) => row.workspace);
	const last = path.at(-1)!;
	const here = last.workspace;
	const rows = Array.from({ length: ROWS }, (_, at) => at);
	// The address's ids are typed in by the test: a test plugin makes its ids where they come in.
	const typed = away as WorkspaceId;
	return (
		<>
			<ul>
				{path.map((row, at) => (
					<li key={row.workspace}>
						<Linked
							data={{ "data-link-probe-path": row.workspace }}
							href={hrefOf(
								linkTo({
									target: { kind: "workspace", workspace: row.workspace },
									path: ids.slice(0, at + 1),
									opensWith: row.opensWith,
								}),
							)}
						>
							{row.name}
						</Linked>
					</li>
				))}
				<li>
					<Linked
						data={{ "data-link-probe-piece": "" }}
						href={hrefOf(
							linkTo({
								target: { kind: "workspace", workspace: here },
								path: ids,
								opensWith: last.opensWith,
								piece: ["inside"],
							}),
						)}
					>
						piece
					</Linked>
				</li>
				<li>
					<Linked
						data={{ "data-link-probe-unknown": "" }}
						href={hrefOf(
							linkTo({ target: { kind: "workspace", workspace: here }, path: ids, opensWith: undefined }),
						)}
					>
						not known yet
					</Linked>
				</li>
				{rows.map((at) => (
					<li key={at}>
						<Linked
							data={{ "data-link-probe-row": String(at) }}
							// A thing of the row's own, by a made-up id: a link reads nothing, so none is looked up.
							href={hrefOf(
								linkTo({
									target: { kind: "thing", workspace: here, thing: `t${at}` as ThingId },
									path: ids,
									opensWith: undefined,
								}),
							)}
						>
							{`t${at}`}
						</Linked>
					</li>
				))}
			</ul>
			{rows.map((at) => (
				<button
					data-link-probe-open={at}
					key={at}
					onClick={() => open({ kind: "workspace", workspace: typed })}
					type="button"
				>
					{`open ${at}`}
				</button>
			))}
			<button
				data-link-probe-open-up=""
				onClick={() => open({ kind: "workspace", workspace: ids.at(-2) ?? here })}
				type="button"
			>
				open up
			</button>
		</>
	);
}

/** A link at `href` once it is known, plain text before, as the guides draw one. */
function Linked({
	href,
	data,
	children,
}: {
	readonly href: string | undefined;
	readonly data: Readonly<Record<string, string>>;
	readonly children: ReactNode;
}) {
	return href === undefined ? (
		<span {...data}>{children}</span>
	) : (
		<a href={href} {...data}>
			{children}
		</a>
	);
}
