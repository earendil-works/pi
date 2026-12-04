// The hub app: drawn wherever a hub is on the address's path. Its rail lists the hub's teams (held by the app's frame
// for its whole life); its main area hosts the focused team's board, or the focused level's Settings in its own piece (`~settings`).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import {
	type AppProps,
	compareNames,
	HostedView,
	Settings,
	SettingsButton,
	useMessages,
	useViewHost,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { Team } from "./contract.ts";
import type { HubMode } from "./hub-route.ts";
import { messages } from "./messages.ts";

/** The hub app: the teams below its root, the focus's board or its settings screen. */
export function HubApp({ root, focus, route }: AppProps<HubMode>) {
	const host = useViewHost();
	const { t } = useMessages(messages);
	const hub = useWorkspace(root ?? undefined, { follow: ["children"] }); // its root's level (none: Pi's, unused)
	const level = useWatch(hub.kind === "ready" ? hub.ref.children : undefined); // whole, live
	const teams = (level?.rows ?? []).filter((row) => row.kind === Team.name).sort(compareNames);
	if (root === null) return <Text>{t("noHub")}</Text>; // named where no hub is on the path
	const at = focus?.kind === "workspace" ? focus.workspace : root;
	return (
		<Stack direction="row" gap="medium">
			<Stack gap="xSmall">
				{teams.map((row) => (
					<Button
						key={row.id}
						hierarchy="tertiary"
						onClick={() => host.openTarget({ kind: "workspace", workspace: row.id })}
					>
						{row.name}
					</Button>
				))}
				<Button hierarchy="tertiary" data-team-gear onClick={() => route.go("settings")}>
					{t("settings")}
				</Button>
			</Stack>
			{route.value === "settings" ? (
				<Settings target={{ kind: "workspace", workspace: at }} /> // the level's screen: the coding app's is flat
			) : focus === null ? (
				<Stack gap="small">
					<Text>{t("pickOne")}</Text>
					<SettingsButton workspace={root} />
				</Stack>
			) : (
				focus.kind === "workspace" && (
					<HostedView
						target={focus}
						view="team.board"
						piece={route.inner}
						onPiece={(piece, how) => (how === "push" ? route.go("main", piece) : route.replace("main", piece))}
					/>
				)
			)}
		</Stack>
	);
}
