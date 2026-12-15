// The coding app (`pi.coding.app`, target §20): a global app drawing the rail beside the main area, which follows the
// focus. Its frame keeps the rail's state for its whole life.

import { type PathRow, PI_WORKSPACE, Pi, type SessionId, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { SessionWorkspace } from "@earendil-works/p4/v1/sessions";
import {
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
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { AppFrame } from "./app-frame.tsx";
import { type CodingRoute, MAIN, SETTINGS } from "./app-route.ts";
import styles from "./coding.module.css";
import { AppCommands } from "./commands.tsx";
import { RailView } from "./contract.web.ts";
import { FocusHeader } from "./focus-header.tsx";
import { RailRootProvider, StartPlaceProvider, useRailModel } from "./rail-data.tsx";
import { RailFoot } from "./rail-foot.tsx";
import { RoutedSessionFrame } from "./session-frame.tsx";
import { SettingsHeader } from "./settings-header.tsx";
import { codingManage, OpenSettings, useSettingsExit } from "./settings-route.tsx";
import { PluginsScreen, Start, StartOpener } from "./start.tsx";

/** What the app reads of Pi at home: its id. */
const INFO = ["info"] as const;

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingAppView({ root, path, focus, route }: AppProps<CodingRoute>) {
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
		<Frame closeGlobal={main.closeGlobal} focus={focus} key={railRoot} path={path} railRoot={railRoot} route={route}>
			{main.content}
		</Frame>
	);
}

/** The app's frame, once its rail's root is known. */
function Frame({
	children,
	closeGlobal,
	railRoot,
	path,
	focus,
	route,
}: {
	readonly children: ReactNode;
	readonly closeGlobal: (() => void) | undefined;
	readonly railRoot: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const openSettings = useCallback(() => route.go(SETTINGS), [route]);
	const openStart = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
	// Where the start composer makes its session while it shows: the rail selects it.
	const [startPlace, setStartPlace] = useState<WorkspaceId>();
	const model = useRailModel(railRoot, path, focus, startPlace);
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
					<StartPlaceProvider value={setStartPlace}>
						<AppFrame foot={foot} rail={rail}>
							<AppCommands focus={focus} path={path} railRoot={railRoot} route={route} />
							{children}
						</AppFrame>
					</StartPlaceProvider>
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
	const last = path.at(-1);
	const kind = route.value.kind;
	// A session that opens with Coding is the app root. An exact route still addresses the session in the path.
	const session =
		last?.kind === SessionWorkspace.name &&
		(focus?.kind === "workspace" || (kind === "message" && focus === null && last.workspace === root))
			? sessionOf(last.workspace)
			: undefined;
	// `~side`, `~thing` and `~c` name a view of a session's area or one of its conversations: anything else has none, so
	// the address falls back to the main area in place.
	const straySide = (kind === "side" || kind === "thing" || kind === "conversation") && session === undefined;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	const special = route.value.kind === "plugins" || route.value.kind === "start";
	const hosted = focus !== null && !special && session === undefined;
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
		content: <OrdinaryArea root={root} focus={focus} route={route} session={session} pick={pick} />,
	};
}

function OrdinaryArea({
	root,
	focus,
	route,
	session,
	pick,
}: {
	readonly root: WorkspaceId;
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
	readonly session: SessionId | undefined;
	readonly pick: ViewPick;
}) {
	// A message destination that no longer names a session must say so at the requested address.
	if (route.value.kind === "message" && session === undefined) return <NotAvailable />;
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
	// A session draws in the app's own frame.
	if (session !== undefined) return <RoutedSessionFrame key={session} route={route} session={session} />;
	if (focus === null)
		return (
			<Inset>
				<Start place={root} />
			</Inset>
		);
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
				{pick.kind === "failed" ? <ErrorLine text={pick.error} /> : <NotAvailable />}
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
