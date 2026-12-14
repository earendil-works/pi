// The hub app: drawn wherever a place on the address's path opens with it (a hub does from its first commit). Its rail
// lists the teams below its root (present ones are links by their ids, `useLinks`, reading nothing per row: each
// arrives where the team opens, the hub app unless its own Opens with names another; inert ones are named only); its
// main area shows the
// focus's own view by the view order, hosted with the rest of the app's piece, or a level's Settings under `~settings`.
// At the hub itself the window's title bar names it and holds its Settings button (`TitleBarTitle`, `TitleBarItem`).
// Named where no place opening with it is above the target (the switcher's pick), it can't show the target and says so
// (`AppCannotShow`).
import { Button, Link, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, type PathRow, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	AppCannotShow,
	type AppProps,
	ErrorLine,
	HostedView,
	Settings,
	type Target,
	useLinks,
	useMessages,
	useViewOrder,
	useWorkspace,
	type ViewRoute,
} from "@earendil-works/p4/v1/web";
import { TitleBarItem, TitleBarTitle } from "@earendil-works/p4/v1/web/chrome";
import { useMemo } from "react";
import { HubApp, Team } from "./contract.ts";
import type { HubMode } from "./hub-route.ts";
import { messages } from "./messages.ts";

/** The hub app: its rail and main area; with no place opening with it above, a line at home, else "can't show". */
export function HubAppView({ root, path, focus, route }: AppProps<HubMode>) {
	const { t } = useMessages(messages);
	if (root === null) return focus === null ? <Text>{t("noHub")}</Text> : <AppCannotShow app={HubApp} target={focus} />;
	return (
		<Stack direction="row" gap="medium">
			<Teams root={root} />
			<Main root={root} path={path} focus={focus} route={route} />
		</Stack>
	);
}

/**
 * The teams right below the hub, by name: a present one is a link to it (by its id: the page finds its path on
 * arrival), an inert one (on the way to a team below) is named; a hub that failed to load says why.
 */
function Teams({ root }: { readonly root: WorkspaceId }) {
	const links = useLinks();
	const hub = useWorkspace(root, CHILDREN);
	const level = hub.kind === "ready" ? hub.held.data.children : undefined;
	const teams = useMemo(
		() => (level === undefined ? [] : level.rows.filter((row) => row.kind === Team.name).sort(compareNames)),
		[level],
	);
	if (hub.kind === "failed") return <ErrorLine text={hub.error} />;
	if (hub.kind !== "ready") return null;
	return (
		<Stack gap="xSmall">
			{teams.map((row) =>
				row.presence.kind === "present" ? (
					<Link key={row.workspace} href={links.href({ kind: "workspace", workspace: row.workspace })}>
						{row.name}
					</Link>
				) : (
					<Text key={row.workspace}>{row.name}</Text>
				),
			)}
		</Stack>
	);
}

/** What the rail reads of the hub: its children, whole and live. */
const CHILDREN = ["children"] as const;

/**
 * The main area: a level's Settings under `~settings`; at the hub itself a prompt, the hub's name and its Settings
 * button in the window's title bar; else the focus's own view.
 */
function Main({
	root,
	path,
	focus,
	route,
}: {
	readonly root: WorkspaceId;
	readonly path: readonly PathRow[];
	readonly focus: Target | null;
	readonly route: ViewRoute<HubMode>;
}) {
	const { t } = useMessages(messages);
	if (route.value === "settings" && (focus === null || focus.kind === "workspace")) {
		const level = focus === null ? root : focus.workspace;
		return <Settings key={level} target={{ kind: "workspace", workspace: level }} />;
	}
	if (focus === null) {
		const name = path.at(-1)?.name ?? "";
		return (
			<>
				<TitleBarTitle title={name} />
				<TitleBarItem slot="trailing">
					<Button hierarchy="tertiary" data-team-gear onClick={() => route.go("settings")}>
						{t("settings")}
					</Button>
				</TitleBarItem>
				<Text>{t("pickOne", name)}</Text>
			</>
		);
	}
	return <Focused target={focus} route={route} />;
}

/** The focus's own view by the order (a team's board, a notebook's view), hosted; its Settings face if it has none. */
function Focused({ target, route }: { readonly target: Target; readonly route: ViewRoute<HubMode> }) {
	const { t } = useMessages(messages);
	const pick = useViewOrder(target, { where: "tab" });
	if (pick.kind === "loading") return null;
	if (pick.kind === "view") {
		return (
			<HostedView
				target={target}
				view={pick.shown.entry.id}
				piece={route.inner}
				onPiece={(piece, how) => (how === "push" ? route.go("main", piece) : route.replace("main", piece))}
			/>
		);
	}
	if (pick.kind === "settings" && (target.kind === "workspace" || target.kind === "thing")) {
		return <Settings target={target} />;
	}
	return <Text>{t("notAvailable")}</Text>;
}
