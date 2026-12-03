// The coding app (`coding.app`, ERNDL-1275; target §20): anchored to Coding, it holds the rail's data for its whole
// life (`RailTreeProvider`) and draws the rail beside the main area, which follows the focus: the app's start (no
// focus: the path ends at Coding), a session's frame, a project's screen, anything else below Coding (a plain
// workspace, a thing, a person, a group) in its own view by the order, hosted with the rest of the app's piece. Named
// by `?app=` where no Coding is on the path, it draws its empty state.

import { IconButton } from "@earendil-works/elanor-react";
import { type PathRow, SessionWorkspace } from "@earendil-works/p4/v1";
import {
	type AppProps,
	HostedView,
	SettingsIcon,
	type Target,
	useMessages,
	useViewHost,
	useViewOrder,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { AppFrame, RailButton } from "./app-frame.tsx";
import styles from "./coding.module.css";
import { Project } from "./contract.ts";
import { Empty } from "./empty.tsx";
import { messages } from "./messages.ts";
import { ProjectScreen } from "./project-screen.tsx";
import { Rail } from "./rail.tsx";
import { RailTreeProvider } from "./rail-tree.tsx";
import { SessionFrame } from "./session-frame.tsx";
import { Start } from "./start.tsx";

/** The coding app: its frame with the rail and the main area by focus (see the file's head). */
export function CodingApp({ root, path, focus, route }: AppProps) {
	const { t } = useMessages(messages);
	if (root === null) return <Empty data="no-coding" text={t("noCoding")} />;
	const rootPath = path.slice(0, path.findIndex((row) => row.id === root) + 1);
	return (
		// One rail per root: another Coding's starts afresh.
		<RailTreeProvider focus={focus} key={root} path={path} rootPath={rootPath}>
			<AppFrame rail={<Rail />} start={focus === null}>
				<Main focus={focus} path={path} root={root} route={route} />
			</AppFrame>
		</RailTreeProvider>
	);
}

/** The main area by the focus. */
function Main({
	root,
	path,
	focus,
	route,
}: {
	readonly root: string;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<undefined>;
}) {
	if (focus === null) return <Start path={path} root={root} />;
	if (focus.kind === "workspace") {
		// The focus's own path row: the path ends at the focused workspace.
		const kind = path.at(-1)!.kind;
		if (kind === SessionWorkspace.name) return <SessionFrame key={focus.workspace} session={focus.workspace} />;
		if (kind === Project.name) return <ProjectScreen key={focus.workspace} path={path} project={focus.workspace} />;
	}
	return <HostedFocus route={route} target={focus} />;
}

/**
 * The focus's own view by the order, as a tab resolves it, hosted with the rest of the app's piece; where the order
 * ends at Settings (a thing whose kind has no view), a gear opening the focus's own Settings face.
 */
function HostedFocus({ target, route }: { readonly target: Target; readonly route: ViewRoute<undefined> }) {
	const { t } = useMessages(messages);
	const pick = useViewOrder(target, { where: "tab" });
	const host = useViewHost();
	return (
		<div className={styles.screen} data-coding-hosted="">
			<div className={styles.header}>
				<RailButton />
			</div>
			{pick.kind === "loading" ? null : pick.kind === "view" ? (
				<div className={styles.hosted} data-coding-hosted-view="">
					<HostedView
						onPiece={(piece, how) =>
							how === "push" ? route.go(undefined, piece) : route.replace(undefined, piece)
						}
						piece={route.inner}
						target={target}
						view={pick.shown.entry.view}
					/>
				</div>
			) : pick.kind === "settings" ? (
				<IconButton
					aria-label={t("settings")}
					data-coding-focus-settings=""
					hierarchy="tertiary"
					onClick={() => host.openTarget(target, "settings")}
				>
					<SettingsIcon />
				</IconButton>
			) : (
				<Empty data="not-available" text={t("notAvailable")} />
			)}
		</div>
	);
}
