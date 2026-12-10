// The `subagent` tool's card words (`card-words.ts`), for a direct call and for a settled script's nested calls as the
// transcript reads them from code mode's list (`cards.ts`: short arguments parsed whole, a long call's cut): a script
// that stops two subagents (one archived), spawns one with a long task, sends and lists shows each call's own words,
// never "Listed subagents" for a call it can't read.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import type { EntryRecord } from "@earendil-works/p4/v1/web";
import type { CardCall } from "@earendil-works/p4/v1/web/transcript";
import { toolCallOf } from "../../transcript/cards.ts";
import type { CallRef } from "../../transcript/rows.ts";
import { wordsOf } from "../card-words.ts";

/** A settled code-mode call whose result lists `calls` (`[name, args as code mode keeps them]`). */
function script(calls: readonly (readonly [string, string])[]): CallRef {
	const listed = calls.map(([name, args], at) => ({ id: at + 1, name, args, status: "ok" }));
	const result = {
		id: 9,
		conversationId: 1,
		kind: "pi.tool-result",
		model: [{ role: "toolResult", toolCallId: "c1", content: [], isError: false, details: { calls: listed } }],
		data: { diagnostics: [] },
	} as unknown as EntryRecord;
	return {
		kind: "call",
		toolCall: "c1",
		name: "codemode",
		args: { code: "…" },
		entry: {} as EntryRecord,
		result,
		turn: undefined,
	};
}

/** A call's words: its verb's key and the agent it names. */
function words(call: CardCall): readonly [string, string | undefined] {
	const { verb, name } = wordsOf(call);
	return [verb.key, name];
}

describe("the subagent card's words", () => {
	it("name each of a script's calls by its own action, a long call's from its cut arguments", () => {
		const long = `{"action":"spawn","name":"reader","task":"${"read every file ".repeat(20)}…`;
		const settled = toolCallOf(
			script([
				["subagent", '{"action":"stop","name":"helper-3","archive":true}'],
				["subagent", '{"action":"stop","name":"helper-4"}'],
				["subagent", long],
				["subagent", '{"action":"send","to":"reader","message":"go"}'],
				["subagent", '{"action":"list"}'],
				["subagent", '{"name":"odd…'],
			]),
			undefined,
			undefined,
			"done",
			ids.session("s1"),
		);
		assert.deepEqual(settled.calls?.map(words), [
			["archivedAgent", "helper-3"],
			["stoppedAgent", "helper-4"],
			["spawned", "reader"],
			["messaged", "reader"],
			["listed", undefined],
			["called", undefined],
		]);
	});
});
