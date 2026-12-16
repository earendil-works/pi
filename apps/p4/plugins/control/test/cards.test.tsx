// The switch tool's card (`cards.tsx`, `SWITCH_CARD`): its words from the call's whole arguments, the one plugin by
// name or how many, on or off, while it runs and once it is done; a failed call (refused, not delivered everywhere)
// says so; arguments kept only cut say plugins switched without naming them.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { MessageData, MessageParam, SessionId } from "@earendil-works/p4/v1";
import type { CallStatus, CardArgs, CardCall } from "@earendil-works/p4/v1/web/transcript";
import { SWITCH_CARD } from "../cards.tsx";
import { SWITCH_TOOL } from "../tool-names.ts";

/** The card's words for a call with `args` in `status`: its message's key and arguments. */
function words(args: CardArgs, status: CallStatus): { key: string; params: MessageParam[] } {
	const call: CardCall = { name: SWITCH_TOOL, args, status, session: "s1" as SessionId };
	const verb = SWITCH_CARD.describe!(call).verb as MessageData;
	return { key: verb.key, params: verb.params };
}

describe("the switch card", () => {
	it("names one plugin or counts them, on or off, running or done; a failure or cut arguments say so", () => {
		const one: CardArgs = { kind: "object", value: { plugins: ["pi.ssh"], on: false } };
		const three: CardArgs = { kind: "object", value: { plugins: ["a.one", "a.two", "a.three"], on: true } };
		assert.deepEqual(
			[
				words(one, "running"),
				words(one, "done"),
				words(three, "running"),
				words(three, "done"),
				words(one, "error"),
				words({ kind: "cut", text: '{"plugins":["pi.ssh",' }, "done"),
			],
			[
				{ key: "cardTurningOff", params: ["pi.ssh", 1] },
				{ key: "cardTurnedOff", params: ["pi.ssh", 1] },
				{ key: "cardTurningOn", params: ["a.one", 3] },
				{ key: "cardTurnedOn", params: ["a.one", 3] },
				{ key: "cardSwitchFailed", params: [] },
				{ key: "cardSwitched", params: [] },
			],
		);
	});
});
