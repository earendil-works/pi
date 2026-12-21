// The team plugin's line in a move's dialog (`moveOption`): a team moved under another workspace opens on its board
// there, offered only to a mover with Rename on the team itself (who may set what it opens with). Data only.
import {
	type Context,
	forbidden,
	type Host,
	type PiRoamPrincipal,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import type { MoveOption } from "@earendil-works/pi-roam/v1/web";
import { BoardView, Team } from "./contract.ts";
import { messages } from "./messages.ts";

/** The board option for moves of teams. */
export const opensOnBoard: MoveOption = {
	kinds: [Team.name],
	offer: async ({ workspace, host }, context) => {
		if (!(await mayRename(host, workspace, context))) return undefined;
		return {
			label: messages.message("opensOnBoard"),
			byDefault: false,
			run: async (ctx) => {
				const team = await host.get(Workspace, { workspace }, ctx);
				try {
					// Rename may be gone since the offer: the step then fails, saying so, never passes doing nothing.
					const rename = withTicks(team, "rename");
					if (rename === undefined) {
						throw forbidden(`team: no Rename on ${workspace} any more`, {
							message: messages.message("noRename"),
						});
					}
					await rename.setOpensWith({ opensWith: { kind: "view", view: BoardView } }, ctx);
				} finally {
					team.release();
				}
			},
		};
	},
};

/** Whether the person may rename `workspace` and set what it opens with (Rename there), read through `host` and let go. */
async function mayRename(host: Host<PiRoamPrincipal>, workspace: WorkspaceId, context: Context): Promise<boolean> {
	const there = await host.get(Workspace, { workspace }, context);
	try {
		return withTicks(there, "rename") !== undefined;
	} finally {
		there.release();
	}
}
