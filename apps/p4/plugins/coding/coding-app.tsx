// The coding app (`pi.coding.app`, target §20): a global app, drawn where an Opens with names it (Pi's, set by the
// plugin's starter pass: Pi and everything below unless a place says otherwise) or where the address does (`?app=`:
// `AppProps.choice`, what the rail's links move from). Its rail is rooted at `AppProps.root`
// (the highest row of the nearest run of path rows naming it), else at Pi (named by the address where no Opens with
// names it; at home, with no path, Pi's own hold). Its frame holds the rail's data for its whole life (`RailProvider`,
// `rail-data.tsx`) and draws the rail (`RailView`) beside the main area, which follows the focus: the app's start (no
// focus: the path ends at the rail's root), a session's frame, anything else (a project: its kind's own view; a plain
// workspace, a thing, a person, a group) in its own view by the order, hosted with the rest of the app's piece. With
// its piece `~settings` (`app-route.ts`, the app's declared Settings piece: every Settings face opened in the app, and a
// `/settings` address the app draws, shows here) the focused place's Settings face (the rail's root at the start) in
// the main area, a thing's too (Back returns to its view); with
// `~new/<workspace>`, the start screen with its Where preset there (every "new session" in the app: the add sheet's
// Session row opens it, `StartOpener`); with `~side/<part>` or `~thing/<thing>`, the focused view of a session's area
// (any other focus falls back to the main area).

import type { PathRow } from "@earendil-works/p4/v1";
import { PI_WORKSPACE, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type AppChoice,
	type AppProps,
	HostedView,
	NotAvailable,
	Settings,
	type Target,
	useComponent,
	useViewOrder,
	useWatch,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { SessionMark } from "@earendil-works/p4/v1/web/sessions";
import { type ReactNode, useCallback, useEffect, useMemo } from "react";
import { AppFrame } from "./app-frame.tsx";
import { type CodingRoute, MAIN, SETTINGS } from "./app-route.ts";
import styles from "./coding.module.css";
import { RailView } from "./contract.web.ts";
import { FocusHeader } from "./focus-header.tsx";
import { RailProvider, useRail } from "./rail-data.tsx";
import { RailFoot } from "./rail-foot.tsx";
import { RoutedSessionFrame } from "./session-frame.tsx";
import { SessionMarks } from "./session-rows.tsx";
import { CODING_MANAGE, SettingsRoute } from "./settings-route.tsx";
import { PlaceHeader, PlaceSettings, PluginsScreen, Start, StartOpener } from "./start.tsx";

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingAppView({ choice, root, path, focus, route }: AppProps<CodingRoute>) {
	// Pi's id, for an app named at home (no path): Pi is held by the page's chrome anyway, so no wave of its own; its
	// info is read only there (it changes with Pi's activity).
	const pi = useWorkspace(PI_WORKSPACE);
	const home = root === null && path.length === 0;
	const piId = useWatch(home && pi.kind === "ready" ? pi.ref.info : undefined)?.workspace;
	const railRoot = root ?? path[0]?.workspace ?? piId;
	if (railRoot === undefined) return null;
	return <Frame choice={choice} focus={focus} path={path} railRoot={railRoot} route={route} />;
}

/** The app's frame, once its rail's root is known (`choice`: `AppProps.choice`, what the rail's links move from). */
function Frame({
	railRoot,
	choice,
	path,
	focus,
	route,
}: {
	readonly railRoot: WorkspaceId;
	readonly choice: AppChoice;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const Mark = useComponent(SessionMark);
	// The focus's own path row: the path ends at the focused workspace.
	const sessionFocus = focus?.kind === "workspace" && path.at(-1)!.kind === SessionWorkspace.name;
	// `~side` and `~thing` name a view of a session's area: anything else has none, so the address falls back to the main
	// area in place.
	const straySide = (route.value.kind === "side" || route.value.kind === "thing") && !sessionFocus;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	// Every gear of the main area: the level's settings in the app's piece (a history entry), closed in place.
	const shown = route.value.kind === "settings";
	// The place whose Settings face shows (the rail's root at the start), if any: Pi's lights the foot's ⚙.
	const settingsOf = !shown
		? undefined
		: focus === null
			? railRoot
			: focus.kind === "workspace"
				? focus.workspace
				: undefined;
	const settings = useMemo(
		() => ({
			shown,
			open: () => route.go(SETTINGS),
			close: () => route.replace(MAIN),
		}),
		[shown, route],
	);
	// One opener while the route stays: its readers render only when it changed.
	const openStart = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
	return (
		// One rail per root: another root starts it afresh.
		<RailProvider choice={choice} focus={focus} key={railRoot} path={path} root={railRoot}>
			<SessionMarks.Provider value={Mark}>
				<SettingsRoute.Provider value={settings}>
					<StartOpener.Provider value={openStart}>
						<AppFrame
							foot={(variant) => <RailFoot choice={choice} settingsOf={settingsOf} variant={variant} />}
							rail={<Rail />}
						>
							<Focus focus={focus} root={railRoot} route={route} sessionFocus={sessionFocus} />
						</AppFrame>
					</StartOpener.Provider>
				</SettingsRoute.Provider>
			</SessionMarks.Provider>
		</RailProvider>
	);
}

/** The rail: `RailView` over the frame's model. */
function Rail() {
	return <RailView model={useRail()} />;
}

/**
 * The main area by the focus (`sessionFocus`: a session's): every screen inset from the frame's edges (`Inset`), but a
 * session's frame, which insets itself (its header and tabs run to the edges on a desktop).
 */
function Focus({
	root,
	focus,
	route,
	sessionFocus,
}: {
	readonly root: WorkspaceId;
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
	readonly sessionFocus: boolean;
}) {
	// The start screen asked for ("New session" anywhere in the app), with its Where preset; else the app's own start.
	if (route.value.kind === "start")
		return (
			<Inset>
				<Start key={route.value.place} place={route.value.place} />
			</Inset>
		);
	if (route.value.kind === "plugins")
		return (
			<Inset>
				<PluginsScreen />
			</Inset>
		);
	// A place's Settings face, opened by its gear: the rail's root at the start, the focused workspace (a session too).
	if (route.value.kind === "settings" && (focus === null || focus.kind === "workspace")) {
		const place = focus === null ? root : focus.workspace;
		return (
			<Inset>
				<PlaceSettings key={place} workspace={place} />
			</Inset>
		);
	}
	if (focus === null)
		return (
			<Inset>
				<Start place={root} />
			</Inset>
		);
	// A session draws in the app's own frame.
	if (focus.kind === "workspace" && sessionFocus)
		return <RoutedSessionFrame key={focus.workspace} route={route} session={sessionOf(focus.workspace)} />;
	return (
		<Inset>
			<HostedFocus route={route} target={focus} />
		</Inset>
	);
}

/** A screen of the main area inset from the frame's edges, as the chrome insets a view under its bar. */
function Inset({ children }: { readonly children: ReactNode }) {
	return <div className={styles.inset}>{children}</div>;
}

/**
 * The focus's own view by the order, as a tab resolves it, hosted with the rest of the app's piece, under a header
 * naming it (a place's, else `FocusHeader`) with its gear: a workspace's opens its settings sheet in the app; a thing
 * with a view of its own, its Settings face in the main area (the piece `~settings`: Back returns to the view, the gear
 * pressed again too); a thing whose order ends at Settings (a kind with no view) shows its Settings face already, its
 * gear pressed and inert; a person or a group has none.
 */
function HostedFocus({ target, route }: { readonly target: Target; readonly route: ViewRoute<CodingRoute> }) {
	const pick = useViewOrder(target, { where: "tab" });
	// A thing's Settings face in the main area, opened by its gear.
	const face = target.kind === "thing" && route.value.kind === "settings";
	const header =
		target.kind === "workspace" ? (
			<PlaceHeader workspace={target.workspace} />
		) : (
			<FocusHeader
				gear={target.kind !== "thing" ? "none" : pick.kind === "settings" ? "only" : "toggle"}
				target={target}
			/>
		);
	if (pick.kind === "loading") return <div className={styles.screen}>{header}</div>;
	if ((pick.kind === "settings" || face) && (target.kind === "workspace" || target.kind === "thing"))
		return (
			<div className={styles.screen} data-coding-hosted="">
				{header}
				<div className={styles.hosted} data-coding-hosted-settings="">
					<Settings manage={CODING_MANAGE} target={target} titled={target.kind === "thing" ? "host" : undefined} />
				</div>
			</div>
		);
	if (pick.kind !== "view")
		return (
			<div className={styles.screen} data-coding-hosted="">
				{header}
				<NotAvailable />
			</div>
		);
	return (
		<div className={styles.screen} data-coding-hosted="">
			{header}
			<div className={styles.hosted} data-coding-hosted-view="">
				<HostedView
					// The sheet owns the address while it is open: a move of the view behind it (its start writing its
					// default piece) would close the sheet; Back returns to the view at the piece it had.
					onPiece={(piece, how) => {
						if (route.value.kind !== "main") return;
						if (how === "push") route.go(MAIN, piece);
						else route.replace(MAIN, piece);
					}}
					// The settings sheet's piece names nothing of the hosted view's: it starts while the sheet is open.
					piece={route.value.kind === "main" ? route.inner : []}
					target={target}
					view={pick.shown.entry.view}
				/>
			</div>
		</div>
	);
}
