// Where a session's work moves (`moveWork`, target §9, "Models and locations: one writer"; "Who is main"): a move of the
// main conversation, the one the agent thing's `main` names now, moves the session's default with it, in one move (the
// server places the folder once for both writes); any other conversation (the root once main moved off it, a
// subagent's) moves alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { moveWork } from "../move-work.ts";

/** An agent thing narrowed to Configure whose main conversation is `main`, its moves recorded. */
function configured(main: ConversationKey) {
	const moves: unknown[] = [];
	return {
		moves,
		configure: {
			main: { value: main },
			moveLocation: async (args: unknown) => {
				moves.push(args);
				return null;
			},
		},
	};
}

const AT = { machine: ids.thing("m1"), folder: ids.folder("/w") } as never;

describe("moveWork", () => {
	it("moves the session's default with the main conversation the agent thing names, a moved one too", async () => {
		const moved = ids.conversation("7");
		const { moves, configure } = configured(moved);
		await moveWork(configure, moved, AT, context);
		assert.deepEqual(
			moves,
			[{ conversation: moved, location: AT, andDefault: true }],
			"the session's default moves with the main conversation, in the one move",
		);
	});

	it("moves any other conversation alone: the root once main moved off it", async () => {
		const { moves, configure } = configured(ids.conversation("7"));
		await moveWork(configure, ROOT_CONVERSATION, AT, context);
		assert.deepEqual(moves, [{ conversation: ROOT_CONVERSATION, location: AT }]);
	});
});
