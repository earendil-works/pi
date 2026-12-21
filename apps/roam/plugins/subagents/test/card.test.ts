// The subagent tools' card words (`card-words.ts`), for a script's nested calls as the transcript hands them to a card
// (`CardCall`: the tool's name, short arguments parsed whole, a long call's cut, as code mode keeps it for display): a
// script that stops two subagents (one archived), spawns one with a long task, sends and lists shows each call's own
// words, by its tool, and no name for a call whose name it can't read.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonObject } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { CardArgs, CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { wordsOf } from "../card-words.ts";
import { type SubagentAction, subagentTool } from "../names.ts";

/** A settled call of the subagent tool of `action` with `args`. */
function call(action: SubagentAction, args: CardArgs): CardCall {
	return { name: subagentTool(action), args, status: "done", session: ids.session("s1") };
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
	it("name each of a script's calls by its own tool, a long call's agent from its cut arguments", () => {
		const long = `{"name":"reader","task":"${"read every file ".repeat(20)}…`;
		const calls = [
			call("stop", whole({ name: "helper-3", archive: true })),
			call("stop", whole({ name: "helper-4" })),
			call("spawn", cut(long)),
			call("send", whole({ to: "reader", message: "go" })),
			call("list", whole({})),
			call("spawn", cut('{"name":"odd…')),
		];
		assert.deepEqual(calls.map(words), [
			["archivedAgent", "helper-3"],
			["stoppedAgent", "helper-4"],
			["spawned", "reader"],
			["messaged", "reader"],
			["listed", undefined],
			["spawnedUnnamed", undefined],
		]);
	});
});
