// A sent input back as the composer's value (`sent-value.ts`): the inverse of a send, by the places the input stored
// (words and chips in order, each mention its type, subject and label), never by reading the text: a stored place
// that no longer holds its words stays words; another entry has none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ExpandedMention, INPUT_ENTRY, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { EntryRecord } from "@earendil-works/pi-roam/v1/web";
import type { MentionTypeName } from "../contract.ts";
import { sentValue } from "../sent-value.ts";

const ANN = { kind: "person", person: ids.person("p1"), name: "Ann" } as const;

/** A mention of `label` at `at` in the said text, expanded to one block. */
const placed = (label: string, at: number): ExpandedMention => ({
	mention: {
		type: "test.note" as MentionTypeName,
		subject: { id: label },
		label,
		at,
		end: at + label.length + 1,
		outcome: "expanded",
	},
	content: [{ type: "text", text: `<mention label="${label}"/>` }],
});

/** The committed entry a send of `said` with `mentions` places. */
function entryOf(said: string, mentions: readonly ExpandedMention[]): EntryRecord {
	const draft = inputDraft(ANN, said, mentions);
	return {
		id: 1,
		conversationId: 1,
		kind: draft.entry.kind,
		data: draft.entry.data,
		model: [{ role: "user", content: draft.content, timestamp: 1 }],
	} as unknown as EntryRecord;
}

/** `value` without the chips' fresh ids. */
const withoutIds = (value: ReturnType<typeof sentValue>) =>
	value?.map((segment) => (typeof segment === "string" ? segment : { ...segment, id: "" }));

describe("sentValue", () => {
	it("inverts a send: its words and its mentions as chips, in order", () => {
		const value = sentValue(entryOf("@Plan and @Leo, look", [placed("Plan", 0), placed("Leo", 10)]));
		assert.deepEqual(withoutIds(value), [
			{ kind: "mention", id: "", label: "Plan", type: "test.note", subject: { id: "Plan" } },
			" and ",
			{ kind: "mention", id: "", label: "Leo", type: "test.note", subject: { id: "Leo" } },
			", look",
		]);
	});

	it("keeps words where a stored place doesn't hold its mention's words, and answers nothing for another entry", () => {
		assert.deepEqual(sentValue(entryOf("hi @Plan", [placed("Plan", 0)])), ["hi @Plan"]);
		const other = { ...entryOf("hi", []), kind: "pi.user" } as EntryRecord;
		assert.equal(sentValue(other), undefined);
		assert.equal(entryOf("hi", []).kind, INPUT_ENTRY);
	});
});
