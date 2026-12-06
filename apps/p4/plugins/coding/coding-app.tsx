// The coding app (`p4.coding.app`, ERNDL-1275; target §20): anchored to Coding, it holds the rail's
// data for its whole life (`RailTreeProvider`) and draws the rail beside the main area, which follows the focus: the
// app's start (no focus: the path ends at Coding), a session's frame, a project's screen, anything else below Coding (a
// plain workspace, a thing, a person, a group) in its own view by the order, hosted with the rest of the app's piece;
// with its piece `~settings` (`app-route.ts`, ERNDL-1279), the settings screen of the focused workspace (Coding at the
// start), which every gear inside the app opens; with `~side/<part>`, a session's side pane on that entry (any other
// focus falls back to the main area). Named by `?app=` where no Coding is on the path, it draws its empty
// state.

import type { PathRow } from "@earendil-works/p4/v1";
import { SessionWorkspace, sessionOf, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppProps,
	HostedView,
	Settings,
	type Target,
	useMessages,
	useViewOrder,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { useEffect } from "react";
import { AppFrame, RailButton } from "./app-frame.tsx";
import { type CodingRoute, MAIN, SETTINGS } from "./app-route.ts";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";
import { ProjectScreen } from "./project-screen.tsx";
import { Rail } from "./rail.tsx";
import { RailTreeProvider } from "./rail-tree.tsx";
import { SessionFrame } from "./session-frame.tsx";
import { SettingsGear, SettingsOpener, ThingSettingsGear } from "./settings-gear.tsx";
import { SettingsScreen } from "./settings-screen.tsx";
import { type SideWidth, useSideWidth } from "./side-width.ts";
import { Start, StartGear } from "./start.tsx";

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingAppView({ root, path, focus, route }: AppProps<CodingRoute>) {
	const { t } = useMessages(messages);
	// The focus's own path row: the path ends at the focused workspace.
	const sessionFocus = focus?.kind === "workspace" && path.at(-1)!.kind === SessionWorkspace.name;
	// `~side` names a session's side pane: anything else has none (also with no Coding on the path), so the address
	// falls back to the main area in place.
	const straySide = route.value.kind === "side" && !sessionFocus;
	useEffect(() => {
		if (straySide) route.replace(MAIN);
	}, [straySide, route]);
	// The app's for its life: a width the device's storage refuses still holds as the person moves between sessions.
	const sideWidth = useSideWidth();
	if (root === null) return <Empty data="no-coding" text={t("noCoding")} />;
	const rootPath = path.slice(0, path.findIndex((row) => row.workspace === root) + 1);
	return (
		// One rail per root: another Coding's starts afresh.
		<RailTreeProvider focus={focus} key={root} path={path} rootPath={rootPath}>
			<SettingsOpener.Provider value={() => route.go(SETTINGS)}>
				<AppFrame
					rail={<Rail />}
					start={focus === null && route.value.kind === "main"}
					startActions={<StartGear root={root} />}
				>
					<Main
						focus={focus}
						path={path}
						root={root}
						route={route}
						sessionFocus={sessionFocus}
						sideWidth={sideWidth}
					/>
				</AppFrame>
			</SettingsOpener.Provider>
		</RailTreeProvider>
	);
}

/** The main area by the focus (`sessionFocus`: a session's; its frame gets the app's side pane width). */
function Main({
	root,
	path,
	focus,
	route,
	sessionFocus,
	sideWidth,
}: {
	readonly root: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<CodingRoute>;
	readonly sessionFocus: boolean;
	readonly sideWidth: SideWidth;
}) {
	if (route.value.kind === "settings" && (focus === null || focus.kind === "workspace")) {
		const level = focus === null ? root : focus.workspace;
		return <SettingsScreen key={level} level={level} />;
	}
	if (focus === null) return <Start path={path} root={root} />;
	if (focus.kind === "workspace") {
		if (sessionFocus)
			return (
				<SessionFrame
					key={focus.workspace}
					route={route}
					session={sessionOf(focus.workspace)}
					sideWidth={sideWidth}
				/>
			);
		if (path.at(-1)!.kind === Project.name)
			return <ProjectScreen key={focus.workspace} path={path} project={focus.workspace} />;
	}
	return <HostedFocus route={route} target={focus} />;
}

/**
 * The focus's own view by the order, as a tab resolves it, hosted with the rest of the app's piece, under a header with
 * its gear: a workspace's opens its settings screen in the app, a thing's its own Settings face; a person or a group
 * has none. A target whose order ends at Settings (a kind with no view) shows its Settings face under the header, as a
 * page or a tab does. Asked with `~settings` (a workspace's piece), it replaces it with the main area's.
 */
function HostedFocus({ target, route }: { readonly target: Target; readonly route: ViewRoute<CodingRoute> }) {
	const { t } = useMessages(messages);
	const pick = useViewOrder(target, { where: "tab" });
	// `~settings` names a level's screen: a thing, a person or a group has none, so the address falls back to the main
	// area in place (target §21: a piece that names nothing is replaced by the start).
	const settings = route.value.kind === "settings";
	useEffect(() => {
		if (settings) route.replace(MAIN);
	}, [settings, route]);
	return (
		<div className={styles.screen} data-coding-hosted="">
			<div className={styles.header}>
				<RailButton />
				<span className={styles.title} />
				{target.kind === "workspace" ? (
					<SettingsGear name={undefined} />
				) : target.kind === "thing" ? (
					<ThingSettingsGear target={target} />
				) : null}
			</div>
			{pick.kind === "loading" ? null : pick.kind === "settings" ? (
				target.kind === "workspace" || target.kind === "thing" ? (
					<div className={styles.hosted} data-coding-hosted-settings="">
						<Settings target={target} />
					</div>
				) : null
			) : pick.kind === "view" ? (
				<div className={styles.hosted} data-coding-hosted-view="">
					<HostedView
						onPiece={(piece, how) => (how === "push" ? route.go(MAIN, piece) : route.replace(MAIN, piece))}
						piece={route.inner}
						target={target}
						view={pick.shown.entry.view}
					/>
				</div>
			) : (
				<Empty data="not-available" text={t("notAvailable")} />
			)}
		</div>
	);
}
