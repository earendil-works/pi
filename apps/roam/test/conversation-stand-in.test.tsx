// A session's conversations on page stand-ins (`test/conversation-stand-in.ts`): the page holds `AgentConversation` on
// the session's stand-in worker host and reads Durable's own view of the main conversation, an answer written into it
// arriving live; the reader's ticks are the case's (Read alone: no Send); a call is recorded and answered by the case.
// Each conversation is followed as the worker follows it: its first value is the conversation's (a branch never reads
// "no such conversation" first), Durable's window as of its first hold (60 answers: the newest 50 and `before`), a key
// that was no conversation once is looked up again at a later hold; a page closing while a first lookup waits on the
// harness leaves nothing unhandled; closing a page with a session's hold still out (its frames gated, or a hold in use)
// reports nothing: the page and the server close before the workers. The probe's writes (a streaming answer, its
// commit, a follow-up queued while a run goes on) arrive live.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, sessionOf, until, withTicks } from "@earendil-works/pi-roam/v1";
import type { ConversationKey } from "@earendil-works/pi-roam/v1/harness";
import { AgentConversation } from "@earendil-works/pi-roam/v1/sessions";
import { ids, ROOT_CONVERSATION } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type ConversationView, type LiveState, useAction, useHeld } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { type ConversationStandIn, conversationStandIn } from "./conversation-stand-in.ts";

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
		// The harness closes also when the page's close throws (its errors), after the page.
		const previous = conversations;
		conversations = undefined;
		try {
			await page?.close(context);
		} finally {
			page = undefined;
			await previous?.close(context);
		}
	});

	it("serves Durable's view of the main conversation, an answer written arriving live", async () => {
		conversations = await conversationStandIn(session, context);
		await conversations.writes.answer({ text: "first" }, context);
		page = await pageStandIns({ serve: [conversations.standIn], answers: () => null }, context);
		page.render(<Feed conversation={ROOT_CONVERSATION} />);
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
						params: { session, conversation: ROOT_CONVERSATION },
						args: { parts: ["hi"], whenBusy: "steer", requestId: "r1" },
					},
				],
			),
		);
		assert.deepEqual(page.errors, []);
	});

	it("writes as the browser tests' probe does: an answer streaming in pi.live, then committed; a follow-up queued while a run goes on", async () => {
		conversations = await conversationStandIn(session, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		/** The live answer's text, the queued inputs' count and the committed answers. */
		function Live() {
			const held = useHeld(AgentConversation, { session, conversation: ROOT_CONVERSATION }, VIEW);
			if (held.kind !== "ready") return <p data-feed="">{held.kind}</p>;
			const view = held.held.data.view as ConversationView;
			const live = view.docs["pi.live"] as LiveState | undefined;
			const inbox = view.docs["pi.inbox"] as { items: unknown[] } | undefined;
			const partial = live?.generation?.message?.content
				.map((part) => (part.type === "text" ? part.text : ""))
				.join("");
			return <p data-feed="">{`${partial ?? "-"} ${inbox?.items.length ?? 0} ${answers(view) || "-"}`}</p>;
		}
		page.render(<Live />);
		await waitFor(() => assert.equal(feed(), "- 0 -"));
		await conversations.probe.stream({ text: "Half an answer", deltas: 1, commit: false }, context);
		await waitFor(() => assert.equal(feed(), "Half an answer 0 -", "the partial answer in pi.live"));
		await conversations.probe.stream({ text: "Whole", deltas: 1 }, context);
		await waitFor(() => assert.equal(feed(), "- 0 Whole", "committed, the partial gone"));
		await conversations.probe.busy({ on: true }, context);
		await conversations.probe.queue(
			{ text: "later", from: { kind: "person", person: ids.person("leo"), name: "Leo" } },
			context,
		);
		await waitFor(() => assert.equal(feed(), "- 1 Whole", "queued while the run goes on"));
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

	it("gives a branch's first value as the branch, never as no such conversation", async () => {
		conversations = await conversationStandIn(session, context);
		const branch = await conversations.writes.branch({}, context);
		await conversations.writes.answer({ conversation: branch, text: "a" }, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		const seen = await firstView(page, branch);
		assert.ok(seen !== null, "the branch on its first value");
		assert.equal(seen.entries.length, 1);
		assert.deepEqual(page.errors, []);
	});

	it("gives Durable's window as of the first hold: of 60 answers the newest 50 and `before`", async () => {
		conversations = await conversationStandIn(session, context);
		for (let n = 0; n < 60; n++) await conversations.writes.answer({ text: `a${n}` }, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		const { harness } = conversations;
		const durable = await harness.observeConversation(
			(await harness.root(context)).id,
			{ advance: () => {}, end: () => {} },
			context,
		);
		durable.detach();
		const seen = await firstView(page, ROOT_CONVERSATION);
		assert.deepEqual(
			[seen?.entries.length, seen?.before],
			[durable.value.entries.length, durable.value.before],
			"Durable's own window",
		);
		assert.deepEqual(page.errors, []);
	});

	it("looks a key up again at a later hold: a branch made after a miss is read", async () => {
		conversations = await conversationStandIn(session, context);
		// The key the session's next branch gets: another session's first branch's (both harnesses count alike).
		const probe = await conversationStandIn(sessionOf(ids.workspace("other")), context);
		const key = await probe.writes.branch({}, context);
		await probe.close(context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		assert.equal(await firstView(page, key), null, "no such conversation yet");
		await page.close(context);
		const branch = await conversations.writes.branch({}, context);
		assert.equal(branch, key);
		await conversations.writes.answer({ conversation: branch, text: "b" }, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		assert.equal((await firstView(page, key))?.entries.length, 1, "the branch, read");
		assert.deepEqual(page.errors, []);
	});

	it("leaves nothing unhandled when the page and the harness close while a first lookup waits", async (t) => {
		conversations = await conversationStandIn(session, context);
		const branch = await conversations.writes.branch({}, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		const { harness } = conversations;
		// A commit held open: the branch's lookup waits behind it.
		const entered = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const commit = harness.commit(async () => {
			entered.resolve();
			await finish.promise;
		}, context);
		await entered.promise;
		const looking = Promise.withResolvers<void>();
		const lookup = harness.conversation.bind(harness);
		t.mock.method(harness, "conversation", (...args: Parameters<typeof lookup>) => {
			looking.resolve();
			return lookup(...args);
		});
		const unhandled: unknown[] = [];
		const note = (reason: unknown) => void unhandled.push(reason);
		process.on("unhandledRejection", note);
		t.after(() => void process.off("unhandledRejection", note));
		const read = firstView(page, branch).catch(() => null);
		await looking.promise;
		await page.close(context);
		const closing = conversations.close(context);
		finish.resolve();
		await Promise.all([closing, commit, read]);
		await new Promise((resolve) => setImmediate(resolve));
		assert.deepEqual(unhandled, []);
		page = undefined;
		conversations = undefined;
	});

	it("reports nothing when a page closes with a session's hold drawn and its frames held back", async () => {
		conversations = await conversationStandIn(session, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		page.render(<Feed conversation={ROOT_CONVERSATION} />);
		await waitFor(() => assert.equal(feed(), " sends"));
		page.frames.gate("");
		await page.close(context);
		assert.deepEqual(page.errors, []);
		page = undefined;
	});

	it("reports nothing when a page closes with a session's hold in use", async () => {
		conversations = await conversationStandIn(session, context);
		page = await pageStandIns({ serve: [conversations.standIn] }, context);
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const using = page.host
			.root(async (ctx) => {
				const conversation = withTicks(
					await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }),
					"read",
				)!;
				await until(conversation.view, () => true, ctx);
				started.resolve();
				await finish.promise;
			}, context)
			// The page's close ends the hold under it.
			.catch(() => undefined);
		await started.promise;
		await page.close(context);
		finish.resolve();
		await using;
		assert.deepEqual(page.errors, []);
		page = undefined;
	});
});

/** The first value of conversation `conversation`'s view as the page holds it (`null`: no conversation). */
function firstView(page: PageStandIns, conversation: ConversationKey) {
	return page.host.root(async (ctx) => {
		const held = withTicks(await ctx.get(AgentConversation, { session, conversation }), "read")!;
		// Durable's view (`unknown` on the contract).
		return (await until(held.view, () => true, ctx)) as ConversationView | null;
	}, context);
}
