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
	type SettingsTarget,
	type Target,
	useLocate,
	useMe,
	useNarrowViewport,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useRoute, useViewOrder, type ViewPick } from "@earendil-works/p4/v1/web/kit";
import { type ReactNode, useCallback, useEffect, useMemo, useState } from "react";
import { AppFrame } from "./app-frame.tsx";
import { type CodingRoute, INBOX, MAIN } from "./app-route.ts";
import styles from "./coding.module.css";
import { AppCommands } from "./commands.tsx";
import { RailView } from "./contract.web.ts";
import { useInbox } from "./inbox-data.ts";
import { InboxView } from "./inbox-view.tsx";
import {
	CanPinProvider,
	PendingRow,
	RailPinsProvider,
	RailRootProvider,
	type ShownPins,
	StartPlaceProvider,
	useRailModel,
} from "./rail-data.tsx";
import { RailFoot, type RailFootProps } from "./rail-foot.tsx";
import { RailInboxProvider } from "./rail-inbox.tsx";
import { FocusTitle } from "./screen-title.tsx";
import { RoutedSessionFrame } from "./session-frame.tsx";
import { codingManage, useSettingsExit } from "./settings-route.tsx";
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
	const openStart = useCallback((place: WorkspaceId) => route.go({ kind: "start", place }), [route]);
	// Where the start composer makes its session while it shows: the rail selects it.
	const [startPlace, setStartPlace] = useState<WorkspaceId>();
	const [pins, setPins] = useState<ShownPins>();
	const routedInbox = route.value.kind === "inbox";
	const pending = usePendingWorkspace(path, focus);
	const { model, frame, name } = useRailModel(railRoot, path, routedInbox ? null : focus, startPlace, pins, pending);
	const view = useMemo(() => <RailView model={model} />, [model]);
	const rail = (
		<RailPinsProvider shown={pins} report={setPins}>
			<PendingRow value={frame}>{view}</PendingRow>
		</RailPinsProvider>
	);
	const me = useMe();
	const person = me?.kind === "person" ? me.person : undefined;
	const inbox = useInbox(person);
	const narrow = useNarrowViewport();
	const railInbox = useMemo(() => {
		if (person === undefined) return undefined;
		const open = () => {
			// On a phone the move also dismisses the drawer, even at the same address.
			if (narrow || route.value.kind !== "inbox") route.go(INBOX);
			else if (route.value.request !== undefined) route.replace(INBOX);
		};
		return { open, count: inbox.count, current: routedInbox, narrow };
	}, [inbox.count, narrow, person, route, routedInbox]);
	// The rail's things switch, toggled in the foot.
	const { showThings, setShowThings } = model;
	const foot = useCallback(
		(frame: RailFootProps["frame"]) => (
			<RailFoot closeGlobal={closeGlobal} frame={frame} setShowThings={setShowThings} showThings={showThings} />
		),
		[closeGlobal, showThings, setShowThings],
	);
	return (
		<RailRootProvider value={railRoot}>
			<StartOpener.Provider value={openStart}>
				<StartPlaceProvider value={setStartPlace}>
					<RailInboxProvider value={railInbox}>
						<AppCommands focus={focus} path={path} railRoot={railRoot} route={route} />
						<AppFrame foot={foot} rail={rail} pending={pending === undefined ? undefined : { name }}>
							{routedInbox ? (
								person === undefined ? (
									<NotAvailable />
								) : (
									<InboxView
										back={() => route.replace(INBOX)}
										inbox={inbox}
										key={person}
										request={route.value.request}
										select={(request) => route.go({ kind: "inbox", request })}
									/>
								)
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

/**
 * While the host keeps this page, the address can already name another workspace. Read the host's very same Locate:
 * a held answer needs only its address corrected, not a flash of pending feedback. At an app root the focus is null.
 */
function usePendingWorkspace(path: readonly PathRow[], focus: Target | null): WorkspaceId | undefined {
	const address = useRoute();
	const asked = address.kind === "at" || address.kind === "target" ? address.target : undefined;
	const shown = focus === null ? path.at(-1)?.workspace : focus.kind === "workspace" ? focus.workspace : undefined;
	const other = asked?.kind === "workspace" && asked.workspace !== shown ? asked : undefined;
	const located = useLocate(other);
	return located.kind === "loading" ? other?.workspace : undefined;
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
	const close = useSettingsExit(focus, path.at(-1)?.workspace, route, hosted ? pick : undefined);
	if (root === undefined) return null;
	if (kind === "inbox") return { closeGlobal: undefined, content: null };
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
			<div
				className={styles.screen}
				data-coding-hosted=""
				data-coding-place-settings={overview.kind === "workspace" ? overview.workspace : undefined}
				data-coding-settings-split={detail === undefined ? undefined : ""}
				key={overview.kind === "workspace" ? overview.workspace : overview.thing}
			>
				{/* Keep each face's existing heading and navigation. */}
				<div className={styles.hosted} data-coding-hosted-settings={detail === undefined ? "" : undefined}>
					<Settings manage={codingManage(overview)} target={overview} />
				</div>
				{detail === undefined ? null : (
					<div
						className={styles.hosted}
						data-coding-hosted-settings=""
						data-coding-settings-detail={detail.thing}
						key={detail.thing}
					>
						<Settings manage={codingManage(detail)} target={detail} />
					</div>
				)}
			</div>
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
	if (route.value.kind === "message" && session === undefined) return <NotAvailable />;
	// The start screen asked for ("New session" anywhere in the app), with its Where preset; else the app's own start.
	if (route.value.kind === "start") return <Start key={route.value.place} place={route.value.place} />;
	// A session draws in the app's own frame.
	if (session !== undefined) return <RoutedSessionFrame key={session} route={route} session={session} />;
	if (focus === null) return <Start place={root} />;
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

/** The focus's ordinary view in the main area, named in the title bar while the rail is out of view. */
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
