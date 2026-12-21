// The overview on every workspace (an all-workspace view) and the teams' home app: the workspaces right below, or the
// reader's topmost ones, each a link opening it in its own view; the overview adds the built-in Share (its people; a
// Share holder's role menus, invites and links).
import { ButtonLink, Stack, Text } from "@earendil-works/elanor-react";
import { type ChildRow, compareNames, PI_WORKSPACE, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import {
	type AppProps,
	ErrorLine,
	Share,
	useLinks,
	useMessages,
	useWorkspace,
	type WorkspaceViewProps,
} from "@earendil-works/pi-roam/v1/web";
import { useMemo } from "react";
import { messages } from "./messages.ts";
import { Unavailable } from "./unavailable.tsx";

/** What the overview and a level read: the children, whole and live, there with the hold's first answer. */
export const CHILDREN = ["children"] as const;

/**
 * Every workspace's overview: the workspaces right below that the reader is present in (its host holds the workspace
 * with its children, `read: CHILDREN`), and who is here.
 */
export function Overview({ workspace, held }: WorkspaceViewProps<typeof CHILDREN>) {
	return (
		<Stack gap="medium">
			<Rows rows={held.data.children.rows} />
			<Share workspace={workspace} />
		</Stack>
	);
}

/** Home (no path): the reader's topmost workspaces (Pi's children); elsewhere, the ones below the path's workspace. */
export function TeamsHome({ path }: AppProps) {
	return <Workspaces workspace={path.at(-1)?.workspace ?? PI_WORKSPACE} />;
}

/** The workspaces right below `workspace` (`PI_WORKSPACE`: Pi), held here with their states said. */
function Workspaces({ workspace }: { readonly workspace: WorkspaceId }) {
	const hold = useWorkspace(workspace, CHILDREN);
	const { t } = useMessages(messages);
	switch (hold.kind) {
		case "loading":
			return <Text>{t("loading")}</Text>;
		case "unavailable":
			return <Unavailable why={hold.why} />;
		case "failed":
			return <ErrorLine text={hold.error} />;
		case "ready":
			return <Rows rows={hold.held.data.children.rows} />;
	}
}

/** Workspaces by name, each a link to it in its own view; an inert one gives the places below it in its stead. */
function Rows({ rows }: { readonly rows: readonly ChildRow[] }) {
	const links = useLinks();
	// Sorted once per list: a change elsewhere in the page sorts nothing again.
	const sorted = useMemo(() => [...rows].sort(compareNames), [rows]);
	return (
		<Stack gap="xSmall">
			{sorted.map((row) =>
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
