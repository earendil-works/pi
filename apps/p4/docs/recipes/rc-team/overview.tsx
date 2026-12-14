// The overview on every workspace (an all-workspace view) and the teams' home app: the workspaces right below, or the
// reader's topmost ones, each a link opening it in its own view; the overview adds the built-in Share (its people; a
// Share holder's role menus, invites and links).
import { ButtonLink, Stack, Text } from "@earendil-works/elanor-react";
import { compareNames, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/p4/v1";
import {
	type AppProps,
	ErrorLine,
	Share,
	useLinks,
	useMessages,
	useWorkspace,
	type WorkspaceViewProps,
} from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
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

/** What a level reads: its children, whole and live, there with the hold's first answer. */
const CHILDREN = ["children"] as const;

/** The workspaces right below `workspace` (`PI_WORKSPACE`: Pi), by name; each a link to it in its own view. */
function Workspaces({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, CHILDREN);
	const links = useLinks();
	const { t } = useMessages(messages);
	const level = hold.kind === "ready" ? hold.held.data.children : undefined;
	// Sorted once per list: a change elsewhere in the page sorts nothing again.
	const rows = useMemo(() => (level === undefined ? [] : [...level.rows].sort(compareNames)), [level]);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <Text>{t("denied")}</Text>;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return (
				<Stack gap="xSmall">
					{rows.map((row) =>
						row.presence.kind === "present" ? (
							<ButtonLink
								key={row.workspace}
								hierarchy="tertiary"
								data-team-workspace={row.workspace}
								href={links.href({ kind: "workspace", workspace: row.workspace })}
							>
								{row.name}
							</ButtonLink>
						) : (
							<Workspaces key={row.workspace} workspace={row.workspace} /> // inert: the places below it in its stead
						),
					)}
				</Stack>
			);
	}
}
