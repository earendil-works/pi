// The hub app: drawn wherever a place on the address's path opens with it (a hub does from its first commit). Its rail
// lists the teams below its root (held by the app's frame for its whole life: present ones are app links built from
// the level it holds, `useAppLinks`, reading nothing per row; inert ones are named only); its main area shows the
// focus's own view by the view order, hosted with the rest of the app's piece, or a level's Settings under `~settings`.
// At the hub itself the window's title bar names it and holds its Settings button (`TitleBarTitle`, `TitleBarItem`).
// Named where no place opening with it is above the target (the switcher's pick), it can't show the target and says so
// (`AppCannotShow`).
import { Button, Link, Stack, Text } from "@earendil-works/elanor-react";
import type { PathRow, WorkspaceId } from "@earendil-works/p4/v1";
import { compareNames } from "@earendil-works/p4/v1";
import {
	AppCannotShow,
	type AppProps,
	HostedView,
	Settings,
	type Target,
	useAppLinks,
	useLinkHref,
	useMessages,
	useViewOrder,
	useWatch,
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
			<Teams root={root} path={path} />
			<Main root={root} path={path} focus={focus} route={route} />
		</Stack>
	);
}

/**
 * The teams right below the hub, by name: a present one is a link to it in this app, an inert one (on the way to a team
 * below) is named. The links come from what the app holds (the hub's path, its level), so the list reads nothing more.
 */
function Teams({ root, path }: { readonly root: WorkspaceId; readonly path: readonly PathRow[] }) {
	const linkTo = useAppLinks();
	const href = useLinkHref();
	const hub = useWorkspace(root, { follow: ["children"] });
	const level = useWatch(hub.kind === "ready" ? hub.ref.children : undefined);
	const teams = useMemo(() => (level?.rows ?? []).filter((row) => row.kind === Team.name).sort(compareNames), [level]);
	// The hub is on the path: the app's root.
	const hubPath = useMemo(() => {
		const ids = path.map((row) => row.workspace);
		return ids.slice(0, ids.indexOf(root) + 1);
	}, [path, root]);
	return (
		<Stack gap="xSmall">
			{teams.map((row) => {
				// A team's own Opens with isn't in the level's rows: none here, so the link stays in this app.
				const to =
					row.presence.kind === "present"
						? linkTo({
								target: { kind: "workspace", workspace: row.workspace },
								path: [...hubPath, row.workspace],
								opensWith: null,
							})
						: undefined;
				return to === undefined ? (
					<Text key={row.workspace}>{row.name}</Text>
				) : (
					<Link key={row.workspace} href={href(to)}>
						{row.name}
					</Link>
				);
			})}
		</Stack>
	);
}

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
				view={pick.shown.entry.view}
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
