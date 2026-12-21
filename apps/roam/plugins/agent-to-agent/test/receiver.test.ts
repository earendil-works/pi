// The receiver's section (`receiver.ts`), rendered as the harness renders it: in the main conversation while its agent
// may reply (`send` callable); never in another conversation (a subagent's, even one whose allowlist named the tools),
// nor while `send` isn't callable, nor before the settings name the main conversation.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { agentTool, BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import type { ConversationId } from "@earendil-works/pi-roam/v1/worker";
import type { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { MessagesKind } from "../contract.ts";
import { RECEIVER_TEXT, receiverSection } from "../receiver.ts";

const MAIN = 1 as ConversationId;
const SUBAGENT = 7 as ConversationId;
const SEND = agentTool(MessagesKind.name, "send");

/** Settings naming `MAIN` the main conversation (the fields the section doesn't read left out). */
const SETTINGS = { known: true, ended: false, main: conversationKey(MAIN) } as SessionSettings;

/** The section rendered for `conversation` with `callable` tools, the settings `settings`. */
async function rendered(
	settings: SessionSettings | undefined,
	conversation: ConversationId,
	callable: readonly string[],
): Promise<string | undefined> {
	const section = receiverSection({ value: settings });
	// The fields the section reads of the request's input.
	const input = { conversationId: conversation, agent: { callable: callable.map((name) => ({ name })) } } as never;
	return (await section.render(input, context)) as string | undefined;
}

describe("the receiver's section", () => {
	it("is in the main conversation while send is callable", async () => {
		assert.equal(await rendered(SETTINGS, MAIN, [SEND]), RECEIVER_TEXT);
	});

	it("is in no other conversation: a subagent's, its tools named or not", async () => {
		assert.equal(await rendered(SETTINGS, SUBAGENT, [SEND]), undefined);
	});

	it("is gone while send isn't callable, and before the settings are known", async () => {
		assert.equal(await rendered(SETTINGS, MAIN, []), undefined);
		assert.equal(await rendered(undefined, MAIN, [SEND]), undefined);
	});
});
