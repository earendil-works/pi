// The team plugin in the coding app (its own registries, `/v1/web`): a "Teams" group in the rail listing the teams
// right below the rail's root (held by its `Hold`, which the app's frame renders for the app's life, and drawn through
// `RailRowView`, so each row opens and has the row menu); team rows' look (a group icon, and how many places they hold
// as the row's line); a menu item on team rows opening the team's board; and a settings section over the message of the
// day, a standard one (the sheet draws the one in effect with its kind's Settings part).
import type { ChildRow, WorkspaceId } from "@earendil-works/p4/v1";
import {
	type CodingRailRow,
	type CodingRailSection,
	type CodingSettingsSection,
	GroupIcon,
	navigate,
	type RailAction,
	type RailModel,
	type RailRow,
	RailRowView,
	targetPath,
	useMessages,
	useWatch,
	useWorkspace,
} from "@earendil-works/p4/v1/web";
import { BoardView, MotdKind, Team } from "./contract.ts";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";

/** What the group's hold follows: the root's children. */
const CHILDREN = { follow: ["children"] } as const;

/** Holds the root's children for the app's life (the frame renders it, also while a phone's drawer is closed). */
function TeamsHold({ root }: { readonly root: WorkspaceId }) {
	useWorkspace(root, CHILDREN);
	return null;
}

/** The teams right below the root, each a rail row. */
function TeamsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const held = useWorkspace(root, CHILDREN);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined)?.rows ?? [];
	return children
		.filter((child) => child.kind === Team.name)
		.map((child) => <RailRowView key={child.workspace} model={model} row={teamRow(root, child)} />);
}

/** A team below the root as a rail row (its path from Pi: the root is Pi here, or the place opening with the app). */
function teamRow(root: WorkspaceId, child: ChildRow): RailRow {
	return {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [root, child.workspace],
		presence: child.presence,
	};
}

/** A team row's line: how many places it holds (its own children, held while the row shows). */
function TeamLine({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	const held = useWorkspace(row.workspace, CHILDREN);
	const children = useWatch(held.kind === "ready" ? held.ref.children : undefined);
	return children === undefined ? null : <span>{t("teamCount", children.rows.length)}</span>;
}

/** The group in the rail, after Active and before Places. */
export const TEAMS_SECTION: CodingRailSection = {
	id: teamPlugin.id("teams"),
	title: messages.message("teams"),
	order: 20,
	Section: TeamsSection,
	Hold: TeamsHold,
};

/** Team rows' look. */
export const TEAM_ROWS: CodingRailRow = { kind: Team.name, Icon: () => <GroupIcon />, Line: TeamLine };

/** "Open its board" on team rows: the team's address with its board view. */
export const OPEN_BOARD: RailAction = {
	id: teamPlugin.id("open-board"),
	title: messages.message("openBoard"),
	order: 60,
	appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Team.name,
	run: async (row) =>
		navigate(
			targetPath(row.path, { kind: "workspace", workspace: row.workspace }, { kind: "view", view: BoardView }),
		),
};

/** The message of the day in the coding app's settings, at the root and the places below it. */
export const MOTD_SECTION: CodingSettingsSection = {
	id: teamPlugin.id("motd"),
	title: messages.message("motdSection"),
	description: messages.message("motdLine"),
	order: 60,
	levels: ["root", "place"],
	type: "kind",
	kind: MotdKind,
};
