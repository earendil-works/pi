// The coding app (`pi.coding.app`, target §20): a global app drawing the rail beside the main area, which follows the
// focus. Its frame keeps the rail's state for its whole life.

import {
	type PathRow,
	PI_WORKSPACE,
	Pi,
	type SessionId,
	sessionOf,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	type AppProps,
	ErrorLine,
	HostedView,
	NotAvailable,
	Settings,
	type SettingsTarget,
	type Target,
	useMe,
	useNarrowViewport,
	useSheet,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/pi-roam/v1/web";
import { useViewOrder, type ViewPick } from "@earendil-works/pi-roam/v1/web/kit";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { AppFrame, BelowTitleRow, Inset } from "./app-frame.tsx";
import { type CodingRoute, INBOX, MAIN } from "./app-route.ts";
import styles from "./coding.module.css";
import { AppCommands } from "./commands.tsx";
import { RailView } from "./contract.web.ts";
import { useInbox } from "./inbox-data.ts";
import { InboxDeclines } from "./inbox-declines.tsx";
import { InboxView } from "./inbox-view.tsx";
import { RailThingsCommands } from "./pane-commands.tsx";
import { RailCompactTop } from "./rail-compact-top.tsx";
import {
	CanPinProvider,
	RailPinsProvider,
	RailRootProvider,
	type ShownPins,
	StartPlaceProvider,
	useRailModel,
} from "./rail-data.tsx";
import { RailFoot, type RailFootFrame } from "./rail-foot.tsx";
import { InboxCommand, RailInboxProvider } from "./rail-inbox.tsx";
import { ScreenMenu } from "./screen-menu.tsx";
import { FocusTitle } from "./screen-title.tsx";
import { RoutedSessionFrame } from "./session-frame.tsx";
import { codingManage, useRailExit } from "./settings-route.tsx";
import { SplitScreen } from "./split-screen.tsx";
import { Start, StartOpener } from "./start.tsx";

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
	if (pi.kind === "unavailable")
		return (
			<BelowTitleRow>
				<NotAvailable />
			</BelowTitleRow>
		);
	if (pi.kind === "failed")
		return (
			<BelowTitleRow>
				<ErrorLine text={pi.error} />
			</BelowTitleRow>
		);
	if (railRoot === undefined || main === null) return null;
	// One rail per root: another root starts it afresh.
	return (
		<Frame
			closeGlobal={main.closeGlobal}
			closeInbox={main.closeInbox}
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

/** The app's frame, once its rail's root is known. */
function Frame({
	children,
	closeGlobal,
	closeInbox,
	railRoot,
	path,
	focus,
	route,
}: {
	readonly children: ReactNode;
	readonly closeGlobal: (() => void) | undefined;
	readonly closeInbox: (() => void) | undefined;
	readonly railRoot: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
}) {
	const openStart = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
	// The phone drawer's sheet: the frame draws it, the rail's Archive and Delete… of the shown session close it.
	const drawer = useSheet();
	// Where the start composer makes its session while it shows: the rail selects it.
	const [startPlace, setStartPlace] = useState<WorkspaceId>();
	const [pins, setPins] = useState<ShownPins>();
	const routedInbox = route.value.kind === "inbox";
	const model = useRailModel(railRoot, path, routedInbox ? null : focus, startPlace, pins, drawer.close);
	const view = useMemo(() => <RailView model={model} />, [model]);
	const compact = useMemo(() => <RailCompactTop model={model} />, [model]);
	const rail = (
		<RailPinsProvider shown={pins} report={setPins}>
			{view}
		</RailPinsProvider>
	);
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const inbox = useInbox(person);
	const narrow = useNarrowViewport();
	const railInbox = useMemo(() => {
		if (person === undefined) return undefined;
		return { open: () => route.go(INBOX), close: closeInbox, count: inbox.count, narrow };
	}, [closeInbox, inbox.count, narrow, person, route]);
	// The rail's things switch, turned in the foot.
	const { thingsShown, showThings } = model;
	const foot = useCallback(
		(frame: RailFootFrame) => (
			<RailFoot closeGlobal={closeGlobal} frame={frame} show={showThings} shown={thingsShown} />
		),
		[closeGlobal, thingsShown, showThings],
	);
	return (
		<RailRootProvider value={railRoot}>
			<StartOpener.Provider value={openStart}>
				<StartPlaceProvider value={setStartPlace}>
					<RailInboxProvider value={railInbox}>
						<InboxDeclines inbox={inbox} />
						<AppFrame compact={compact} drawer={drawer} foot={foot} rail={rail}>
							<AppCommands focus={focus} path={path} railRoot={railRoot} route={route} />
							<RailThingsCommands show={showThings} shown={thingsShown} />
							<InboxCommand />
							{routedInbox ? (
								<Inset>
									{person === undefined ? (
										<NotAvailable />
									) : (
										<InboxView
											back={() => route.replace(INBOX)}
											inbox={inbox}
											key={person}
											request={route.value.request}
										/>
									)}
								</Inset>
							) : (
								<CanPinProvider value={pins !== undefined}>{children}</CanPinProvider>
							)}
						</AppFrame>
					</RailInboxProvider>
				</StartPlaceProvider>
			</StartOpener.Provider>
		</RailRootProvider>
	);
}

/** The main area's screen for the current route. The frame draws Inbox itself, from the rail's data. */
function useMainArea(
	root: WorkspaceId | undefined,
	path: readonly PathRow[],
	focus: Target | null,
	route: ViewRoute<CodingRoute>,
) {
	const last = path.at(-1);
	const kind = route.value.kind;
	const narrow = useNarrowViewport();
	// A session that opens with Coding is the app root. An exact route still addresses the session in the path.
	const session =
		last?.kind === SessionWorkspace.name &&
		(focus?.kind === "workspace" || (kind === "message" && focus === null && last.workspace === root))
			? sessionOf(last.workspace)
			: undefined;
	// `~side` and `~thing` name a view of a session's area: anything else has none, so the address falls back to the
	// main area in place.
	const straySide = (kind === "side" || kind === "thing") && session === undefined;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	const hosted = focus !== null && kind !== "start" && kind !== "inbox" && session === undefined;
	const pick = useViewOrder(hosted ? focus : undefined, { where: "tab" });
	const close = useRailExit(focus, path.at(-1)?.workspace, route, hosted ? pick : undefined);
	if (root === undefined) return null;
	if (kind === "inbox") return { closeInbox: close, content: null };
	if (
		(kind === "settings" || pick.kind === "settings") &&
		(focus === null || focus.kind === "workspace" || focus.kind === "thing")
	) {
		const target = focus ?? { kind: "workspace", workspace: root };
		// At home the path is empty and the app's root is Pi.
		const atGlobal = path.length === 0 || last?.kind === Pi.name;
		const detail = atGlobal && !narrow && kind === "settings" && target.kind === "thing" ? target : undefined;
		const overview = detail === undefined ? target : { kind: "workspace" as const, workspace: detail.workspace };
		return {
			closeGlobal: atGlobal && overview.kind === "workspace" ? close : undefined,
			content: <SettingsScreen detail={detail} overview={overview} />,
		};
	}
	return {
		closeGlobal: undefined,
		content: <OrdinaryArea root={root} focus={focus} route={route} session={session} pick={pick} />,
	};
}

/** Global's list keeps its face and scroll position when a thing's Settings opens beside it. */
function SettingsScreen({
	overview,
	detail,
}: {
	readonly overview: SettingsTarget;
	readonly detail: Extract<SettingsTarget, { kind: "thing" }> | undefined;
}) {
	return (
		<Inset>
			<SplitScreen
				data-coding-hosted=""
				data-coding-place-settings={overview.kind === "workspace" ? overview.workspace : undefined}
				key={overview.kind === "workspace" ? overview.workspace : overview.thing}
				detail={
					detail && (
						<div
							className={styles.hosted}
							data-coding-hosted-settings=""
							data-coding-settings-detail={detail.thing}
							key={detail.thing}
						>
							<Settings manage={codingManage(detail)} target={detail} />
						</div>
					)
				}
			>
				<div className={styles.hosted} data-coding-hosted-settings={detail === undefined ? "" : undefined}>
					<Settings manage={codingManage(overview)} target={overview} />
				</div>
			</SplitScreen>
		</Inset>
	);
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
	if (route.value.kind === "message" && session === undefined)
		return (
			<BelowTitleRow>
				<NotAvailable />
			</BelowTitleRow>
		);
	// The start screen asked for ("New session" anywhere in the app), with its Where preset; else the app's own start.
	if (route.value.kind === "start")
		return (
			<BelowTitleRow>
				<Start key={route.value.place} place={route.value.place} />
			</BelowTitleRow>
		);
	// A session draws in the app's own frame.
	if (session !== undefined) return <RoutedSessionFrame key={session} route={route} session={session} />;
	if (focus === null)
		return (
			<BelowTitleRow>
				<Start place={root} />
			</BelowTitleRow>
		);
	return (
		<Inset>
			<HostedFocus pick={pick} route={route} target={focus} />
		</Inset>
	);
}

/** The focus's ordinary view in the main area, its ⋯ in the title bar, named there while the rail is out of view. */
function HostedFocus({
	target,
	route,
	pick,
}: {
	readonly target: Target;
	readonly route: ViewRoute<CodingRoute>;
	readonly pick: ViewPick;
}) {
	const title = <FocusTitle target={target} />;
	if (pick.kind === "loading") return <div className={styles.screen}>{title}</div>;
	if (pick.kind !== "view")
		return (
			<div className={styles.screen} data-coding-hosted="">
				{title}
				{pick.kind === "failed" ? <ErrorLine text={pick.error} /> : <NotAvailable />}
			</div>
		);
	return (
		<div className={`${styles.screen} ${styles.hostedFocus}`} data-coding-hosted="">
			{title}
			<ScreenMenu target={target} />
			<div className={`${styles.hosted} ${styles.hostedView}`} data-coding-hosted-view="">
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
