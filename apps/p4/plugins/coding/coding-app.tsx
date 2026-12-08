// The coding app (`p4.coding.app`, target §20): a global app, drawn where an Opens with names it (Pi's, set by the
// plugin's starter pass: Pi and everything below unless a place says otherwise) or where the address does (`?app=`, or
// `?pick=` from the switcher, which the rail's links keep: `AppProps.choice`). Its rail is rooted at `AppProps.root`
// (the highest row of the nearest run of path rows naming it), else at Pi (named by the address where no Opens with
// names it; at home, with no path, Pi's own hold). Its frame holds the rail's data for its whole life (`RailProvider`,
// `rail-data.tsx`) and draws the rail (`RailView`) beside the main area, which follows the focus: the app's start (no
// focus: the path ends at the rail's root), a session's frame, anything else (a project: its kind's own view; a plain
// workspace, a thing, a person, a group) in its own view by the order, hosted with the rest of the app's piece. With
// its piece `~settings` (`app-route.ts`) the settings sheet of the focused level (the rail's root at the start), which
// every gear inside the app opens, is drawn over the main area, the focus kept behind it; a thing's gear (one with a
// view of its own) shows its Settings face in the main area instead, in the app (Back returns to its view); with
// `~new/<workspace>`, the start screen with its Where preset there (every "new session" in the app: the add sheet's
// Session row opens it, `StartOpener`); with `~side/<part>`, a session's side pane on that entry (any other focus falls
// back to the main area).

import type { KindName, PathRow } from "@earendil-works/p4/v1";
import { SessionWorkspace, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppChoice,
	type AppProps,
	HostedView,
	SessionMark,
	Settings,
	type Target,
	useComponent,
	useMessages,
	useViewOrder,
	useWatch,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect, useMemo } from "react";
import { AppFrame } from "./app-frame.tsx";
import { type CodingRoute, MAIN, SETTINGS_LIST } from "./app-route.ts";
import styles from "./coding.module.css";
import { RailView, SettingsSheet } from "./contract.web.ts";
import { Empty } from "./empty.tsx";
import { FocusHeader } from "./focus-header.tsx";
import { messages } from "./messages.ts";
import { RailProvider, useRail } from "./rail-data.tsx";
import { SessionFrame } from "./session-frame.tsx";
import { SessionMarks } from "./session-rows.tsx";
import { useSettingsModel } from "./settings-data.tsx";
import { SettingsRoute } from "./settings-gear.tsx";
import { type SideWidth, useSideWidth } from "./side-width.ts";
import { PlaceHeader, PluginsScreen, Start, StartOpener } from "./start.tsx";

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingAppView({ choice, root, path, focus, route }: AppProps<CodingRoute>) {
	// Pi's id, for an app named at home (no path): Pi is held by the page's chrome anyway, so no wave of its own; its
	// info is read only there (it changes with Pi's activity).
	const pi = useWorkspace();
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
	// `~side` names a session's side pane: anything else has none, so the address falls back to the main area in place.
	const straySide = route.value.kind === "side" && !sessionFocus;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	// The app's for its life: a width the device's storage refuses still holds as the person moves between sessions.
	const sideWidth = useSideWidth();
	// Every gear of the main area: the level's settings in the app's piece (a history entry), closed in place.
	const shown = route.value.kind === "settings";
	const settings = useMemo(
		() => ({
			shown,
			open: (section?: string) => route.go(section === undefined ? SETTINGS_LIST : { kind: "settings", section }),
			close: () => route.replace(MAIN),
		}),
		[shown, route],
	);
	return (
		// One rail per root: another root starts it afresh.
		<RailProvider choice={choice} focus={focus} key={railRoot} path={path} root={railRoot}>
			<SessionMarks.Provider value={Mark}>
				<SettingsRoute.Provider value={settings}>
					<StartOpener.Provider value={(place) => route.go({ kind: "start", place })}>
						<AppFrame rail={<Rail />}>
							<Focus
								focus={focus}
								root={railRoot}
								route={route}
								sessionFocus={sessionFocus}
								sideWidth={sideWidth}
							/>
						</AppFrame>
						{/* Beside the frame, not in its main area (a phone's start draws the rail there). */}
						<SettingsOver focus={focus} path={path} root={railRoot} route={route} />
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

/** The settings sheet of the focus's level (the rail's root at the start) while the piece names it. */
function SettingsOver({
	root,
	path,
	focus,
	route,
}: {
	readonly root: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const settings = route.value.kind === "settings" ? route.value.section : NO_SHEET;
	const level = focus === null ? root : focus.kind === "workspace" ? focus.workspace : undefined;
	// `~settings` names a level's sheet, or a thing's Settings face in the main area (its list, no section): a person or
	// a group has neither, so the address falls back to the main area in place (target §21: a piece that names nothing
	// is replaced by the start).
	const thingFace = focus?.kind === "thing" && settings === undefined;
	const misplaced = settings !== NO_SHEET && level === undefined && !thingFace;
	useEffect(() => {
		if (misplaced) route.replace(MAIN);
	}, [misplaced, route]);
	if (settings === NO_SHEET || level === undefined) return null;
	const kind = path.find((row) => row.workspace === level)?.kind;
	return <Sheet key={level} kind={kind} level={level} root={root} route={route} section={settings} />;
}

/** No settings sheet: the piece names the main area. */
const NO_SHEET = Symbol("no sheet");

/** The main area by the focus (`sessionFocus`: a session's; its frame gets the app's side pane width). */
function Focus({
	root,
	focus,
	route,
	sessionFocus,
	sideWidth,
}: {
	readonly root: WorkspaceId;
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
	readonly sessionFocus: boolean;
	readonly sideWidth: SideWidth;
}) {
	// The start screen asked for ("New session" anywhere in the app), with its Where preset; else the app's own start.
	if (route.value.kind === "start") return <Start key={route.value.place} place={route.value.place} />;
	if (route.value.kind === "plugins") return <PluginsScreen />;
	if (focus === null) return <Start place={root} />;
	// A session draws in the app's own frame.
	if (focus.kind === "workspace" && sessionFocus)
		return (
			<SessionFrame key={focus.workspace} route={route} session={sessionOf(focus.workspace)} sideWidth={sideWidth} />
		);
	return <HostedFocus route={route} target={focus} />;
}

/** The settings sheet of `level` over its model; an unknown section in the address is replaced by the list in place. */
function Sheet({
	level,
	kind,
	root,
	section,
	route,
}: {
	readonly level: WorkspaceId;
	readonly kind: KindName | undefined;
	readonly root: WorkspaceId;
	readonly section: string | undefined;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const model = useSettingsModel(level, kind, root, section, route);
	const unknown = model.ready && section !== undefined && !model.known(section);
	useEffect(() => {
		if (unknown) route.replace(SETTINGS_LIST);
	}, [unknown, route]);
	return <SettingsSheet model={model} />;
}

/**
 * The focus's own view by the order, as a tab resolves it, hosted with the rest of the app's piece, under a header
 * naming it (a place's, else `FocusHeader`) with its gear: a workspace's opens its settings sheet in the app; a thing
 * with a view of its own, its Settings face in the main area (the piece `~settings`: Back returns to the view, the gear
 * pressed again too); a thing whose order ends at Settings (a kind with no view) shows its Settings face already, its
 * gear pressed and inert; a person or a group has none.
 */
function HostedFocus({ target, route }: { readonly target: Target; readonly route: ViewRoute<CodingRoute> }) {
	const { t } = useMessages(messages);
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
					<Settings target={target} titled={target.kind === "thing" ? "host" : undefined} />
				</div>
			</div>
		);
	if (pick.kind !== "view")
		return (
			<div className={styles.screen} data-coding-hosted="">
				{header}
				<Empty data="not-available" text={t("notAvailable")} />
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
