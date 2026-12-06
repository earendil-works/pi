// The team plugin's line in a move's dialog (`moveOption`): a team moved under another workspace opens on its board
// there, offered only to a mover with Rename at the destination (who may set what it opens with). Data only.
import {
	type Context,
	type Host,
	type P4Principal,
	type ViewId,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import type { MoveOption } from "@earendil-works/p4/v1/web";
import { Team } from "./contract.ts";
import { messages } from "./messages.ts";

/** The team kind's board (its `views` in contract.ts): the view id named here. */
const BOARD = "@earendil-works/p4-team.board" as ViewId;

/** The board option for moves of teams. */
export const opensOnBoard: MoveOption = {
	kinds: [Team.name],
	offer: async ({ workspace, to, host }, context) => {
		if (!(await mayRename(host, to, context))) return undefined;
		return {
			label: messages.message("opensOnBoard"),
			byDefault: false,
			run: async (ctx) => {
				const there = await host.get(Workspace, { workspace: to }, ctx);
				try {
					await withTicks(there, "rename")?.setWorkspaceView({ workspace, view: BOARD }, ctx);
				} finally {
					there.release();
				}
			},
		};
	},
};

/** Whether the person may rename and set views in `to` (Rename there), read through `host` and let go. */
async function mayRename(host: Host<P4Principal>, to: WorkspaceId, context: Context): Promise<boolean> {
	const there = await host.get(Workspace, { workspace: to }, context);
	try {
		return withTicks(there, "rename") !== undefined;
	} finally {
		there.release();
	}
}
