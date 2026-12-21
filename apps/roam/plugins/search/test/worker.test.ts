// Search follows committed entries, resumes from saved ranges, and lets an idle worker stop when indexing fails.
// One server for the harnesses: each has its own session, worker and query words. Only the real idle worker
// needs a separate server: it clears the index and installs a failing trigger.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync, StatementSync } from "node:sqlite";
import { after, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	binaryCodec,
	BACKGROUND_CONTEXT as context,
	epochOf,
	memoryLinkPair,
	sessionOf,
	until,
	uuidv7,
	Workspace,
} from "@earendil-works/pi-roam/v1";
import { conversationId, conversationKey, inputDraft } from "@earendil-works/pi-roam/v1/harness";
import { WorkspaceMention } from "@earendil-works/pi-roam/v1/mentions";
import { makeWorkspace, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { AgentConversation, SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner,
	person,
	ROOT_CONVERSATION,
	TEST_MODEL_PROVIDER,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	type Conversation,
	type EntryId,
	fauxAssistantMessage,
	fauxText,
	fauxThinking,
	fauxToolCall,
	ROOT_CONVERSATION_ID,
	StoreStorage,
	WorkerBusy,
} from "@earendil-works/pi-roam/v1/worker";
import { SessionSettings } from "@earendil-works/pi-roam/v1/worker/harness";
import { harnessBuiltIns } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import { warmWorkers } from "../../../test/worker-cache.ts";
import { SearchIndex } from "../own.server.ts";
import { BATCH_SIZE, type FeedBatch, SearchFeed } from "../own.ts";

const SEARCH = fileURLToPath(new URL("../", import.meta.url));
const SUBAGENTS = fileURLToPath(new URL("../../subagents/", import.meta.url));

let shared: TestServer | undefined;

/** Start only on the first harness case: the slow lane needs no harness server. */
async function searchServer(): Promise<TestServer> {
	shared ??= await testServer(
		{ plugins: [TEST_MODEL_PROVIDER], bases: "installed", leaveOut: harnessBuiltIns("search", "subagents") },
		context,
	);
	return shared;
}

after(() => shared?.close(context));

it("indexes a new subagent and catches up a fork across worker restart without duplicating inherited text", async () => {
	const t = await searchServer();
	const h = await testHarness(t, { plugins: [SEARCH, SUBAGENTS], settings: "agent thing" }, context);
	try {
		const index = await t.host.get(SearchIndex, {}, context);
		const matches = (query: string) => index.matches({ query, offset: 0, limit: 10 }, context);
		h.respond([fauxAssistantMessage([fauxThinking("concealedthought"), fauxText("Acknowledged.")])]);
		assert.equal((await h.ask("Remember the lapwing", context)).status, "done");
		const [original] = await eventually(
			() => matches("lapwing"),
			(hits) => hits.length === 1,
		);
		assert.equal(original?.snippet, "Remember the lapwing");
		assert.equal(original.conversation, conversationKey(ROOT_CONVERSATION_ID));
		await eventually(
			() => matches("Acknowledged"),
			(hits) => hits.length === 1,
		);
		assert.deepEqual(await matches("concealedthought"), []);

		h.respond(
			Array.from({ length: 10 }, () => (request) => {
				const content = request.messages.findLast((message) => message.role !== "system")?.content;
				const text =
					typeof content === "string"
						? content
						: content?.flatMap((part) => (part.type === "text" ? [part.text] : [])).join(" ");
				return text?.includes("Start a reviewer")
					? fauxAssistantMessage(
							[
								fauxToolCall("codemode", {
									code: 'return await tools.pi__subagents__tools__spawn({ name: "reviewer", task: "Inspect the tanzanite", context: "fork" })',
								}),
							],
							{ stopReason: "toolUse" },
						)
					: fauxAssistantMessage([fauxText("Reviewed.")]);
			}),
		);
		assert.equal((await h.ask("Start a reviewer", context)).status, "done");
		const settings = await h.host.registry(SessionSettings, context);
		const reviewer = await until(
			settings,
			(value) => value?.known === true && [...value.conversations.values()].some(({ name }) => name === "reviewer"),
			within("reviewer registered", context),
		);
		assert.ok(reviewer?.known);
		const named = [...reviewer.conversations].find(([, { name }]) => name === "reviewer");
		assert.ok(named);
		const [subagent] = named;
		const durable = (await h.harness(context)).durable;
		const child = await durable.conversation(conversationId(subagent), context);
		assert.ok(child);
		const seen = (
			await child.entries({ minEntryId: original.entry, maxEntryId: original.entry }, 1, undefined, context)
		).items;
		assert.equal(seen[0]?.id, original.entry, "the subagent really inherited the main message");
		const hits = await eventually(
			() => matches("tanzanite"),
			(hits) => hits.some(({ conversation }) => conversation === subagent),
		);
		assert.equal(hits.length, 1, "the main conversation's tool arguments are not search hits");
		const [hit] = hits;
		assert.equal(hit?.conversation, subagent);
		assert.equal(hit.snippet, "Inspect the tanzanite");

		const main = await durable.root(context);
		const branch = await main.fork(original.entry, { ownership: { kind: "ownerless" } }, context);
		const by = await owner(t, context);
		const things = await t.host.get(Things, {}, context);
		const text = "Check the chrysoprase @brief";
		const input = inputDraft({ kind: "person", person: by.person, name: by.name }, text, [
			{
				mention: {
					type: WorkspaceMention.name,
					subject: { workspace: await things.pi({}, context) },
					label: "brief",
					at: text.indexOf("@brief"),
					end: text.length,
					outcome: "expanded",
				},
				content: [{ type: "text", text: "concealedexpansion" }],
			},
		]);
		const tail = await branch.commit(
			(tx) =>
				tx.appendEntry(branch.id, {
					...input.entry,
					model: [{ role: "user", content: input.content, timestamp: 0 }],
				}),
			context,
		);
		await h.restart(context);
		const [latest] = await eventually(
			() => matches("chrysoprase"),
			(hits) => hits.length === 1,
		);
		assert.equal(latest?.conversation, conversationKey(branch.id));
		assert.equal(latest.entry, tail.id);
		assert.equal(latest.snippet, text);
		assert.deepEqual(await matches("concealedexpansion"), []);
		assert.deepEqual(await matches("lapwing"), [original]);
		assert.equal(
			(await index.bookmark({ session: h.session, conversation: latest.conversation }, context))?.through,
			tail.id,
		);
	} finally {
		await h.close(context);
	}
});

it("discards only the indexed tail that outlived its transcript", async () => {
	const t = await searchServer();
	const h = await testHarness(t, { plugins: [SEARCH] }, context);
	try {
		const index = await t.host.get(SearchIndex, {}, context);
		const main = await (await h.harness(context)).durable.root(context);
		const params = { session: h.session, conversation: conversationKey(main.id) };
		const first = await main.commit((tx) => tx.appendEntry(main.id, message("quartz survives")), context);
		const saved = () => index.bookmark(params, context);
		const bookmark = await eventually(saved, (value) => value?.through === first.id);
		assert.ok(bookmark);
		// Simulate different recovery points without modifying the Durable transcript.
		const lost = ids.entry(first.id + 1);
		const stale = {
			...params,
			generation: bookmark.generation,
			after: first.id,
			through: lost,
			messages: [{ entry: lost, role: "user" as const, messageAt: epochOf(100), text: "quartz lost" }],
		};
		assert.equal((await index.index(stale, context))?.through, lost);
		await h.restart(context);
		await eventually(saved, (value) => value?.through === first.id);
		assert.equal(await index.index(stale, context), null, "a late batch must not put the lost tail back");
		const matches = () => index.matches({ query: "quartz", offset: 0, limit: 10 }, context);
		assert.deepEqual(
			(await matches()).map(({ snippet }) => snippet),
			["quartz survives"],
		);

		const next = await (await h.harness(context)).durable.root(context);
		const entry = await next.commit((tx) => tx.appendEntry(next.id, message("quartz new")), context);
		await eventually(saved, (value) => value?.through === entry.id);
		assert.deepEqual(
			new Set((await matches()).map(({ snippet }) => snippet)),
			new Set(["quartz survives", "quartz new"]),
		);
	} finally {
		await h.close(context);
	}
});

it("resumes at the stored bookmark when the link drops after a batch is committed but before its reply", async (test) => {
	const t = await searchServer();
	let firstEntry: FeedBatch["through"] | undefined;
	let interrupted = false;
	const resumed: string[] = [];
	let resumedAfter: FeedBatch["after"] | undefined;
	const accept = t.host.accept.bind(t.host);
	// Chord numbers the methods of a bound contract in name order.
	const feedMethods = ["bookmark", "index"];
	test.mock.method(t.host, "accept", (...[link, options, ctx]: Parameters<typeof accept>) => {
		if (options.principal.kind !== "worker") return accept(link, options, ctx);
		const reconnect = interrupted;
		const holds = new Set<number>();
		let write: number | undefined;
		accept(
			{
				onMessage: (listener) =>
					link.onMessage((bytes) => {
						const message = binaryCodec.decode(bytes);
						if (message.kind === "hold" && message.type === SearchFeed.name) holds.add(message.hold);
						if (message.kind === "call" && holds.has(message.hold)) {
							const name = feedMethods[message.method];
							if (reconnect && name !== undefined) resumed.push(name);
							if (name === "index") {
								// These small test batches reach the link as ordinary JSON bytes, not compressed parts.
								assert.ok(message.args instanceof Uint8Array);
								const batch = JSON.parse(new TextDecoder().decode(message.args)) as FeedBatch;
								if (reconnect) resumedAfter ??= batch.after;
								else if (batch.messages.some(({ entry }) => entry === firstEntry)) write = message.call;
							}
						}
						listener(bytes);
					}),
				send: (bytes) => {
					const message = binaryCodec.decode(bytes);
					if (message.kind === "result" && message.call === write) {
						interrupted = true;
						link.close();
					} else link.send(bytes);
				},
				onClose: (listener) => link.onClose(listener),
				close: () => link.close(),
			},
			options,
			ctx,
		);
	});
	const h = await testHarness(t, { plugins: [SEARCH] }, context);
	try {
		const index = await t.host.get(SearchIndex, {}, context);
		const main = await (await h.harness(context)).durable.root(context);
		const [first, last] = await main.commit(async (tx) => {
			const first = await tx.appendEntry(main.id, {
				kind: "pi.user",
				model: [{ role: "user", content: "Tourmaline first", timestamp: 0 }],
			});
			firstEntry = first.id;
			for (let n = 1; n < BATCH_SIZE; n++) await tx.appendEntry(main.id, { kind: "test.marker" });
			const last = await tx.appendEntry(main.id, {
				kind: "pi.user",
				model: [{ role: "user", content: "Tourmaline last", timestamp: 1 }],
			});
			return [first, last] as const;
		}, context);
		const entries = async () =>
			(await index.matches({ query: "tourmaline", offset: 0, limit: 10 }, context)).map(({ entry }) => entry);
		await eventually(
			() => interrupted,
			(lost) => lost,
		);
		assert.deepEqual(await entries(), [first.id]);
		const bookmark = await index.bookmark({ session: h.session, conversation: conversationKey(main.id) }, context);
		assert.ok(bookmark && bookmark.through >= first.id && bookmark.through < last.id);

		const [up, down] = memoryLinkPair();
		h.host.connect(up, { principal: { kind: "server" }, trusted: true }, context);
		t.host.accept(down, { principal: { kind: "worker", session: h.session }, trusted: true }, context);
		assert.deepEqual(await eventually(entries, (hits) => hits.length === 2), [last.id, first.id]);
		assert.deepEqual(resumed.slice(0, 2), ["bookmark", "index"]);
		assert.equal(resumedAfter, bookmark.through);
	} finally {
		await h.close(context);
	}
});

it("reads each page once even when each long message needs its own batch", async (test) => {
	const t = await searchServer();
	const h = await testHarness(t, { plugins: [SEARCH] }, context);
	try {
		const main = await (await h.harness(context)).durable.root(context);
		const read = StoreStorage.prototype.scanEntries;
		const scanned: EntryId[] = [];
		test.mock.method(
			StoreStorage.prototype,
			"scanEntries",
			async function (this: StoreStorage, ...args: Parameters<typeof read>) {
				const page = await read.apply(this, args);
				const [query] = args;
				// The descending probe sets this attempt's upper bound. Count the ascending pages it then consumes.
				if (query.conversationId === main.id && query.order === "ascending") {
					for (const entry of page.items) scanned.push(entry.id);
				}
				return page;
			},
		);
		const entries = await main.commit(async (tx) => {
			const entries: EntryId[] = [];
			for (let n = 0; n < 36; n++) {
				const text = `${"a ".repeat(132_000)}siderite message${n}`;
				const entry = await tx.appendEntry(main.id, {
					kind: "pi.user",
					model: [{ role: "user", content: text, timestamp: n }],
				});
				entries.push(entry.id);
			}
			return entries;
		}, context);
		const index = await t.host.get(SearchIndex, {}, context);
		// Wait on the cursor instead of asking SQLite to build the long messages' snippets after every batch.
		const params = { session: h.session, conversation: conversationKey(main.id) };
		await eventually(
			() => index.bookmark(params, context),
			(saved) => saved?.through === entries.at(-1),
		);
		const hits = await index.matches({ query: "siderite", offset: 0, limit: 100 }, context);
		assert.deepEqual(
			hits.map(({ entry }) => entry),
			entries.toReversed(),
		);
		assert.deepEqual(scanned, entries, "the unacknowledged remainder of a fetched page isn't read again");
	} finally {
		await h.close(context);
	}
});

it("gives a failing conversation one delayed retry and lets later conversations advance", async (test) => {
	const t = await searchServer();
	const h = await testHarness(t, { plugins: [SEARCH] }, context);
	try {
		const durable = (await h.harness(context)).durable;
		const main = await durable.root(context);
		const other = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const { session } = h;
		const index = await t.host.get(SearchIndex, {}, context);
		const bookmark = (conversation: Conversation) =>
			index.bookmark({ session, conversation: conversationKey(conversation.id) }, context);
		const busy = await h.host.registry(WorkerBusy, context);
		// Finish the conversation-creation wake before testing a single commit's retry budget.
		const first = await other.commit((tx) => tx.appendEntry(other.id, message("opal")), context);
		await eventually(
			() => bookmark(other),
			(saved) => saved?.through === first.id,
		);
		await until(busy, (value) => value === 0, within("the initial scan finished", context));
		const trace: string[] = [];
		let attempts = 0;
		let failing = true;
		const idle = Promise.withResolvers<void>();
		const counts = await busy.watch(context);
		counts.start(async (call) => {
			if (call.kind === "value" && call.value === 0) {
				trace.push("idle");
				idle.resolve();
			}
		});
		test.mock.timers.enable({ apis: ["setTimeout"] });
		const run = StatementSync.prototype.run;
		test.mock.method(StatementSync.prototype, "run", function (this: StatementSync, ...args: Parameters<typeof run>) {
			if (this.sourceSQL.startsWith("INSERT INTO messages ")) {
				if (args[1] === ROOT_CONVERSATION) {
					attempts++;
					trace.push("root");
					if (failing) throw new Error("test: indexing the root is blocked");
				} else trace.push("other");
			}
			return run.apply(this, args);
		});
		const [blocked, healthy] = await durable.commit(
			async (tx) => [
				await tx.appendEntry(main.id, message("malachite")),
				await tx.appendEntry(other.id, message("agate")),
			],
			context,
		);
		// Advance through the retry delay only once the initial pass gave up its busy count.
		await idle.promise;
		test.mock.timers.tick(999);
		await new Promise((resolve) => setImmediate(resolve));
		assert.equal(attempts, 1, "not retried before the second elapsed");
		test.mock.timers.tick(1);
		test.mock.timers.reset();
		await eventually(
			() => attempts,
			(count) => count >= 2,
		);
		assert.deepEqual(
			trace.slice(0, 4),
			["root", "other", "idle", "root"],
			"the healthy scan completes and the worker is idle before the retry",
		);
		assert.equal((await bookmark(other))?.through, healthy.id);
		assert.equal((await bookmark(main))?.through, 0, "a failure did not advance the bookmark");

		failing = false;
		await other.commit((tx) => tx.appendEntry(other.id, message("jasper")), context);
		await eventually(
			() => bookmark(main),
			(saved) => saved?.through === blocked.id,
		);
		assert.equal(attempts, 3, "the next commit woke the pending conversation");
		await counts.stop();
	} finally {
		await h.close(context);
	}
});

it("lets a real idle worker stop even when indexing keeps failing (slow)", async (test) => {
	// Longer than the indexer's real 1 s retry delay: a retry loop would keep resetting the runner's idle timer.
	const leaveOut = harnessBuiltIns("search", "runner", "harness", "mentions");
	const t = await testServer({ plugins: [TEST_MODEL_PROVIDER], bases: "installed", leaveOut, idleMs: 1250 }, context);
	try {
		await warmWorkers((await t.host.registry(ServerRuntime, context)).value.cacheDir);
		const by = await owner(t, context);
		const things = await t.host.get(Things, {}, context);
		const pi = await things.pi({}, context);
		const provider = await testModelProvider(t, { workspace: pi, by, script: ["Ready now."] }, context);
		const { workspace } = await makeWorkspace(
			things,
			SessionWorkspace,
			{
				workspace: pi,
				name: "Search idle",
				input: { model: { provider, model: ids.model("faux-1"), thinking: "off" } },
				by: { kind: "person", person: by.person },
			},
			context,
		);
		const session = sessionOf(workspace);
		const client = await t.client(by, context);
		const params = { session, conversation: ROOT_CONVERSATION };
		const feed = await client.get(AgentConversation, params, context);
		const index = await t.host.get(SearchIndex, {}, context);
		try {
			assert.ok(feed.submit);
			await feed.submit({ parts: ["Search idle input"], whenBusy: "steer", requestId: uuidv7() }, context);
			await eventually(
				() => index.matches({ query: "ready", offset: 0, limit: 10 }, context),
				(hits) => hits.some((hit) => hit.session === session),
			);
		} finally {
			feed.release();
		}
		await eventually(
			() => t.workers(context),
			(workers) => workers[session] === undefined,
		);

		// Force catch-up of the now-idle transcript, and make every write transaction fail in SQLite.
		{
			using db = new DatabaseSync(join(t.dataDir, "server", "search.sqlite"));
			db.exec(`DELETE FROM messages; DELETE FROM cursors;
				CREATE TRIGGER test_fail BEFORE INSERT ON messages BEGIN SELECT RAISE(ABORT, 'test feed failure'); END;`);
		}
		let attempts = 0;
		const run = StatementSync.prototype.run;
		test.mock.method(StatementSync.prototype, "run", function (this: StatementSync, ...args: Parameters<typeof run>) {
			if (this.sourceSQL.startsWith("INSERT INTO messages ") && args.at(0) === session) attempts++;
			return run.apply(this, args);
		});
		const reopened = await client.get(AgentConversation, params, context);
		try {
			await eventually(
				() => attempts,
				(count) => count > 0,
			);
		} finally {
			reopened.release();
		}
		await eventually(
			() => t.workers(context),
			(workers) => workers[session] === undefined || attempts > 2,
		);
		assert.equal(attempts, 2, "one retry, then nothing until the next real wake");
		assert.equal((await index.bookmark(params, context))?.through, 0);
	} finally {
		await t.close(context);
	}
});

function message(text: string) {
	return { kind: "pi.user", model: [{ role: "user", content: text, timestamp: 0 }] } as const;
}

it("retains archived hits, purges them on deletion, and refuses a late write", async () => {
	const t = await searchServer();
	const h = await testHarness(t, { plugins: [SEARCH], settings: "agent thing" }, context);
	try {
		const session = h.session;
		const conversation = conversationKey(ROOT_CONVERSATION_ID);
		const query = { query: "vesper", offset: 0, limit: 10 };
		const index = await t.host.get(SearchIndex, {}, context);
		const feed = await h.host.get(SearchFeed, {}, context);
		await assert.rejects(t.host.get(SearchFeed, {}, context), /worker only/);
		const outsider = await t.client(await person(t, { name: "Reader" }, context), context);
		await assert.rejects(outsider.get(SearchFeed, {}, context), /worker only/);
		h.respond([fauxAssistantMessage([fauxText("Acknowledged.")])]);
		assert.equal((await h.ask("Remember vesper", context)).status, "done");
		const [hit] = await eventually(
			() => index.matches(query, context),
			(hits) => hits.length === 1,
		);
		assert.equal(hit?.session, session);
		const bookmark = await feed.bookmark({ conversation }, context);
		assert.ok(bookmark);
		const things = await t.host.get(Things, {}, context);
		const pi = await t.host.get(Workspace, { workspace: await things.pi({}, context) }, context);
		assert.ok(pi.archiveWorkspace && pi.removeWorkspace);
		await pi.archiveWorkspace({ workspace: session, archived: true }, context);
		assert.deepEqual(await index.matches(query, context), [hit]);
		await pi.removeWorkspace({ workspace: session }, context);
		await eventually(
			() => index.bookmark({ session, conversation }, context),
			(value) => value === null,
		);
		assert.deepEqual(await index.matches(query, context), []);
		assert.equal(
			await index.index(
				{ session, conversation, generation: bookmark.generation, after: 0, through: hit.entry, messages: [] },
				context,
			),
			null,
		);
	} finally {
		await h.close(context);
	}
});
