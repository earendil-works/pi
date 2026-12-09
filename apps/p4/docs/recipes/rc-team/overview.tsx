// The overview on every workspace (an all-workspace view) and the teams' home app: the workspaces right below, or the
// reader's topmost ones, each opening in its own view; the overview adds the built-in Share (its people; a Share
// holder's role menus, invites and links).
import { Button, Stack, Text } from "@earendil-works/elanor-react";
import { PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppProps,
	compareNames,
	Share,
	useMessages,
	useViewHost,
	useWatch,
	useWorkspace,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { messages } from "./messages.ts";

/** Every workspace's overview: the workspaces right below that the reader is present in, and who is here. */
export function Overview({ workspace }: WorkspaceViewProps<undefined>) {
	return (
		<Stack gap="medium">
			<Workspaces workspace={workspace} />
			<Share workspace={workspace} />
		</Stack>
	);
}

/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
	return <Workspaces workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />;
}

/** The workspaces right below `workspace` (`PI_WORKSPACE`: Pi), by name; a click opens one in its own view. */
function Workspaces({ workspace }: { readonly workspace: WorkspaceId }) {
	const held = useWorkspace(workspace, { follow: ["children"] }); // the level comes with the hold
	const level = useWatch(held.kind === "ready" ? held.ref.children : undefined); // whole, live
	const host = useViewHost();
	const { t } = useMessages(messages);
	if (held.kind === "denied") return <Text>{t("denied")}</Text>;
	if (level === undefined) return <Text>{t("loading")}</Text>;
	return (
		<Stack gap="xSmall">
			{[...level.rows].sort(compareNames).map((row) =>
				row.presence.kind === "present" ? (
					<Button
						key={row.workspace}
						hierarchy="tertiary"
						data-team-workspace={row.workspace}
						onClick={() => host.openTarget({ kind: "workspace", workspace: row.workspace })}
					>
						{row.name}
					</Button>
				) : (
					<Workspaces key={row.workspace} workspace={row.workspace} /> // inert: the places below it in its stead
				),
			)}
		</Stack>
	);
}
