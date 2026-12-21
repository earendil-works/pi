// A conversation's committed rows shared by its views (`committed-rows.ts`): the transcript and the steps view at one
// detail level get one build per change of the items or the cards (the same array, the same row objects), another
// level its own; a level not shown keeps no tool cards the registry replaced since (GC), and builds again with them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { TableItem } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord, TranscriptItem } from "@earendil-works/pi-roam/v1/web";
import { collected } from "../../../test/until.ts";
import { sharedRows } from "../committed-rows.ts";
import type { ToolCardEntry } from "../contract.web.ts";
import type { ConversationModel } from "../conversation-model.ts";

const session = ids.session("session");

/** A conversation's items: a question and its answer (only the fields the rows read). */
function items(): readonly TranscriptItem[] {
	const entry = (id: number, kind: string, model: object): TranscriptItem => ({
		kind: "entry",
		entry: { id, conversationId: 1, kind, model: [model] } as unknown as EntryRecord,
	});
	return [
		entry(1, "pi.user", { role: "user", content: "hi", timestamp: 1 }),
		entry(2, "pi.assistant", {
			role: "assistant",
			content: [{ type: "text", text: "Hello." }],
			stopReason: "stop",
			timestamp: 2,
		}),
	];
}

/** A registry's tool cards: one card, its code a closure of its own. */
function cardsOf(): ReadonlyMap<string, TableItem<ToolCardEntry>> {
	const card = { hasResult: () => true };
	return new Map([["swap", { plugin: "swap-side", value: { tool: "swap", card } } as TableItem<ToolCardEntry>]]);
}

describe("a conversation's shared committed rows", () => {
	it("builds once per change for every view at one level; another level builds its own", () => {
		// The rows are built for the model by identity alone: no member of it is read.
		const model = {} as ConversationModel;
		const first = items();
		const transcript = sharedRows(model, first, undefined, session, 2);
		assert.equal(sharedRows(model, first, undefined, session, 2), transcript, "the steps view's: the same build");
		const terse = sharedRows(model, first, undefined, session, 1);
		assert.notEqual(terse, transcript, "another level, its own");
		const next = [...first];
		const after = sharedRows(model, next, undefined, session, 2);
		assert.notEqual(after, transcript, "new items, a new build");
		assert.ok(
			after.every((row, at) => row === transcript[at]),
			"over the same row cache: each unchanged row the same object",
		);
	});

	// Hot swap: each level's last build kept its cards strongly, so a level not shown now kept the tool cards of a
	// plugin applied since (its old code) for the conversation's life.
	it("keeps no cards the registry replaced since at a level not shown, and builds that level again with the new ones", async () => {
		const model = {} as ConversationModel;
		const shown = items();
		const kept = (() => {
			const first = cardsOf();
			const level2 = sharedRows(model, shown, first, session, 2);
			assert.equal(sharedRows(model, shown, first, session, 2), level2, "the same cards: the same build");
			sharedRows(model, shown, first, session, 3);
			return { cards: new WeakRef(first), level2 };
		})();
		// The person moved to level 3, where the cards changed (an apply), level 2 not shown since.
		const second = cardsOf();
		sharedRows(model, shown, second, session, 3);
		assert.ok(await collected([kept.cards]), "the replaced cards collected while the model lives");
		assert.notEqual(
			sharedRows(model, shown, second, session, 2),
			kept.level2,
			"level 2 built again with the new cards",
		);
		assert.notEqual(sharedRows(model, shown, undefined, session, 3), sharedRows(model, shown, second, session, 3));
	});
});
