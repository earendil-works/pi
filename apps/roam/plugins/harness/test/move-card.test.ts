// The agents' `move` tool's card (`move-card.ts`): "Moved a thing" for a call naming `thing`, "Moved a place" for one
// naming `workspace`, from whole arguments, or by whether a settled script's cut text (no longer JSON) names `thing`,
// whichever order the model wrote the keys in.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageData, SessionId } from "@earendil-works/pi-roam/v1";
import type { CardCall } from "@earendil-works/pi-roam/v1/web/transcript";
import { MOVE_CARD, MOVE_TOOL } from "../move-card.ts";

const call = (args: CardCall["args"]): CardCall => ({
	name: MOVE_TOOL,
	args,
	status: "done",
	session: "s1" as SessionId,
});

/** The card's verb's message key for `args`. */
const verb = (args: CardCall["args"]) => (MOVE_CARD.describe!(call(args)).verb as MessageData).key;

describe("the move card", () => {
	it("says a thing or a place, from whole arguments or whether a script's cut text names `thing`", () => {
		assert.deepEqual(
			[
				verb({ kind: "object", value: { thing: "t1", to: "w1" } }),
				verb({ kind: "object", value: { workspace: "w2", to: "w1" } }),
				verb({ kind: "cut", text: '{"to":"w1","thing":"t-a-very-long-id...' }),
				verb({ kind: "cut", text: '{"workspace":"w-a-very-long-id...' }),
			],
			["cardMovedThing", "cardMovedPlace", "cardMovedThing", "cardMovedPlace"],
		);
	});
});
