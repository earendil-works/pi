// What moves on a board, on the server (`BoardMotion`): the relay of what everyone holding a board in one workspace
// does on it (cursors, items being drawn), as events. Each holder's object (`server.ts`) sends its
// caller's motion here, stamped with who they are, and hands out `motion`; nothing is stored, and a lost event is
// replaced by the next.

import {
	callerKeyOf,
	event,
	type FacetHost,
	method,
	type PiRoamPrincipal,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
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
export function serveMotion(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(BoardMotion, (_params, self) => {
		const motion = self.events<Motion>();
		const budget = motionBudget();
		return {
			motion,
			send: async (value) => {
				if (budget(value)) motion.emit(value);
				return null;
			},
		};
	});
}

/** How many motion events one caller sends a second at most on one board (a client sends about 30). */
export const MOTION_PER_SECOND = 60;

/**
 * Whether a motion may go now: `MOTION_PER_SECOND` a second per caller (its `who`), the rest of that second dropped,
 * so one caller can't flood every holder of the board. Kept here, on the board's relay, not on the caller's object: a
 * caller holding the board anew would otherwise start with a fresh budget. An end or a cancel always goes: a draft
 * whose end is dropped would stay on the others' boards.
 */
function motionBudget(): (value: Motion) => boolean {
	const spent = new Map<string, { second: number; sent: number }>();
	return (value) => {
		if (value.kind === "end" || value.kind === "cancel") return true;
		const now = Math.floor(Date.now() / 1000);
		// Last second's counts are of no use: dropped as the next comes, so the map holds the callers moving now.
		for (const [key, one] of spent) if (one.second !== now) spent.delete(key);
		const key = callerKeyOf(value.who);
		const one = spent.get(key) ?? { second: now, sent: 0 };
		one.sent++;
		spent.set(key, one);
		return one.sent <= MOTION_PER_SECOND;
	};
}
