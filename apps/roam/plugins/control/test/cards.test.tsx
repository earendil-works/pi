// The control tools' cards (`cards.tsx`): the switch's words from the call's whole arguments, the one plugin by name or
// how many, on or off, while it runs and once it is done; a failed call (refused, not delivered everywhere) says so;
// arguments kept only cut say plugins switched without naming them. A plugin source change names the source its
// arguments give (an install, a removal, an update or a retry of one), and says it plainly without one.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
// Runs in a page: what it calls comes from a component's module.
import "@earendil-works/pi-roam/v1/testing/component";
import type { MessageData, MessageParam, SessionId } from "@earendil-works/pi-roam/v1";
import type { CallStatus, CardArgs, CardCall, ToolCard } from "@earendil-works/pi-roam/v1/web/transcript";

import { INSTALL_CARD, REMOVE_CARD, RETRY_CARD, SWITCH_CARD, UPDATE_CARD } from "../cards.tsx";
import { SWITCH_TOOL } from "../tool-names.ts";

/** `card`'s words for a call with `args` in `status`: its message's key and arguments. */
function words(
	args: CardArgs,
	status: CallStatus,
	card: ToolCard = SWITCH_CARD,
): { key: string; params: MessageParam[] } {
	const call: CardCall = { name: SWITCH_TOOL, args, status, session: "s1" as SessionId };
	const verb = card.describe!(call).verb as MessageData;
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
				{ key: "cardTurningOff", params: ["pi.ssh"] },
				{ key: "cardTurnedOff", params: ["pi.ssh"] },
				{ key: "cardTurningOnMany", params: [3] },
				{ key: "cardTurnedOnMany", params: [3] },
				{ key: "cardSwitchFailed", params: [] },
				{ key: "cardSwitched", params: [] },
			],
		);
	});
});

describe("the plugin source cards", () => {
	// Opus, ERNDL-1737 5a/5b review (S4): every source card said "a plugin", never which.
	it("name the source the call gives, running and done; a failure, or no source (Update all), say it plainly", () => {
		const polls: CardArgs = { kind: "object", value: { source: "npm:@acme/polls" } };
		assert.deepEqual(
			[
				words(polls, "running", INSTALL_CARD),
				words(polls, "done", INSTALL_CARD),
				words(polls, "done", REMOVE_CARD),
				words(polls, "running", UPDATE_CARD),
				words(polls, "done", RETRY_CARD),
				words(polls, "error", INSTALL_CARD),
				words({ kind: "object", value: {} }, "done", UPDATE_CARD),
				words({ kind: "cut", text: '{"source":"npm:' }, "done", REMOVE_CARD),
			],
			[
				{ key: "cardInstallingSource", params: ["npm:@acme/polls"] },
				{ key: "cardInstalledSource", params: ["npm:@acme/polls"] },
				{ key: "cardRemovedSource", params: ["npm:@acme/polls"] },
				{ key: "cardUpdatingSource", params: ["npm:@acme/polls"] },
				{ key: "cardRetriedSource", params: ["npm:@acme/polls"] },
				{ key: "cardInstallFailed", params: [] },
				{ key: "cardUpdated", params: [] },
				{ key: "cardRemoved", params: [] },
			],
		);
	});
});
