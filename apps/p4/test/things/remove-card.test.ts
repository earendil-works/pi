// The agents' `remove` tool's card (`remove-card.ts`): "Removed a thing" for a call naming `thing`, "Removed a place"
// for `workspace` alone, from whole arguments or a settled script's cut text (cut short: by how it starts).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageData, SessionId } from "@earendil-works/p4/v1";
import type { CardCall } from "@earendil-works/p4/v1/web/transcript";
import { REMOVE_CARD, REMOVE_TOOL } from "../../plugins/harness/remove-card.ts";

const call = (args: CardCall["args"]): CardCall => ({
	name: REMOVE_TOOL,
	args,
	status: "done",
	session: "s1" as SessionId,
});

/** The card's verb's message key for `args`. */
const verb = (args: CardCall["args"]) => (REMOVE_CARD.describe!(call(args)).label.verb as MessageData).key;

describe("the remove card", () => {
	it("says a thing or a place, from whole arguments or a script's cut text", () => {
		assert.deepEqual(
			[
				verb({ kind: "object", value: { thing: "t1" } }),
				verb({ kind: "object", value: { workspace: "w1" } }),
				verb({ kind: "cut", text: '{"thing":"t1","workspace":"w1"}' }),
				verb({ kind: "cut", text: '{"workspace":"w1"}' }),
				verb({ kind: "cut", text: '{"thing":"t-a-very-long-id...' }),
			],
			["cardRemovedThing", "cardRemovedPlace", "cardRemovedThing", "cardRemovedPlace", "cardRemovedThing"],
		);
	});
});
