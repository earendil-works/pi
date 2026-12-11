// The `subagent` tool's card words (`card-words.ts`), for a direct call and for a script's nested calls as the
// transcript hands them to a card (`CardCall`: short arguments parsed whole, a long call's cut, as code mode keeps it
// for display): a script that stops two subagents (one archived), spawns one with a long task, sends and lists shows
// each call's own words, never "Listed subagents" for a call it can't read.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonObject } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import type { CardArgs, CardCall } from "@earendil-works/p4/v1/web/transcript";
import { wordsOf } from "../card-words.ts";

/** A settled call of the `subagent` tool with `args`. */
function call(args: CardArgs): CardCall {
	return { name: "subagent", args, status: "done", session: ids.session("s1") };
}

/** Arguments parsed whole. */
const whole = (value: JsonObject): CardArgs => ({ kind: "object", value });

/** Arguments cut (a long call's, as code mode keeps them). */
const cut = (text: string): CardArgs => ({ kind: "cut", text });

/** A call's words: its verb's key and the agent it names. */
function words(each: CardCall): readonly [string, string | undefined] {
	const { verb, name } = wordsOf(each);
	return [verb.key, name];
}

describe("the subagent card's words", () => {
	it("name each of a script's calls by its own action, a long call's from its cut arguments", () => {
		const long = `{"action":"spawn","name":"reader","task":"${"read every file ".repeat(20)}…`;
		const calls = [
			call(whole({ action: "stop", name: "helper-3", archive: true })),
			call(whole({ action: "stop", name: "helper-4" })),
			call(cut(long)),
			call(whole({ action: "send", to: "reader", message: "go" })),
			call(whole({ action: "list" })),
			call(cut('{"name":"odd…')),
		];
		assert.deepEqual(calls.map(words), [
			["archivedAgent", "helper-3"],
			["stoppedAgent", "helper-4"],
			["spawned", "reader"],
			["messaged", "reader"],
			["listed", undefined],
			["called", undefined],
		]);
	});
});
