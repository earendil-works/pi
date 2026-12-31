// `AgentConversation` on a session's worker (ERNDL-1267 tests 1 to 4; the sessions plugin serves it): admitted from the
// caller's answer on the session's agent thing, the real `SessionAccess` of the sessions plugin on a test server the
// worker links to (Read gives the view, earlier pages and images; Send the submit, with Read; Stop the abort and a
// compaction's cancel, with Read; Configure Read; a withholding cuts a held feed live; an archived session admits
// nobody); nobody gets the system prompt, in the view (its documents too) or a page, of the main
// conversation or a later one, and the model's context keeps it; one Durable observation per conversation however many
// people read it, and a reload of the harness plugin while it is followed fails nothing; conversations by key (the main
// one, a later one, a key of none); images as references in the view and in pages, their bytes through `image`; a send
// recorded with its person as the author (ERNDL-1485), a request id each sender's own, the session's own worker and the
// server refused; to a working agent a send steers or queues as its sender chose (`whenBusy`); a queued message taken
// back by its sender alone (never a Stop holder), the rest of the queue running; a compaction asked by hand (Configure:
// an Editor's, never a Participant's) summarizes with the asker's instructions and places its summary, and is answered
// once it ended: refused when there is nothing to summarize, and with the error when its summary fails; one asked by
// hand at a time; a running compaction cancelled (Stop): a background one or one asked by hand stops alone (the run
// going on to its answer, the `compact` call answering, nothing stopped), a blocking one stops the run as a Stop does;
// one ended already, or a task that is no compaction of the conversation, is left (a running run answers, nothing
// stopped).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import type { Message } from "@earendil-works/pi-ai";
import {
	AssistantEntry,
	CompactionEntry,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PiRoamPrincipal,
	type RefState,
	type SessionId,
	SystemEntry,
	UserEntry,
	until,
	type WithTicks,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { conversationKey, INPUT_ENTRY, inputChat } from "@earendil-works/pi-roam/v1/harness";
import { ids, ROOT_CONVERSATION, refused, within } from "@earendil-works/pi-roam/v1/testing";
import {
	type CompactionStatus,
	type ConversationView,
	fauxAssistantMessage,
	LiveDoc,
	type LiveState,
	ROOT_CONVERSATION_ID,
	type SubmissionId,
} from "@earendil-works/pi-roam/v1/worker";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";
import {
	FAUX,
	type HarnessWorld,
	harnessFacet,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { serveAgentConversation } from "../agent-conversation.ts";
import { digestText, MAX_DIGEST_MESSAGES } from "../chat.ts";
import {
	AgentConversation,
	type AgentThingId,
	type ChatData,
	ChatEntry,
	type EntriesPage,
	type ImageReference,
} from "../contract.ts";
import { StopsDoc } from "../stop.ts";
import { type SessionsServer, sessionsServer } from "./sessions.ts";

/** The sessions plugin's worker facet as far as this file tests it: `AgentConversation` alone. */
const CONVERSATIONS = {
	name: "pi.sessions",
	facet: defineFacet((host) => serveAgentConversation(host)),
};

let s: SessionsServer;
let w: HarnessWorld;
let session: SessionId;
let agent: AgentThingId;

beforeEach(async () => {
	s = await sessionsServer(context);
	session = await s.session("Robot");
	agent = await s.agentOf(session);
	w = await harnessWorld(context, {
		session,
		server: s.n.host,
		facets: [CONVERSATIONS],
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER] }),
		settings: SETTINGS,
	});
});

afterEach(async () => {
	await w.close(context);
	await s.close();
});

/** A feed granted Read and Send. */
type Reader = WithTicks<typeof AgentConversation, ["read", "send"]>;

/** Runs `fn` with `principal` holding the feed of `conversation` on the worker, granted Read and Send. */
function feeding<T>(
	principal: PiRoamPrincipal,
	fn: (feed: Reader, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	conversation = ROOT_CONVERSATION,
): Promise<T> {
	return w.host.root(
		async (ctx) => {
			const feed = await ctx.get(AgentConversation, { session, conversation }, { readyTimeout: 2000 });
			const reader = withTicks(feed, "read", "send");
			assert.ok(reader !== undefined, "granted Read and Send");
			return fn(reader, ctx);
		},
		context,
		{ principal },
	);
}

/** What `principal` is granted on the main conversation's feed, sorted; `undefined` when denied. */
async function grantedTo(principal: PiRoamPrincipal): Promise<string[] | undefined> {
	try {
		return await w.host
			.root(
				async (ctx) => [
					...(
						await ctx.get(AgentConversation, { session, conversation: ROOT_CONVERSATION }, { readyTimeout: 2000 })
					).granted,
				],
				context,
				{ principal },
			)
			.then((granted) => granted.sort());
	} catch {
		return undefined;
	}
}

/** The view once it has `count` entries. */
async function viewWith(feed: Reader, count: number, ctx: Ctx<PiRoamPrincipal>) {
	const value = await until(
		feed.view,
		(view) => view !== null && (view as ConversationView).entries.length >= count,
		within(`a view of ${count} entries`, ctx),
	);
	return value as ConversationView;
}

describe("admission by the agent thing's ticks", () => {
	it("a Viewer gets the view, pages and images; a Participant also Send and Stop (abort, cancelCompaction); an Editor also Configure's compact", async () => {
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		const reading = ["entries", "image", "read", "view"];
		const writing = [
			"abort",
			"cancelCompaction",
			"entries",
			"image",
			"read",
			"returned",
			"send",
			"sendNow",
			"stop",
			"submit",
			"take",
			"view",
			"withdraw",
		];
		await s.n.role(session, agent, person, "viewer");
		assert.deepEqual(await grantedTo(ann), reading);
		await s.n.role(session, agent, person, "participant");
		assert.deepEqual(await grantedTo(ann), writing);
		await s.n.role(session, agent, person, "editor");
		assert.deepEqual(await grantedTo(ann), [...writing, "compact", "configure"].sort());
	});

	it("a None row cuts a held feed live; an archived session admits nobody", async () => {
		const ann = await s.n.person("Ann");
		const person = { kind: "person", person: ann.person } as const;
		await feeding(ann, async (feed, ctx) => {
			await s.n.role(session, agent, person, "none");
			await until(
				feed.state,
				(state: RefState) => state.kind === "failed" && state.cause.kind === "denied",
				within("the feed denied", ctx),
			);
		});
		await s.n.role(session, agent, person, undefined);
		assert.ok((await grantedTo(ann))?.includes("view"));
		await s.n.things.setArchived({ parent: s.n.pi, workspace: session, archived: true }, context);
		assert.equal(await grantedTo(ann), undefined);
	});
});

describe("the system prompt", () => {
	it("nobody gets the system prompt: not in the view, live or as it opens, nor in a page; the model's context has it", async () => {
		const harness = await w.harness(context);
		const child = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const say = (id: typeof child.id, words: string) =>
			harness.durable.commit(
				(tx) =>
					tx.appendEntry(SystemEntry, id, {
						model: [{ role: "system", content: words, sections: { files: words }, timestamp: 1 }],
					}),
				context,
			);
		// The mapping never sees who reads: one role stands for all.
		const ann = await s.n.person("Ann");
		await s.n.role(session, agent, { kind: "person", person: ann.person }, "viewer");
		for (const id of [ROOT_CONVERSATION_ID, child.id]) {
			await say(id, "SECRET at first");
			await w.host.root(
				async (ctx) => {
					const at = { session, conversation: conversationKey(id) };
					const feed = withTicks(await ctx.get(AgentConversation, at, { readyTimeout: 2000 }), "read");
					assert.ok(feed !== undefined, "granted Read");
					const opened = (await until(
						feed.view,
						(view) => view !== null,
						within("the view", ctx),
					)) as ConversationView;
					const count = opened.entries.length;
					await say(id, "SECRET changed");
					const live = await until(
						feed.view,
						(view) => (view as ConversationView).entries.length > count,
						within("the change", ctx),
					);
					const page = await feed.entries({ limit: 100 }, ctx);
					assert.equal(page.items.length, count + 1, "every entry is there");
					assert.ok(!JSON.stringify([opened, live, page]).includes("SECRET"), "viewer gets no prompt");
				},
				context,
				{ principal: ann },
			);
			const { messages } = await (await harness.durable.conversation(id, context))!.context(context);
			assert.ok(JSON.stringify(messages).includes("SECRET changed"), "the model's context has it");
		}
	});

	it("a run's own prompt is in nothing sent: the view's entries and documents, a page, its entry read alone", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r1" }, ctx);
			await harness.durable.waitForIdle(ctx);
			// The input, the prompt the run rendered, the answer.
			const view = await viewWith(feed, 3, ctx);
			const { id } = view.entries.find(SystemEntry.is)!;
			const alone = await feed.entries({ minEntry: id, maxEntry: id, limit: 1 }, ctx);
			assert.equal(alone.items.length, 1);
			const sent = JSON.stringify([view, await feed.entries({ limit: 100 }, ctx), alone]);
			// By line: a document could hold a section's text without its tag.
			const { messages } = await (await harness.durable.root(ctx)).context(ctx);
			const lines = messages
				.flatMap((message) => (message.role === "system" ? Object.values(message.sections ?? {}) : []))
				.flatMap((section) => section?.split("\n") ?? [])
				.filter((line) => line.length > 40);
			assert.ok(lines.length > 0, "the run rendered a prompt");
			for (const line of lines) assert.ok(!sent.includes(JSON.stringify(line).slice(1, -1)), line);
		});
	});
});

describe("one follow per conversation", () => {
	it("ten readers make one Durable observation", async () => {
		const harness = await w.harness(context);
		const observed = countObservations(harness);
		const people = await Promise.all(Array.from({ length: 10 }, (_, i) => s.n.person(`P${i}`)));
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		await feeding(people[0]!, (feed, ctx) => feed.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r1" }, ctx));
		// A holder follows the view while it holds the feed: that one let go.
		observed.count = 0;
		// All ten hold at once: each waits until every one has the view before it lets go.
		const all = Promise.withResolvers<void>();
		let seen = 0;
		await Promise.all(
			people.map((person) =>
				feeding(person, async (feed, ctx) => {
					await viewWith(feed, 2, ctx);
					if (++seen === people.length) all.resolve();
					await all.promise;
				}),
			),
		);
		assert.equal(observed.count, 1);
	});

	it("a reload of the harness plugin while the view is followed fails nothing, and the view continues", async () => {
		const ann = await s.n.person("Ann");
		FAUX.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two")]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			await viewWith(feed, 2, ctx);
			await w.reload((await harnessFacet(ctx)).name, ctx);
			await feed.submit({ parts: ["second"], whenBusy: "steer", requestId: "r2" }, ctx);
			const view = (await until(
				feed.view,
				(value) => answers(value as ConversationView | null) === 2,
				within("the second answer", ctx),
			)) as ConversationView;
			assert.deepEqual(
				view.entries.filter(({ kind }) => kind !== SystemEntry.kind).map(({ kind }) => kind),
				[INPUT_ENTRY, AssistantEntry.kind, INPUT_ENTRY, AssistantEntry.kind],
			);
			assert.equal(feed.state.value.kind, "live");
		});
		assert.deepEqual(w.errors, []);
	});
});

describe("conversations by key", () => {
	it("the main conversation and a later one by key; a key of no conversation answers null and refuses", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const child = await harness.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		await harness.durable.commit(
			(tx) =>
				tx.appendEntry(UserEntry, child.id, { model: [{ role: "user", content: "in the child", timestamp: 1 }] }),
			context,
		);
		await feeding(
			ann,
			async (feed, ctx) => {
				const view = await viewWith(feed, 1, ctx);
				assert.equal(view.conversation.id, child.id);
			},
			conversationKey(child.id),
		);
		await feeding(
			ann,
			async (feed, ctx) => {
				assert.equal(await until(feed.view, () => true, ctx), null);
				await assert.rejects(feed.entries({ limit: 10 }, ctx), /no conversation 99/);
				await assert.rejects(
					feed.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r9" }, ctx),
					/no conversation 99/,
				);
			},
			ids.conversation("99"),
		);
		await feeding(ann, async (feed, ctx) => {
			const view = (await until(feed.view, (value) => value !== null, ctx)) as ConversationView;
			assert.equal(view.conversation.id, ROOT_CONVERSATION_ID);
		});
	});
});

describe("images as references", () => {
	it("a view and a page carry references, never bytes; image answers a part's bytes", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const screenshot = pngOf(2_000_000, 1280, 720);
		// 60 entries, ten of them with a 2 MB screenshot: the view's window is the newest 50.
		await harness.durable.commit(async (tx) => {
			for (let i = 0; i < 60; i++) {
				const content =
					i % 6 === 0
						? [
								{ type: "text" as const, text: `shot ${i}` },
								{ type: "image" as const, data: screenshot, mimeType: "image/png" },
							]
						: `message ${i}`;
				await tx.appendEntry(UserEntry, ROOT_CONVERSATION_ID, {
					model: [{ role: "user", content, timestamp: i }],
				});
			}
		}, context);
		await feeding(ann, async (feed, ctx) => {
			const view = await viewWith(feed, 50, ctx);
			assert.ok(JSON.stringify(view).length < 200 * 1024, "the window weighs under 200 KiB");
			const shown = view.entries.find((entry) => Array.isArray(entry.model?.[0]?.content))!;
			const reference = (shown.model![0]!.content as unknown[])[1] as ImageReference;
			assert.deepEqual(
				{ ...reference, ref: undefined },
				{ type: "image", mimeType: "image/png", ref: undefined, width: 1280, height: 720 },
			);
			const bytes = await feed.image(reference.ref, ctx);
			assert.equal(Buffer.from(bytes).toString("base64"), screenshot);
			const page = (await feed.entries(
				{ maxEntry: ids.entry(view.entries[0]!.id - 1), limit: 10 },
				ctx,
			)) as EntriesPage;
			assert.equal(page.items.length, 10);
			assert.ok(JSON.stringify(page).length < 20 * 1024, "the page carries references");
			assert.equal(page.more, false);
			await assert.rejects(feed.image({ kind: "entry", entry: shown.id, message: 0, part: 0 }, ctx), /no image/);
		});
	});
});

describe("a queued input's images", () => {
	it("travel as references in the view's queue; image answers their bytes while queued", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
		]);
		const shot = pngOf(100_000, 64, 32);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			const root = (await harness.durable.conversation(ROOT_CONVERSATION_ID, ctx))!;
			await root.submit(
				{
					type: "input",
					whenBusy: "followUp",
					content: [{ type: "image", data: shot, mimeType: "image/png" }],
				},
				ctx,
			);
			const view = (await until(
				feed.view,
				(value) => queued(value as ConversationView | null).length === 1,
				within("the queued input", ctx),
			)) as ConversationView;
			const reference = (queued(view)[0]!.content as ImageReference[])[0]!;
			assert.equal(reference.ref.kind, "queued");
			assert.deepEqual([reference.width, reference.height], [64, 32]);
			assert.equal(Buffer.from(await feed.image(reference.ref, ctx)).toString("base64"), shot);
			gate.resolve();
		});
	});
});

describe("who sends", () => {
	it("a person's send records them as its author, by id and name, the model reading their sender block", async () => {
		const ann = await s.n.person("Ann");
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r1" }, ctx);
			const input = (await viewWith(feed, 1, ctx)).entries.find(({ kind }) => kind === INPUT_ENTRY);
			assert.deepEqual(
				{ data: input?.data, content: input?.model?.[0]?.content },
				{
					data: { author: { kind: "person", person: ann.person, name: "Ann" } },
					content: [
						{ type: "text", text: `<sender kind="person" person="${ann.person}" name="Ann"/>` },
						{ type: "text", text: "hi" },
					],
				},
				"Ann's send recorded with her as the author",
			);
		});
	});

	// Astra, round 1 (must 1): the feed is one object per person, shared by their sign-ins; a send recorded the name of
	// the sign-in that made it, not the caller's.
	it("a send records its own caller's name: another sign-in of the same person, renamed since, sends as itself", async () => {
		const ann = await s.n.person("Ann");
		const phone = { ...ann, signIn: ids.signIn("phone"), name: "Ann" };
		const desktop = { ...ann, signIn: ids.signIn("desktop"), name: "Anne" };
		FAUX.setResponses([fauxAssistantMessage("hello")]);
		await feeding(phone, () =>
			feeding(desktop, async (feed, ctx) => {
				await feed.submit({ parts: ["hello"], whenBusy: "steer", requestId: "desktop" }, ctx);
				const input = (await viewWith(feed, 1, ctx)).entries.find(({ kind }) => kind === INPUT_ENTRY);
				assert.deepEqual(
					(input?.data as { author?: unknown } | undefined)?.author,
					{ kind: "person", person: ann.person, name: "Anne" },
					"the desktop sign-in's name",
				);
			}),
		);
	});

	it("a request id is its sender's own: two people's sends with one id both go, one person's retry once", async () => {
		const ann = await s.n.person("Ann");
		const bob = await s.n.person("Bob");
		FAUX.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("two")]);
		const harness = await w.harness(context);
		const send = (person: PiRoamPrincipal, text: string) =>
			feeding(person, (feed, ctx) => feed.submit({ parts: [text], whenBusy: "steer", requestId: "same" }, ctx));
		await send(ann, "from Ann");
		await send(bob, "from Bob");
		await send(ann, "Ann's retry");
		await harness.durable.waitForIdle(context);
		const root = await harness.durable.root(context);
		const inputs = (await root.entries({ order: "ascending" }, 50, undefined, context)).items.filter(
			({ kind }) => kind === INPUT_ENTRY,
		);
		assert.deepEqual(
			inputs.map((entry) => (entry.data as { author: { name: string } }).author.name),
			["Ann", "Bob"],
			"one input per sender",
		);
	});

	it("the session's own worker and the server are refused: Send is a person's", async () => {
		for (const principal of [{ kind: "worker", session }, { kind: "server" }] as const) {
			await feeding(principal, async (feed, ctx) => {
				await assert.rejects(
					feed.submit({ parts: ["hi"], whenBusy: "steer", requestId: "r1" }, ctx),
					(error) => isChordError(error, "forbidden"),
					`a ${principal.kind} refused`,
				);
			});
		}
	});
});

describe("how a send reaches a working agent", () => {
	it("as its sender chose: a steer queued to join the run, a follow-up to wait for its end", async () => {
		const ann = await s.n.person("Ann");
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
			fauxAssistantMessage("three"),
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			await feed.submit({ parts: ["steered"], whenBusy: "steer", requestId: "r2" }, ctx);
			await feed.submit({ parts: ["queued"], whenBusy: "followUp", requestId: "r3" }, ctx);
			const view = (await until(
				feed.view,
				(value) => modes(value as ConversationView | null).length === 2,
				within("two queued", ctx),
			)) as ConversationView;
			assert.deepEqual(modes(view), ["steer", "followUp"]);
			gate.resolve();
		});
	});
});

describe("chat mode", () => {
	/** The main conversation's entries once the agent is idle, oldest first. */
	async function entries() {
		const harness = await w.harness(context);
		await harness.durable.waitForIdle(context);
		const root = await harness.durable.root(context);
		return (await root.entries({ order: "ascending" }, 200, undefined, context)).items;
	}

	it("a send to the people is a chat entry, shown at once and starting no run; a retry writes it once", async () => {
		const ann = await s.n.person("Ann");
		await feeding(ann, async (feed, ctx) => {
			const chat = { parts: ["lunch?"], whenBusy: "steer" as const, to: "people" as const, requestId: "c1" };
			await feed.submit(chat, ctx);
			await feed.submit(chat, ctx);
			const view = await viewWith(feed, 1, ctx);
			assert.deepEqual(
				view.entries.map(({ kind }) => kind),
				[ChatEntry.kind],
				"a chat entry, no input",
			);
		});
		const [entry, ...rest] = await entries();
		assert.equal(rest.length, 0, "one entry: no input, no answer");
		assert.equal(entry?.model, undefined, "nothing the model reads");
		const data = entry?.data as ChatData;
		assert.deepEqual(
			{ ...data, sentAt: typeof data.sentAt },
			{
				author: { kind: "person", person: ann.person, name: "Ann" },
				said: "lunch?",
				mentions: [],
				sentAt: "number",
			},
		);
	});

	it("the next send to the agent carries the chat since it last heard, after its sender block; the next one none", async () => {
		const ann = await s.n.person("Ann");
		const ben = await s.n.person("Ben");
		FAUX.setResponses([fauxAssistantMessage("booked"), fauxAssistantMessage("you're welcome")]);
		const say = (person: PiRoamPrincipal, text: string, to: "agent" | "people", requestId: string) =>
			feeding(person, (feed, ctx) => feed.submit({ parts: [text], whenBusy: "steer", to, requestId }, ctx));
		await say(ann, "lunch?", "people", "c1");
		await say(ben, "at noon", "people", "c2");
		await say(ann, "book a table", "agent", "a1");
		await entries();
		await say(ben, "thanks", "agent", "a2");
		const inputs = (await entries()).filter(({ kind }) => kind === INPUT_ENTRY);
		const digest = digestText(
			[
				{ name: "Ann", said: "lunch?" },
				{ name: "Ben", said: "at noon" },
			],
			0,
		);
		assert.deepEqual(
			inputs.map((entry) => entry.model?.[0]?.content),
			[
				[
					{ type: "text", text: `<sender kind="person" person="${ann.person}" name="Ann"/>` },
					{ type: "text", text: digest },
					{ type: "text", text: "book a table" },
				],
				[
					{ type: "text", text: `<sender kind="person" person="${ben.person}" name="Ben"/>` },
					{ type: "text", text: "thanks" },
				],
			],
			"the chat passed on once",
		);
		assert.deepEqual(
			inputs.map((entry) => inputChat(entry)),
			[{ messages: 2 }, undefined],
			"counted in the entry",
		);
	});

	it("keeps at most the newest 100 messages for the agent, counting the ones left out", async () => {
		const ann = await s.n.person("Ann");
		FAUX.setResponses([fauxAssistantMessage("ok")]);
		await feeding(ann, async (feed, ctx) => {
			for (let at = 1; at <= MAX_DIGEST_MESSAGES + 2; at++)
				await feed.submit({ parts: [`m${at}`], whenBusy: "steer", to: "people", requestId: `c${at}` }, ctx);
			await feed.submit({ parts: ["sum it up"], whenBusy: "steer", requestId: "a1" }, ctx);
		});
		const input = (await entries()).find(({ kind }) => kind === INPUT_ENTRY);
		const digest = (input?.model?.[0]?.content as { text: string }[])[1]!.text;
		assert.match(digest, /\(2 earlier messages left out\)\nAnn: m3\n/);
		assert.match(digest, /Ann: m102\n<\/chat>$/);
		assert.deepEqual(inputChat(input), { messages: MAX_DIGEST_MESSAGES });
	});
});

describe("taking back a queued message", () => {
	it("only its sender takes it back, never a Stop holder; the others stay queued and run; a placed one is gone", async () => {
		const ann = await s.n.person("Ann");
		const bob = await s.n.person("Bob");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "followUp", requestId: "r1" }, ctx);
			await feed.submit({ parts: ["second"], whenBusy: "followUp", requestId: "r2" }, ctx);
			await feed.submit({ parts: ["third"], whenBusy: "followUp", requestId: "r3" }, ctx);
			const view = (await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 2,
				within("two queued", ctx),
			)) as ConversationView;
			const [second, third] = queuedIds(view);
			const first = view.entries.find(({ kind }) => kind === INPUT_ENTRY)!;
			// Bob holds Send and Stop, and still may not take back Ann's message.
			await feeding(bob, async (bobs, bobCtx) => {
				assert.ok(withTicks(bobs, "stop") !== undefined, "Bob holds Stop");
				await assert.rejects(
					bobs.withdraw({ item: third! }, bobCtx),
					(error) => isChordError(error, "forbidden"),
					"another person's queued message refused",
				);
			});
			assert.equal(await feed.withdraw({ item: second! }, ctx), "withdrawn");
			await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).join() === String(third),
				within("the second out of the queue", ctx),
			);
			assert.equal(await feed.withdraw({ item: second! }, ctx), "gone", "taken back once");
			const record = await (await harness.durable.submission(second!, ctx))!.status(ctx);
			assert.equal(record.status, "unanswered");
			// The first, placed: its submission is no queued item any more.
			const placed = await harness.durable.inspect(ctx);
			const firstId = placed.submissions.find((each) => each.status === "placed" && each.entry === first.id)?.id;
			assert.ok(firstId !== undefined, "the first is placed");
			assert.equal(await feed.withdraw({ item: firstId }, ctx), "gone");
			gate.resolve();
			await harness.durable.waitForIdle(ctx);
			const root = await harness.durable.root(ctx);
			const said = (await root.entries({ order: "ascending" }, 50, undefined, ctx)).items
				.filter(({ kind }) => kind === INPUT_ENTRY)
				.map((entry) => (entry.model?.[0]?.content as { text: string }[])[1]!.text);
			assert.deepEqual(said, ["first", "third"], "the third ran, the second never");
		});
	});

	it("the session's own worker and the server are refused: taking back is a person's", async () => {
		const ann = await s.n.person("Ann");
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "followUp", requestId: "r1" }, ctx);
			await feed.submit({ parts: ["second"], whenBusy: "followUp", requestId: "r2" }, ctx);
			const [item] = queuedIds(
				(await until(
					feed.view,
					(value) => queuedIds(value as ConversationView | null).length === 1,
					within("one queued", ctx),
				)) as ConversationView,
			);
			for (const principal of [{ kind: "worker", session }, { kind: "server" }] as const) {
				await feeding(principal, (other, otherCtx) =>
					assert.rejects(
						other.withdraw({ item: item! }, otherCtx),
						(error) => isChordError(error, "forbidden"),
						`a ${principal.kind} refused`,
					),
				);
			}
			gate.resolve();
		});
	});
});

describe("a Stop", () => {
	it("withdraws the people's queued messages, each kept for its sender until one take; keeps anyone else's queued", async () => {
		const ann = await s.n.person("Ann");
		const bob = await s.n.person("Bob");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
			fauxAssistantMessage("two"),
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			// The first is placed and its run waits for the model: the rest queue.
			await until(
				feed.view,
				(value) => (value as ConversationView | null)?.entries.some(({ kind }) => kind === INPUT_ENTRY) === true,
				within("running", ctx),
			);
			await feed.submit({ parts: ["use pnpm"], whenBusy: "steer", requestId: "r2" }, ctx);
			await feeding(bob, (bobs, bobCtx) =>
				bobs.submit({ parts: ["Bob's"], whenBusy: "steer", requestId: "r3" }, bobCtx),
			);
			// A plugin's news, which nobody could send again.
			const news = { kind: "plugin", plugin: ids.plugin("acme.ci"), name: "CI" } as const;
			await harness.submit(undefined, { text: "CI passed", requestId: "ci-1", author: news }, ctx);
			await feed.submit({ parts: ["and test"], whenBusy: "steer", requestId: "r4" }, ctx);
			await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 4,
				within("four queued", ctx),
			);
			assert.deepEqual(await until(feed.returned, () => true, ctx), [], "nothing withdrawn yet");
			const stopping = withTicks(feed, "stop")!.abort(ctx);
			await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 1,
				within("the news kept", ctx),
			);
			// The run waits for the model, which hears no abort here: it answers, and the stop completes.
			gate.resolve();
			await stopping;
			const mine = await until(feed.returned, (rows) => rows.length === 2, within("Ann's returned", ctx));
			assert.deepEqual(
				mine.map(({ said, mentions }) => [said, mentions.length]),
				[
					["use pnpm", 0],
					["and test", 0],
				],
				"Ann's, in queue order",
			);
			await feeding(bob, async (bobs, bobCtx) => {
				const his = await until(bobs.returned, (rows) => rows.length === 1, within("Bob's returned", bobCtx));
				assert.deepEqual(
					his.map(({ said }) => said),
					["Bob's"],
					"Bob's are his",
				);
				const taken = await bobs.take({}, bobCtx);
				assert.deepEqual(
					taken.map(({ said }) => said),
					["Bob's"],
					"never another's",
				);
				await until(bobs.returned, (rows) => rows.length === 0, within("Bob's taken", bobCtx));
			});
			// One take gets all of the caller's rows at once: a second composer or device gets nothing.
			assert.deepEqual(
				(await feed.take({}, ctx)).map(({ said }) => said),
				["use pnpm", "and test"],
				"Ann's, in queue order, in one take",
			);
			assert.deepEqual(await feed.take({}, ctx), [], "a second take gets nothing");
			assert.deepEqual(await until(feed.returned, (rows) => rows.length === 0, within("Ann's taken", ctx)), []);
			// The next input places the kept news before it, and its run answers both.
			await feed.submit({ parts: ["again"], whenBusy: "steer", requestId: "r5" }, ctx);
			await harness.durable.waitForIdle(ctx);
			const root = await harness.durable.root(ctx);
			const inputs = (await root.entries({ order: "ascending" }, 50, undefined, ctx)).items.filter(
				({ kind }) => kind === INPUT_ENTRY,
			);
			const said = inputs.map((entry) => (entry.model?.[0]?.content as { text: string }[])[1]!.text);
			assert.deepEqual(said, ["first", "CI passed", "again"]);
		});
	});
	// Astra, review round 3: the abort empties the queue in its first commit and answers what it withdrew once the run
	// stopped; a Stop call cancelled in between lost them.
	it("keeps the withdrawn messages when the Stop's call is cancelled while the run stops", async () => {
		const ann = await s.n.person("Ann");
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await gate.promise;
				return fauxAssistantMessage("one");
			},
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			await until(
				feed.view,
				(value) => (value as ConversationView | null)?.entries.some(({ kind }) => kind === INPUT_ENTRY) === true,
				within("running", ctx),
			);
			await feed.submit({ parts: ["use pnpm"], whenBusy: "steer", requestId: "r2" }, ctx);
			await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 1,
				within("queued", ctx),
			);
			const call = withCancel(ctx);
			const stopping = withTicks(feed, "stop")!.abort(call.context);
			// The abort's commit emptied the queue; Durable waits for the run, held by the model.
			await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 0,
				within("withdrawn", ctx),
			);
			call.cancel();
			await assert.rejects(stopping);
			gate.resolve();
			const mine = await until(feed.returned, (rows) => rows.length === 1, within("returned", ctx));
			assert.deepEqual(
				mine.map(({ said }) => said),
				["use pnpm"],
			);
		});
	});
});

describe("a compaction asked by hand", () => {
	it("summarizes with the asker's instructions and places its summary", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		let asked = "";
		FAUX.setResponses([
			fauxAssistantMessage("one"),
			fauxAssistantMessage("two"),
			(request) => {
				asked = JSON.stringify(request.messages);
				return fauxAssistantMessage("the summary");
			},
		]);
		await feeding(bob, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			// Everything but the newest token summarized: there is something to compact.
			await (await harness.durable.root(ctx)).configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			await withTicks(feed, "configure")!.compact({ instructions: "keep the test names" }, ctx);
			await until(
				feed.view,
				(value) =>
					(value as ConversationView | null)?.entries.some(({ kind }) => kind === CompactionEntry.kind) === true,
				within("the summary placed", ctx),
			);
		});
		assert.ok(asked.includes("keep the test names"), "the summary asked with the instructions");
	});

	it("is refused when there is nothing to summarize, no model asked", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		// The second response is what a summary request would take: still there after the refusal.
		FAUX.setResponses([fauxAssistantMessage("one"), fauxAssistantMessage("never asked")]);
		await feeding(bob, async (feed, ctx) => {
			await feed.submit({ parts: ["short"], whenBusy: "steer", requestId: "short" }, ctx);
			await harness.durable.waitForIdle(ctx);
			// The default policy keeps the newest 20,000 tokens as they are: a short conversation has nothing to cut.
			await refused(withTicks(feed, "configure")!.compact({}, ctx), "invalid", "nothingToCompact");
		});
		assert.equal(FAUX.getPendingResponseCount(), 1, "no summary asked");
	});

	it("one asked by hand at a time: of two asked at once the later is refused, one summary asked", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		FAUX.setResponses([
			fauxAssistantMessage("one"),
			fauxAssistantMessage("two"),
			async () => {
				await gate.promise;
				return fauxAssistantMessage("the summary");
			},
			fauxAssistantMessage("a second summary, never asked"),
		]);
		await feeding(bob, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			await (await harness.durable.root(ctx)).configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			const compact = withTicks(feed, "configure")!.compact;
			const first = compact({}, ctx);
			// The first listed before the second is asked: which one is the earlier is the case's, not the link's.
			await compactionsOnce(feed, ctx);
			await refused(compact({}, ctx), "invalid", "compactionRunning");
			gate.resolve();
			await first;
		});
		assert.equal(FAUX.getPendingResponseCount(), 1, "one summary asked");
	});

	it("is refused with the error when its summary fails", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		FAUX.setResponses([
			fauxAssistantMessage("one"),
			fauxAssistantMessage("two"),
			// Not retried: an invalid key.
			fauxAssistantMessage("", { stopReason: "error", errorMessage: "401 invalid api key" }),
		]);
		await feeding(bob, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			await (await harness.durable.root(ctx)).configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			await refused(withTicks(feed, "configure")!.compact({}, ctx), "invalid", "compactionFailed");
		});
	});
});

describe("cancelling a running compaction", () => {
	it("a background one stops alone, and the run goes on to its answer", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		const answered = answering(gate.promise, ["one", "two", "three"]);
		FAUX.setResponses([answered, answered, answered, answered]);
		await feeding(ann, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			// The background threshold at one token, the blocking one far above: the next request starts a background one.
			await (await harness.durable.root(ctx)).configure(
				{ compaction: { keepRecentTokens: 1, reserveTokens: 1000, backgroundTokens: 126_999 } },
				ctx,
			);
			await feed.submit({ parts: ["third"], whenBusy: "steer", requestId: "third" }, ctx);
			const [running] = await compactionsOnce(feed, ctx);
			assert.deepEqual([running!.trigger, running!.blocking], ["threshold", false]);
			await withTicks(feed, "stop")!.cancelCompaction({ task: running!.taskId }, ctx);
			assert.equal((await harness.durable.waitForTask(running!.taskId, ctx)).state.outcome.status, "aborted");
			await harness.durable.waitForIdle(ctx);
			const view = await viewWith(feed, 1, ctx);
			assert.deepEqual(answerTexts(view), ["one", "two", "three"], "the run answered");
			assert.ok(!view.entries.some(({ kind }) => kind === CompactionEntry.kind), "no summary placed");
		});
		gate.resolve();
	});

	it("one asked by hand while a run goes on stops alone: its compact call answers, the run answers", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		const run = Promise.withResolvers<void>();
		const answered = answering(gate.promise, ["one", "two", { text: "three", after: run.promise }]);
		FAUX.setResponses([answered, answered, answered, answered]);
		await feeding(bob, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			await (await harness.durable.root(ctx)).configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			await feed.submit({ parts: ["third"], whenBusy: "steer", requestId: "third" }, ctx);
			await runningOnce(feed, ctx);
			const compacting = withTicks(feed, "configure")!.compact({}, ctx);
			const [running] = await compactionsOnce(feed, ctx);
			assert.equal(running!.trigger, "manual");
			await withTicks(feed, "stop")!.cancelCompaction({ task: running!.taskId }, within("the cancel", ctx));
			await compacting;
			assert.equal((await harness.durable.waitForTask(running!.taskId, ctx)).state.outcome.status, "aborted");
			assert.equal(await stops(harness, ctx), 0, "the conversation not stopped");
			run.resolve();
			await harness.durable.waitForIdle(ctx);
			const view = await viewWith(feed, 1, ctx);
			assert.deepEqual(answerTexts(view), ["one", "two", "three"], "the run answered");
			assert.ok(!view.entries.some(({ kind }) => kind === CompactionEntry.kind), "no summary placed");
		});
		gate.resolve();
		run.resolve();
	});

	it("a blocking one stops the run as a Stop does: stopped, not failed", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		const answered = answering(gate.promise, ["one", "two"]);
		FAUX.setResponses([answered, answered, answered]);
		await feeding(ann, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			// The blocking threshold at one token: the next request waits for its compaction.
			await (await harness.durable.root(ctx)).configure(
				{ compaction: { keepRecentTokens: 1, reserveTokens: 127_999, backgroundTokens: 0 } },
				ctx,
			);
			await feed.submit({ parts: ["third"], whenBusy: "steer", requestId: "third" }, ctx);
			const [running] = await compactionsOnce(feed, ctx);
			assert.equal(running!.blocking, true);
			await withTicks(feed, "stop")!.cancelCompaction({ task: running!.taskId }, ctx);
			const stopped = await harness.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, ctx);
			assert.equal(stopped?.run, undefined, "the run is over");
			assert.equal(stopped?.runFailure?.reason, "aborted", "stopped, never a failure");
			assert.equal(stopped?.compactions, undefined);
			assert.equal(await stops(harness, ctx), 1, "stopped as a Stop stops it");
		});
		gate.resolve();
	});

	it("one that ended already is left as it ended: a running run goes on to its answer", async () => {
		const bob = await s.n.person("Bob");
		await s.n.role(session, agent, { kind: "person", person: bob.person }, "editor");
		const harness = await w.harness(context);
		const gate = Promise.withResolvers<void>();
		const run = Promise.withResolvers<void>();
		const answered = answering(gate.promise, ["one", "two", { text: "three", after: run.promise }]);
		FAUX.setResponses([answered, answered, answered, answered]);
		await feeding(bob, async (feed, ctx) => {
			await twoTurns(feed, harness, ctx);
			await (await harness.durable.root(ctx)).configure({ compaction: { keepRecentTokens: 1 } }, ctx);
			const compacting = withTicks(feed, "configure")!.compact({}, ctx);
			const [running] = await compactionsOnce(feed, ctx);
			gate.resolve();
			await compacting;
			await feed.submit({ parts: ["third"], whenBusy: "steer", requestId: "third" }, ctx);
			await runningOnce(feed, ctx);
			await withTicks(feed, "stop")!.cancelCompaction({ task: running!.taskId }, within("the cancel", ctx));
			assert.equal(await stops(harness, ctx), 0, "the conversation not stopped");
			run.resolve();
			await harness.durable.waitForIdle(ctx);
			const view = await viewWith(feed, 1, ctx);
			assert.ok(
				view.entries.some(({ kind }) => kind === CompactionEntry.kind),
				"the summary stays",
			);
			assert.equal(answerTexts(view).at(-1), "three", "the run answered");
		});
		run.resolve();
	});

	it("a task listed as no compaction of this conversation (its run's own) is left: the run answers", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		const run = Promise.withResolvers<void>();
		FAUX.setResponses([
			async () => {
				await run.promise;
				return fauxAssistantMessage("one");
			},
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "first" }, ctx);
			const { taskId } = await runningOnce(feed, ctx);
			await withTicks(feed, "stop")!.cancelCompaction({ task: taskId }, within("the cancel", ctx));
			assert.equal(await stops(harness, ctx), 0, "the conversation not stopped");
			run.resolve();
			await harness.durable.waitForIdle(ctx);
			assert.deepEqual(answerTexts(await viewWith(feed, 1, ctx)), ["one"], "the run answered");
		});
		run.resolve();
	});
});

describe("Send now", () => {
	it("interrupts the active run and places the queued inputs now, with no returns to composers", async () => {
		const ann = await s.n.person("Ann");
		const harness = await w.harness(context);
		FAUX.setResponses([
			async (_context, options) => {
				await new Promise<void>((resolve) =>
					options?.signal?.addEventListener("abort", () => resolve(), { once: true }),
				);
				return fauxAssistantMessage("interrupted");
			},
			fauxAssistantMessage("answered"),
		]);
		await feeding(ann, async (feed, ctx) => {
			await feed.submit({ parts: ["first"], whenBusy: "steer", requestId: "r1" }, ctx);
			// The first request is in flight (the model waits for its aborted signal).
			await until(
				feed.view,
				(value) =>
					(
						(value as ConversationView | null)?.docs["pi.live"] as
							| { generation?: { attempt?: number } }
							| undefined
					)?.generation?.attempt === 1,
				within("the request in flight", ctx),
			);
			await feed.submit({ parts: ["use pnpm"], whenBusy: "steer", requestId: "r2" }, ctx);
			await feed.submit({ parts: ["later"], whenBusy: "followUp", requestId: "r3" }, ctx);
			const view = (await until(
				feed.view,
				(value) => queuedIds(value as ConversationView | null).length === 2,
				within("two queued", ctx),
			)) as ConversationView;
			const [steer] = queuedIds(view);
			await feed.sendNow({ item: steer! }, ctx);
			await harness.durable.waitForIdle(ctx);
			const after = await viewWith(feed, 1, ctx);
			const inputs = after.entries
				.filter(({ kind }) => kind === INPUT_ENTRY)
				.map((entry) => (entry.model?.[0]?.content as { text: string }[])[1]!.text);
			assert.deepEqual(inputs, ["first", "use pnpm", "later"], "the queued inputs placed now, in order");
			assert.equal(answerTexts(after).at(-1), "answered", "the new run answered");
			assert.deepEqual(await until(feed.returned, () => true, ctx), [], "nothing returned to a draft");
		});
	});
});

/** The queued inputs of `view`'s `pi.inbox` document. */
function queued(view: ConversationView | null): { readonly content?: unknown }[] {
	return ((view?.docs["pi.inbox"] as { items?: { content?: unknown }[] } | undefined)?.items ?? []) as {
		readonly content?: unknown;
	}[];
}

/** How each queued item of `view`'s `pi.inbox` document waits, in order. */
function modes(view: ConversationView | null): string[] {
	return ((view?.docs["pi.inbox"] as { items?: { mode: string }[] } | undefined)?.items ?? []).map(({ mode }) => mode);
}

/** The ids of the queued items of `view`'s `pi.inbox` document, in order. */
function queuedIds(view: ConversationView | null): SubmissionId[] {
	return ((view?.docs["pi.inbox"] as { items?: { id: SubmissionId }[] } | undefined)?.items ?? []).map(({ id }) => id);
}

/** Two turns answered: earlier context a compaction can cut. */
async function twoTurns(feed: Reader, harness: OpenHarness, ctx: Ctx<PiRoamPrincipal>): Promise<void> {
	for (const text of ["first", "second"]) {
		await feed.submit({ parts: [text], whenBusy: "steer", requestId: text }, ctx);
		await harness.durable.waitForIdle(ctx);
	}
}

/** A run's answer: its words, held until `after` settles when given. */
type Answer = string | { readonly text: string; readonly after: Promise<void> };

/**
 * A faux response for every request: a summary's held until `summary` settles, the others `texts` in order. The summary
 * and a run's request may race each other: the request's system message tells them apart, not its place in the queue.
 */
function answering(summary: Promise<void>, texts: readonly Answer[]) {
	let next = 0;
	return async (request: { readonly messages: readonly Message[] }) => {
		const [first] = request.messages;
		const prompt = first?.role === "system" && typeof first.content === "string" ? first.content : "";
		if (prompt.startsWith("You are a context summarization assistant")) {
			await summary;
			return fauxAssistantMessage("the summary");
		}
		const answer = texts[next++] ?? "more";
		if (typeof answer === "string") return fauxAssistantMessage(answer);
		await answer.after;
		return fauxAssistantMessage(answer.text);
	};
}

/** The words of `view`'s answers in order (an aborted partial's too, so a stopped run shows). */
function answerTexts(view: ConversationView): string[] {
	return view.entries
		.filter(({ kind }) => kind === AssistantEntry.kind)
		.map((entry) =>
			(entry.model ?? [])
				.flatMap((message) => (message.role === "assistant" ? message.content : []))
				.flatMap((part) => (part.type === "text" ? [part.text] : []))
				.join(""),
		);
}

/** The `pi.live` document of `view` (a feed's view, read as the conversation view it is). */
function liveOf(view: unknown): LiveState | undefined {
	return (view as ConversationView | null)?.docs["pi.live"] as LiveState | undefined;
}

/** The run of `feed`'s conversation once one runs (`pi.live`'s). */
function runningOnce(feed: Reader, ctx: Ctx<PiRoamPrincipal>): Promise<NonNullable<LiveState["run"]>> {
	return until(feed.view, (view) => liveOf(view)?.run !== undefined, within("a run running", ctx)).then(
		(view) => liveOf(view)!.run!,
	);
}

/** How many times Pi Roam stopped the main conversation (`StopsDoc`). */
async function stops(harness: OpenHarness, ctx: Ctx<PiRoamPrincipal>): Promise<number> {
	return (await harness.durable.snapshot(StopsDoc, ROOT_CONVERSATION_ID, ctx))?.count ?? 0;
}

/** The compactions running in `view` (its `pi.live` document's), in task order. */
function compactionsOf(view: unknown): readonly CompactionStatus[] {
	return liveOf(view)?.compactions ?? [];
}

/** The compactions running once one is. */
function compactionsOnce(feed: Reader, ctx: Ctx<PiRoamPrincipal>): Promise<readonly CompactionStatus[]> {
	return until(feed.view, (value) => compactionsOf(value).length > 0, within("a compaction running", ctx)).then(
		compactionsOf,
	);
}

/** How many answers `view` holds. */
function answers(view: ConversationView | null): number {
	return view?.entries.filter(({ kind }) => kind === AssistantEntry.kind).length ?? 0;
}

/** Counts the conversation observations `harness`'s Durable is asked for from now on. */
function countObservations(harness: OpenHarness): { count: number } {
	const counted = { count: 0 };
	const durable = harness.durable;
	const observe = durable.observeConversation.bind(durable);
	durable.observeConversation = (...args) => {
		counted.count++;
		return observe(...args);
	};
	return counted;
}

/** A PNG's base64 text of about `size` bytes whose header says `width` by `height` (the rest is padding). */
function pngOf(size: number, width: number, height: number): string {
	const bytes = Buffer.alloc(size);
	Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52]).copy(bytes);
	bytes.writeUInt32BE(width, 16);
	bytes.writeUInt32BE(height, 20);
	return bytes.toString("base64");
}
