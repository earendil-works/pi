// The agents' `remove` tool's card (`remove-card.ts`): "Deleted a thing" for a call naming `thing`, "Deleted a place"
// for `workspace` alone, from whole arguments, or by how a settled script's cut text (no longer JSON) starts.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageData, SessionId } from "@earendil-works/pi-roam/v1";
import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { REMOVE_CARD, REMOVE_TOOL } from "../remove-card.ts";

const call = (args: CardCall["args"]): CardCall => ({
	name: REMOVE_TOOL,
	args,
	status: "done",
	session: "s1" as SessionId,
});

/** The card's verb's message key for `args`. */
const verb = (args: CardCall["args"]) => (REMOVE_CARD.describe!(call(args)).verb as MessageData).key;

describe("the remove card", () => {
	it("says a thing or a place, from whole arguments or how a script's cut text starts", () => {
		assert.deepEqual(
			[
				verb({ kind: "object", value: { thing: "t1" } }),
				verb({ kind: "object", value: { workspace: "w1" } }),
				verb({ kind: "cut", text: '{"thing":"t-a-very-long-id...' }),
				verb({ kind: "cut", text: '{"workspace":"w-a-very-long-id...' }),
			],
			["cardRemovedThing", "cardRemovedPlace", "cardRemovedThing", "cardRemovedPlace"],
		);
	});
});
