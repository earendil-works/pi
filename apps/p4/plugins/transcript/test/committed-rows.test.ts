// A conversation's committed rows shared by its views (`committed-rows.ts`): the transcript and the steps view at one
// detail level get one build per change of the items (the same array, the same row objects), another level its own.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { EntryRecord, TranscriptItem } from "@earendil-works/p4/v1/web";
import { sharedRows } from "../committed-rows.ts";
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
});
