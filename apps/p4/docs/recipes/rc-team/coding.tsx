// The team plugin in the coding app (its own registries, `/v1/web`): a "Teams" group in the rail listing the teams
// right below the rail's root (held by the section itself: the rail stays mounted, also in a phone's closed drawer; drawn
// through `RailRowView`, so each row opens and has the row menu); team rows' look (a group icon, and how many places
// they hold as the row's line); and a menu item on team rows opening the team's board. The message of the day needs nothing
// here: a thing kind with a Settings part, it shows on a place's Settings face like any other.
import type { ChildRow, WorkspaceId } from "@earendil-works/p4/v1";
import { GroupIcon, useMessages, useWorkspace } from "@earendil-works/p4/v1/web";
import {
	type CodingRailRow,
	type CodingRailSection,
	type RailAction,
	type RailModel,
	type RailRow,
	RailRowView,
} from "@earendil-works/p4/v1/web/coding";
import { BoardView, Team } from "./contract.ts";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";

/** What the group reads of the root, and a team row's line of its team: the children, whole and live. */
const CHILDREN = ["children"] as const;

/** The teams right below the root, each a rail row. */
function TeamsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const hold = useWorkspace(root, CHILDREN);
	if (hold.kind !== "ready") return null;
	return hold.held.data.children.rows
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
	const hold = useWorkspace(row.workspace, CHILDREN);
	return hold.kind === "ready" ? <span>{t("teamCount", hold.held.data.children.rows.length)}</span> : null;
}

/** The group in the rail, after Active and before Places. */
export const TEAMS_SECTION: CodingRailSection = {
	id: teamPlugin.id("teams"),
	title: messages.message("teams"),
	order: 20,
	section: TeamsSection,
};

/** Team rows' look. */
export const TEAM_ROWS: CodingRailRow = { kind: Team.name, icon: () => <GroupIcon />, line: TeamLine };

/** "Open its board" on team rows: a move to the team with its board view. */
export const OPEN_BOARD: RailAction = {
	id: teamPlugin.id("open-board"),
	title: messages.message("openBoard"),
	order: 60,
	appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Team.name,
	run: async (row, _ctx, links) =>
		links.open({ kind: "workspace", workspace: row.workspace }, { kind: "view", view: BoardView }),
};
