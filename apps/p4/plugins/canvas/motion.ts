// What moves on a board, on the server (`BoardMotion`): the relay of what everyone holding a board in one workspace
// does on it (cursors, items being drawn, items being dragged), as events. Each holder's object (`server.ts`) sends its
// caller's motion here, stamped with who they are, and hands out `motion`; nothing is stored, and a lost event is
// replaced by the next.

import { event, type FacetHost, method, type P4Principal, WorkspaceId } from "@earendil-works/p4/v1";
import { BoardId, Motion } from "./contract.ts";
import { canvasPlugin } from "./plugin.ts";

/**
 * One board's motion in one workspace: what everyone holding it there does on it (`motion`), and `send`, which each
 * holder's object calls with its caller's motion. Per workspace: a board linked in two shows each workspace's people
 * only to that workspace's, as `here` does.
 */
export const BoardMotion = canvasPlugin.local("motion", {
	version: 1,
	params: { workspace: WorkspaceId, board: BoardId },
	members: { motion: event(Motion), send: method(Motion) },
});

/** Serves `BoardMotion` on `host`. */
export function serveMotion(host: FacetHost<P4Principal>): void {
	host.serve(BoardMotion, (_params, self) => {
		const motion = self.events<Motion>();
		return {
			motion,
			send: async (value) => {
				motion.emit(value);
				return null;
			},
		};
	});
}
