// The coding app (`pi.coding.app`, target §20): a global app, drawn where an Opens with names it (Pi's, set by the
// plugin's starter pass: Pi and everything below unless a place says otherwise) or where the address does (`?app=`:
// `AppProps.choice`, what the rail's links move from). Its rail is rooted at `AppProps.root` (the highest row of the
// nearest run of path rows naming it), else at Pi (named by the address where no Opens with names it; at home, with no
// path, Pi's own hold). Its frame keeps the rail's state for its whole life and makes its model (`useRailModel`,
// `rail-data.tsx`), and draws the rail (`RailView`, holding what it draws) beside the main area, which follows the
// focus: the app's start (no focus: the path ends at the rail's root), a session's frame, anything else (a project: its
// kind's own view; a plain workspace, a thing, a person, a group) in its own view by the order, hosted with the rest of
// the app's piece. With its piece `~settings` (`app-route.ts`, the app's declared Settings piece: every Settings face
// opened in the app, by a link or a move to a target's Settings from it, shows here) the focused place's Settings face (the rail's
// root at the start) in the main area, a thing's too (Back returns to its view; its Rename row starts the edit of the
// name in the Settings path, the two in one `ThingTitleScope`); with `~new/<workspace>`, the start
// screen with its Where preset there (every "new session" in the app: the add sheet's Session row opens it,
// `StartOpener`); with `~side/<part>` or `~thing/<thing>`, the focused view of a session's area (any other focus falls
// back to the main area).

import { type PathRow, PI_WORKSPACE, Pi, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
	type AppChoice,
	type AppProps,
	ErrorLine,
	HostedView,
	NotAvailable,
	Settings,
	type Target,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import type { ChromeVariant } from "@earendil-works/p4/v1/web/chrome";
import { useViewOrder, type ViewPick } from "@earendil-works/p4/v1/web/kit";
import { SettingsNavigation, ThingTitleScope, useThingTitleScope } from "@earendil-works/p4/v1/web/things";
import { type ReactNode, useCallback, useEffect, useMemo } from "react";
import { AppFrame } from "./app-frame.tsx";
import { type CodingRoute, MAIN, SETTINGS } from "./app-route.ts";
import styles from "./coding.module.css";
import { RailView } from "./contract.web.ts";
import { FocusHeader } from "./focus-header.tsx";
import { RailRootProvider, useRailModel } from "./rail-data.tsx";
import { RailFoot } from "./rail-foot.tsx";
import { RoutedSessionFrame } from "./session-frame.tsx";
import { SettingsHeader } from "./settings-header.tsx";
import { codingManage, OpenSettings, useSettingsExit } from "./settings-route.tsx";
import { PluginsScreen, Start, StartOpener } from "./start.tsx";

/** What the app reads of Pi at home: its id. */
const INFO = ["info"] as const;

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingAppView({ choice, root, path, focus, route }: AppProps<CodingRoute>) {
	// Pi's id, for an app named at home (no path): Pi is held by the page's chrome anyway, so no wave of its own; its
	// info is read only there (it changes with Pi's activity).
	const home = root === null && path.length === 0;
	const pi = useWorkspace(home ? PI_WORKSPACE : undefined, INFO);
	const piId = pi.kind === "ready" ? pi.held.data.info.workspace : undefined;
	const railRoot = root ?? path[0]?.workspace ?? piId;
	// Going up to Global can change the rail's root. The return from Settings belongs to the app, not the rail.
	const main = useMainArea(railRoot, path, focus, route);
	// At home with Pi's hold refused or failed: said, never a blank screen.
	if (pi.kind === "unavailable") return <NotAvailable />;
	if (pi.kind === "failed") return <ErrorLine text={pi.error} />;
	if (railRoot === undefined || main === null) return null;
	// One rail per root: another root starts it afresh.
	return (
		<Frame
			choice={choice}
			closeGlobal={main.closeGlobal}
			focus={focus}
			key={railRoot}
			path={path}
			railRoot={railRoot}
			route={route}
		>
			{main.content}
		</Frame>
	);
}

/** The app's frame, once its rail's root is known (`choice`: `AppProps.choice`, what the rail's links move from). */
function Frame({
	children,
	closeGlobal,
	railRoot,
	choice,
	path,
	focus,
	route,
}: {
	readonly children: ReactNode;
	readonly closeGlobal: (() => void) | undefined;
	readonly railRoot: WorkspaceId;
	readonly choice: AppChoice;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const openSettings = useCallback(() => route.go(SETTINGS), [route]);
	const openStart = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
	const model = useRailModel(railRoot, choice, path, focus);
	const rail = useMemo(() => <RailView model={model} />, [model]);
	// The rail's things switch, toggled in the foot.
	const { showThings, setShowThings } = model;
	const foot = useCallback(
		(variant: ChromeVariant, closeDrawer?: () => void) => (
			<RailFoot
				closeGlobal={closeGlobal}
				closeDrawer={closeDrawer}
				setShowThings={setShowThings}
				showThings={showThings}
				variant={variant}
			/>
		),
		[closeGlobal, showThings, setShowThings],
	);
	return (
		<RailRootProvider value={railRoot}>
			<OpenSettings.Provider value={openSettings}>
				<StartOpener.Provider value={openStart}>
					<AppFrame foot={foot} rail={rail}>
						{children}
					</AppFrame>
				</StartOpener.Provider>
			</OpenSettings.Provider>
		</RailRootProvider>
	);
}

/** Every screen is inset from the frame's edges except a session, which insets itself. */
function useMainArea(
	root: WorkspaceId | undefined,
	path: readonly PathRow[],
	focus: Target | null,
	route: ViewRoute<CodingRoute>,
) {
	// The focus's own path row: the path ends at the focused workspace.
	const sessionFocus = focus?.kind === "workspace" && path.at(-1)!.kind === SessionWorkspace.name;
	// `~side`, `~thing` and `~c` name a view of a session's area or one of its conversations: anything else has none, so
	// the address falls back to the main area in place.
	const kind = route.value.kind;
	const straySide = (kind === "side" || kind === "thing" || kind === "conversation") && !sessionFocus;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	const special = route.value.kind === "plugins" || route.value.kind === "start";
	const hosted = focus !== null && !special && !sessionFocus;
	const pick = useViewOrder(hosted ? focus : undefined, { where: "tab" });
	const close = useSettingsExit(focus, path.at(-1)?.workspace, route, hosted ? pick : undefined);
	if (root === undefined) return null;
	if (
		(route.value.kind === "settings" || pick.kind === "settings") &&
		(focus === null || focus.kind === "workspace" || focus.kind === "thing")
	) {
		const target = focus ?? { kind: "workspace", workspace: root };
		// At home the path is empty and the app's root is Pi.
		const global = target.kind === "workspace" && (path.length === 0 || path.at(-1)?.kind === Pi.name);
		return {
			closeGlobal: global ? close : undefined,
			content: (
				<Inset>
					<div
						className={styles.screen}
						data-coding-hosted=""
						data-coding-place-settings={target.kind === "workspace" ? target.workspace : undefined}
						key={target.kind === "workspace" ? target.workspace : target.thing}
					>
						<TitleScope>
							<SettingsHeader target={target} path={path} close={close} />
							<div className={styles.hosted} data-coding-hosted-settings="">
								<SettingsNavigation.Provider value="path">
									<Settings manage={codingManage(target)} target={target} titled="host" />
								</SettingsNavigation.Provider>
							</div>
						</TitleScope>
					</div>
				</Inset>
			),
		};
	}
	return {
		closeGlobal: undefined,
		content: <OrdinaryArea root={root} focus={focus} route={route} sessionFocus={sessionFocus} pick={pick} />,
	};
}

function OrdinaryArea({
	root,
	focus,
	route,
	sessionFocus,
	pick,
}: {
	readonly root: WorkspaceId;
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
	readonly sessionFocus: boolean;
	readonly pick: ViewPick;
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
			<HostedFocus pick={pick} route={route} target={focus} />
		</Inset>
	);
}

/** A screen of the main area inset from the frame's edges, as the chrome insets a view under its bar. */
function Inset({ children }: { readonly children: ReactNode }) {
	return <div className={styles.inset}>{children}</div>;
}

/** The scope where the Settings path's name and the thing's face's Rename row starting its edit meet. */
function TitleScope({ children }: { readonly children: ReactNode }) {
	return <ThingTitleScope.Provider value={useThingTitleScope()}>{children}</ThingTitleScope.Provider>;
}

/** The focus's ordinary view in the main area. */
function HostedFocus({
	target,
	route,
	pick,
}: {
	readonly target: Target;
	readonly route: ViewRoute<CodingRoute>;
	readonly pick: ViewPick;
}) {
	const header = <FocusHeader target={target} />;
	if (pick.kind === "loading") return <div className={styles.screen}>{header}</div>;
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
					onPiece={(piece, how) => {
						if (route.value.kind !== "main") return;
						if (how === "push") route.go(MAIN, piece);
						else route.replace(MAIN, piece);
					}}
					piece={route.value.kind === "main" ? route.inner : []}
					target={target}
					view={pick.shown.entry.id}
				/>
			</div>
		</div>
	);
}
