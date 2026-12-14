// The team plugin in the coding app (its own registries, `/v1/web/coding`): a "Teams" group in the rail listing the teams
// right below the rail's root (the root's level as the rail holds it, `model.source.useLevel`: one hold the tree shares,
// kept while the rail stays mounted, also in a phone's closed drawer; refused it says so, failed its words; drawn through
// `RailRowView`, so each row opens and has the row menu); team rows' look (a group icon, and a line from the row's own
// facts, holding nothing); and a menu item on team rows opening the team's board.
import { Text } from "@earendil-works/elanor-react";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { ErrorLine, GroupIcon, useMessages } from "@earendil-works/p4/v1/web";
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

/** The teams right below the root, each a rail row (the rail's own rows of its root's level, its full paths). */
function TeamsSection({ root, model }: { readonly root: WorkspaceId; readonly model: RailModel }) {
	const { t } = useMessages(messages);
	const level = model.source.useLevel(root, model.rootPath);
	switch (level.kind) {
		case "loading":
			return null;
		case "unavailable":
			return <Text>{level.why ?? t("notAvailable")}</Text>;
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
