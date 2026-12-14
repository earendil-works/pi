// A session's conversations on page stand-ins (`test/conversation-stand-in.ts`): the page holds `AgentConversation` on
// the session's stand-in worker host and reads Durable's own view of the main conversation, an answer written into it
// arriving live; a branch's view is followed from its first hold; the reader's ticks are the case's (Read alone: no
// Send); a call is recorded and answered by the case; the close stops every view and the harness.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf } from "@earendil-works/p4/v1";
import type { ConversationKey } from "@earendil-works/p4/v1/harness";
import { AgentConversation } from "@earendil-works/p4/v1/sessions";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { useAction, useHeld } from "@earendil-works/p4/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ConversationStandIn, conversationStandIn, MAIN } from "./conversation-stand-in.ts";

const session = sessionOf(ids.workspace("release-notes"));
const VIEW = ["view"] as const;

/** The texts of the assistant's answers in Durable's view `view`, in order. */
function answers(view: unknown): string {
	const entries = (view as { entries?: { model?: { role: string; content: { type: string; text?: string }[] }[] }[] })
		?.entries;
	return (entries ?? [])
		.flatMap((entry) => entry.model ?? [])
		.filter((message) => message.role === "assistant")
		.flatMap((message) => message.content.filter((part) => part.type === "text").map((part) => part.text))
		.join("|");
}

/** Conversation `conversation`'s answers and whether the reader may send, as the page holds it. */
function Feed({ conversation }: { readonly conversation: ConversationKey }) {
	const feed = useHeld(AgentConversation, { session, conversation }, VIEW);
	const action = useAction(feed.kind === "ready" ? feed.held : undefined);
	if (feed.kind !== "ready") return <p data-feed="">{feed.kind}</p>;
	const send = feed.held.can.send;
	return (
		<>
			<p data-feed="">{`${answers(feed.held.data.view)} ${send === undefined ? "reads" : "sends"}`}</p>
			{send === undefined ? null : (
				<button
					data-send=""
					onClick={() =>
						void action.run((ctx) => send.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r1" }, ctx))
					}
					type="button"
				/>
			)}
		</>
	);
}

const feed = () => document.querySelector("[data-feed]")?.textContent;

describe("a session's conversations on page stand-ins", () => {
	let page: PageStandIns | undefined;
	let conversations: ConversationStandIn | undefined;

	afterEach(async () => {
		await page?.close(context);
		await conversations?.close(context);
	});

	it("serves Durable's view of the main conversation, an answer written arriving live", async () => {
		conversations = await conversationStandIn(session, context);
		await conversations.writes.answer({ text: "first" }, context);
		page = await pageStandIns({ serve: [conversations.standIn], answers: () => null }, context);
		page.render(<Feed conversation={MAIN} />);
		await waitFor(() => assert.equal(feed(), "first sends"));
		await conversations.writes.answer({ text: "second" }, context);
		await waitFor(() => assert.equal(feed(), "first|second sends"));
		await page.user.click(document.querySelector<HTMLElement>("[data-send]")!);
		await waitFor(() =>
			assert.deepEqual(
				page!.log.calls.map(({ method, params, args }) => ({ method, params, args })),
				[
					{
						method: "submit",
						params: { session, conversation: MAIN },
						args: { parts: ["hi"], whenBusy: "steer", requestId: "r1" },
					},
				],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("follows a branch's view from its first hold, for a reader with Read alone", async () => {
		conversations = await conversationStandIn(session, context, ["read"]);
		const branch = await conversations.writes.branch({}, context);
		await conversations.writes.answer({ text: "on the branch", conversation: branch }, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		page.render(<Feed conversation={branch} />);
		await waitFor(() => assert.equal(feed(), "on the branch reads"));
		assert.deepEqual(page.errors, []);
	});
});
