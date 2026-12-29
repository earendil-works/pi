// The team plugin in the coding app (its own registries, `/v1/web/coding`): a "Teams" group in the rail listing the teams
// right below the rail's root (the root's level as the rail holds it, `model.source.useLevel`: one hold the tree shares,
// kept while the rail stays mounted, also in a phone's closed drawer; refused it says so, failed its words; drawn through
// `RailRowView`, so each row opens and has the row menu); team rows' look (a group icon, and a line from the row's own
// facts, holding nothing); a menu item on team rows opening the team's board; and sub-teams nested under an active team
// row (`CodingRailRowExtensions`).
import { SideNavigation } from "@earendil-works/elanor-react";
import type { ChildRow, WorkspaceId } from "@earendil-works/pi-roam/v1";
import { ErrorLine, GroupIcon, useMessages, useWorkspace } from "@earendil-works/pi-roam/v1/web";
import {
	type CodingRailRow,
	type CodingRailRowExtension,
	type CodingRailRowExtensionProps,
	type CodingRailSection,
	type RailAction,
	type RailModel,
	type RailRow,
	RailRowView,
} from "@earendil-works/pi-roam/v1/web/coding";
import { BoardView, Team } from "./contract.ts";
import { messages } from "./messages.ts";
import { teamPlugin } from "./plugin.ts";
import { Unavailable } from "./unavailable.tsx";

/** The teams right below the root, each a rail row (the rail's own rows of its root's level, its full paths). */
function TeamsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const level = model.source.useLevel(root, model.rootPath);
	switch (level.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <Unavailable why={level.why} />;
		case "failed":
			return <ErrorLine text={level.error} />;
		case "ready":
			return model
				.level(level.value)
				.places.filter((row) => row.kind === "workspace" && row.workspaceKind === Team.name)
				.map((row) => <RailRowView key={row.workspace} model={model} row={row} />);
	}
}

/**
 * A team row's line, from the row's own facts (a line holding something would hold per row for as long as the rail
 * shows it): "On the way" for a team the reader is only on the path through, to a team below.
 */
function TeamLine({ row }: { readonly row: RailRow }) {
	const { t } = useMessages(messages);
	return row.kind === "workspace" && row.presence.kind === "inert" ? <span>{t("onTheWay")}</span> : null;
}

/** The group in the rail, after Pinned and before Places. */
export const TEAMS_SECTION: CodingRailSection = {
	slot: "body",
	part: teamPlugin.id("teams"),
	title: messages.message("teams"),
	order: 20,
	component: TeamsSection,
};

/** Team rows' look. */
export const TEAM_ROWS: CodingRailRow = { kind: Team.name, icon: () => <GroupIcon />, line: TeamLine };

/** "Open its board" on team rows: a move to the team with its board view. */
export const OPEN_BOARD: RailAction = {
	id: teamPlugin.id("open-board"),
	title: messages.message("openBoard"),
	order: 70,
	appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Team.name,
	run: async (row, _ctx, links) =>
		links.open({ kind: "workspace", workspace: row.workspace }, { kind: "view", view: BoardView }),
};

/** A team's children as rail rows: a child workspace's row shape, its path from the team. */
function childTeamRow(parent: RailRow & { readonly kind: "workspace" }, child: ChildRow): RailRow {
	return {
		kind: "workspace",
		workspace: child.workspace,
		workspaceKind: child.kind,
		name: child.name,
		path: [...parent.path, child.workspace],
		presence: child.presence,
		access: child.presence.kind === "present" ? child.presence.access : undefined,
	};
}

const CHILDREN = ["children"] as const;

/**
 * Sub-teams nested under the active team's row in the tree, through `RailRowView`, as `CodingRailRowExtensions` draws
 * them: the row below is one level deeper than the row it belongs to, and the row's own menu, link and mark come from
 * the rail's model.
 */
function SubTeamsBelow({ row, model, active }: CodingRailRowExtensionProps) {
	const level = useWorkspace(active && row.kind === "workspace" ? row.workspace : undefined, CHILDREN);
	if (!active || row.kind !== "workspace" || level.kind !== "ready") return null;
	const children = level.held.data.children.rows.filter((child) => child.kind === Team.name);
	return (
		<>
			{children.map((child) => (
				<SideNavigation.Item key={child.workspace}>
					<RailRowView model={model} row={childTeamRow(row, child)} />
				</SideNavigation.Item>
			))}
		</>
	);
}

/** Related team rows around a team's row in the tree; `before` would draw a parent row above it the same way. */
export const TEAM_RELATIVES: CodingRailRowExtension = {
	id: teamPlugin.id("related-teams"),
	order: 10,
	appliesTo: (row) => row.kind === "workspace" && row.workspaceKind === Team.name,
	after: SubTeamsBelow,
};
