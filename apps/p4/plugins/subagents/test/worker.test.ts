// The subagent tool on a real session's worker (target §9, "Subagents"; `testHarness` with the agent thing's settings):
// a spawn registers the subagent on A and its answer reaches the main agent as one report; a one-shot with a schema
// answers through `reply` (asked once more when its first run ended without it), its value the script's `answer`
// result, archived and never reported; a subagent may not spawn, nor anyone one named main; an empty allowlist leaves it `subagent` and `reply`
// alone; the main agent's own stop reports nothing; a fork starts from the main agent's context before its turn; an
// anchor no registry row names is ended when the harness opens.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type ConversationKey,
	BACKGROUND_CONTEXT as context,
	conversationId,
	conversationKey,
	INPUT_ENTRY,
	type InputAuthor,
	inputAuthor,
	type JsonValue,
	until,
} from "@earendil-works/p4/v1";
import {
	ids,
	owner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testModelProvider,
	testServer,
} from "@earendil-works/p4/v1/testing";
import {
	type ConversationId,
	type EntryRecord,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	LiveDoc,
	ROOT_CONVERSATION_ID,
	SessionHarness,
	SessionSettings,
} from "@earendil-works/p4/v1/worker";
import type { AssistantMessage, FauxResponseFactory } from "@earendil-works/pi-ai";
import { InboxDoc } from "@earendil-works/pi-durable";
import { eventually } from "../../../test/until.ts";
import { AgentStore } from "../../sessions/store.ts";
import { Anchor, reporter } from "../tasks.ts";
import { subagentTool } from "../tool.ts";

/** The subagents plugin's folder: its worker facet is the session's. */
const SUBAGENTS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	h = await testHarness(t, { plugins: [SUBAGENTS], settings: "agent thing" }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** A rule of the routed model: a request whose last message's text matches answers so. */
type Rule = readonly [
	RegExp,
	(options: Parameters<FauxResponseFactory>[1]) => AssistantMessage | Promise<AssistantMessage>,
];

/**
 * The faux model's answers by request: the main agent and the subagents share one model, so each request is answered
 * by the first rule its last message's text matches (a tool result's too), in whatever order the runs ask.
 */
function routed(rules: readonly Rule[], count = 20): void {
	const step: FauxResponseFactory = (request, options) => {
		const last = request.messages.findLast((message) => message.role !== "system")!;
		const content = typeof last.content === "string" ? [{ type: "text", text: last.content }] : last.content;
		const text = content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		const rule = rules.find(([pattern]) => pattern.test(text));
		if (rule === undefined) return fauxAssistantMessage([fauxText("ok")]);
		return rule[1](options);
	};
	h.respond(Array.from({ length: count }, () => step));
}

/** A model message calling `tool` with `args`. */
const call = (tool: string, args: { readonly [name: string]: JsonValue }) =>
	fauxAssistantMessage([fauxToolCall(tool, args)], { stopReason: "toolUse" });

/** A model message saying `text`. */
const say = (text: string) => () => fauxAssistantMessage([fauxText(text)]);

/** Conversation `conversation`'s entries, oldest first, all of them. */
async function entries(conversation: ConversationId): Promise<readonly EntryRecord[]> {
	const harness = await h.harness(context);
	const found = (await harness.durable.conversation(conversation, context))!;
	// Every page: the main conversation grows past one over the file's cases.
	const all: EntryRecord[] = [];
	let cursor: Parameters<typeof found.entries>[2];
	do {
		const page = await found.entries({ order: "ascending" }, 200, cursor, context);
		all.push(...page.items);
		cursor = page.next;
	} while (cursor !== undefined);
	return all;
}

/** The inputs of conversation `conversation` by `kind` of author, with their said text. */
async function inputsBy(conversation: ConversationId, kind: InputAuthor["kind"]) {
	return (await entries(conversation)).flatMap((entry) => {
		const author = inputAuthor(entry);
		if (entry.kind !== INPUT_ENTRY || author?.kind !== kind) return [];
		const content = entry.model?.[0]?.content;
		const said = Array.isArray(content) && content[1]?.type === "text" ? content[1].text : "";
		return [{ author, said }];
	});
}

/** The reports of subagent `conversation` in the main conversation. */
async function reportsOf(conversation: ConversationKey) {
	return (await inputsBy(ROOT_CONVERSATION_ID, "subagent")).filter(
		({ author }) => author.kind === "subagent" && author.conversation === conversation,
	);
}

/** Waits until no reporter is live (each message's report sent, or none due). */
async function reportersDone(): Promise<void> {
	const harness = await h.harness(context);
	await eventually(
		() =>
			harness.durable.commit(
				async (tx) =>
					// The live ones' states: what a wait that never passes says.
					(await tx.scanTasks({ kind: "pi.subagents.reporter" }, 100)).items
						.filter(({ state }) => state.status !== "terminal")
						.map(({ state }) => state),
				context,
			),
		(live) => live.length === 0,
	);
}

/** The session's agent thing's row on the server. */
async function agentRow() {
	const store = await t.host.get(AgentStore, {}, context);
	const [row] = (await store.agents.ofSession.page({ session: h.session }, 1, context)).items;
	return { store, row: row! };
}

/** A model request that answers only once it is stopped (its request's abort), resolving `asked` when it is made. */
function hanging(asked?: PromiseWithResolvers<void>) {
	return (options: Parameters<FauxResponseFactory>[1]) => {
		asked?.resolve();
		return new Promise<AssistantMessage>((_resolve, reject) =>
			options?.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true }),
		);
	};
}

/** The session's subagents' rows on A (the registry), by name. */
async function registry(): Promise<ReadonlyMap<string, ConversationKey>> {
	const store = await t.host.get(AgentStore, {}, context);
	const [row] = (await store.agents.ofSession.page({ session: h.session }, 1, context)).items;
	const rows = (await store.settings.ofAgentThing.page({ agentThing: row!.agentThing }, 100, context)).items;
	return new Map(
		rows.flatMap(({ name, conversation }) => (name === undefined ? [] : [[name, conversation] as const])),
	);
}

describe("spawning", () => {
	it("registers the subagent on A, and its answer reaches the main agent as one report", async () => {
		routed([
			[/spawn a reviewer/, () => call("subagent", { action: "spawn", name: "reviewer", task: "Review the diff" })],
			[/Review the diff/, say("Found 3 issues.")],
			[/Found 3 issues/, say("Noted.")],
		]);
		assert.equal((await h.ask("spawn a reviewer", context)).status, "done");
		const reviewer = (await eventually(registry, (found) => found.has("reviewer"))).get("reviewer")!;
		const reports = await eventually(
			() => inputsBy(ROOT_CONVERSATION_ID, "subagent"),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports,
			[
				{
					author: { kind: "subagent", conversation: reviewer, name: "reviewer", outcome: "answered" },
					said: "Found 3 issues.",
				},
			],
			"the answer reported once, by the subagent",
		);
		const task = await inputsBy(conversationId(reviewer), "conversation");
		assert.deepEqual(
			task.map(({ said }) => said),
			["Review the diff"],
			"the task, by the main agent",
		);
	});

	it("refuses the name main: it names the main agent in a send", async () => {
		routed([[/spawn main/, () => call("subagent", { action: "spawn", name: "main", task: "Anything" })]]);
		await h.ask("spawn main", context);
		const result = h.results().findLast(({ tool }) => tool === "subagent")!;
		assert.ok(result.isError && result.text.includes("main names the main agent"), "refused by its name");
		assert.equal((await registry()).has("main"), false, "no subagent named main");
	});

	it("refuses a subagent's spawn: subagents start no subagents", async () => {
		routed([
			[/spawn a helper/, () => call("subagent", { action: "spawn", name: "helper", task: "Spawn a grandchild" })],
			[/Spawn a grandchild/, () => call("subagent", { action: "spawn", name: "grandchild", task: "nothing" })],
			[/the main agent's; a subagent can't/, say("Refused.")],
			[/Refused\./, say("Noted.")],
		]);
		await h.ask("spawn a helper", context);
		const helper = (await eventually(registry, (found) => found.has("helper"))).get("helper")!;
		// Its run ends whatever its spawn came to: the report is the sign.
		await eventually(
			() => reportsOf(helper),
			(found) => found.length > 0,
		);
		assert.equal((await registry()).has("grandchild"), false, "no grandchild registered");
		const said = (await entries(conversationId(helper))).map((entry) => JSON.stringify(entry.model ?? [])).join();
		assert.ok(said.includes("a subagent can't"), "the refusal, the helper's tool result");
	});
});

describe("spawning, cut off or refused", () => {
	it("a restart after the registration and before the task was submitted: its reporter submits it then", async () => {
		const open = await h.harness(context);
		await open.ready(context);
		const registered = Promise.withResolvers<void>();
		// The spawn's wait for the harness's readiness after A's row never returns: the worker restarts there.
		const ready = open.ready;
		open.ready = (ctx) => {
			registered.resolve();
			return new Promise((_resolve, reject) =>
				ctx.abortSignal?.addEventListener("abort", () => reject(ctx.abortSignal?.reason), { once: true }),
			);
		};
		routed([
			[/spawn a survivor/, () => call("subagent", { action: "spawn", name: "survivor", task: "Durable work" })],
			[/Durable work/, say("Finished.")],
		]);
		const asking = h.ask("spawn a survivor", context).catch(() => undefined);
		await registered.promise;
		const survivor = (await registry()).get("survivor")!;
		await h.restart(context);
		await asking;
		open.ready = ready;
		await reportersDone();
		assert.deepEqual(
			(await inputsBy(conversationId(survivor), "conversation")).map(({ said }) => said),
			["Durable work"],
			"the task submitted once, after the restart",
		);
		assert.deepEqual(
			(await reportsOf(survivor)).map(({ said }) => said),
			["Finished."],
		);
		// The restarted worker's reports keep it: registered and listed on A.
		assert.equal((await registry()).get("survivor"), survivor, "still registered after the restart");
		const { store, row } = await agentRow();
		const listed = (await store.conversations.ofAgentThing.page({ agentThing: row.agentThing }, 100, context)).items;
		assert.ok(
			listed.some(({ conversation }) => conversation === survivor),
			"still listed after the restart",
		);
	});

	it("refuses a model the worker doesn't have, though A offers it: nothing registered, nothing run", async () => {
		const provider = await testModelProvider(
			t,
			{ workspace: h.workspace, by: await owner(t, context), name: "only on the server" },
			context,
		);
		routed([
			[
				/spawn elsewhere/,
				() =>
					call("subagent", {
						action: "spawn",
						name: "elsewhere",
						task: "Run on the other provider",
						model: { provider, model: "faux-1", thinking: "off" },
					}),
			],
			[/Run on the other provider/, say("Ran on the wrong provider.")],
		]);
		await h.ask("spawn elsewhere", context);
		const result = h.results().findLast(({ tool }) => tool === "subagent")!;
		assert.ok(result.isError, "no subagent on a model this worker lacks");
		assert.match(result.text, /isn't available here/);
		assert.equal((await registry()).has("elsewhere"), false);
	});
});

describe("a one-shot without a schema", () => {
	it("answers once: no reply tool asked for; spawned by a script that doesn't wait, its answer reaches main as a report; archived", async () => {
		routed([
			[
				/start a plain one-shot/,
				() =>
					call("codemode", {
						code: "await tools.subagent({ action: 'spawn', name: 'plain', once: true, task: 'Plain job' }); return 'started';",
					}),
			],
			[/Plain job/, say("Plain answer.")],
			[/Call the reply tool/, say("There is no reply tool.")],
		]);
		await h.ask("start a plain one-shot", context);
		await reportersDone();
		const plain = (await registry()).get("plain")!;
		assert.deepEqual(
			(await inputsBy(conversationId(plain), "conversation")).map(({ said }) => said),
			["Plain job"],
			"asked nothing more",
		);
		const reports = await eventually(
			() => reportsOf(plain),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports.map(({ said }) => said),
			["Plain answer."],
			"no script took it: reported like any subagent's",
		);
		const { store, row } = await agentRow();
		await eventually(
			async () =>
				(await store.conversations.archivedOf.page({ agentThing: row.agentThing }, 100, context)).items.map(
					({ conversation }) => conversation,
				),
			(archived) => archived.includes(plain),
		);
	});
});

describe("a one-shot with a schema", () => {
	it("answers through reply, asked once more after a run without it; the script gets the result; no report", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
		const code =
			`await tools.subagent({ action: "spawn", name: "counter", task: "Count the files", once: true, ` +
			`schema: ${JSON.stringify(schema)} });\n` +
			`return await tools.subagent({ action: "answer", name: "counter", wait: true });`;
		const release = Promise.withResolvers<void>();
		routed([
			[/count once/, () => call("codemode", { code })],
			[
				/Count the files/,
				async () => {
					await release.promise;
					return say("About three, I think.")();
				},
			],
			[/Call the reply tool/, () => call("reply", { n: 3 })],
			[/"result"/, say("Three.")],
		]);
		const asking = h.ask("count once", context);
		// The script waits (its reporter knows) before the subagent answers.
		const open = await h.harness(context);
		await eventually(
			() => open.durable.commit((tx) => tx.scanTasks({ kind: "pi.subagents.reporter" }, 100), context),
			(page) => page.items.some((task) => task.memos?.["pi.signal.pi.subagents.awaited/awaited"] !== undefined),
		);
		release.resolve();
		assert.equal((await asking).status, "done");
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /"result":\s*\{\s*"n":\s*3\s*\}/, "the reply's value, the script's result");
		const counter = (await registry()).get("counter")!;
		assert.deepEqual(await reportsOf(counter), [], "the script took its answer: no report");
		const store = await t.host.get(AgentStore, {}, context);
		const [row] = (await store.agents.ofSession.page({ session: h.session }, 1, context)).items;
		await eventually(
			async () =>
				(await store.conversations.archivedOf.page({ agentThing: row!.agentThing }, 10, context)).items.map(
					({ conversation }) => conversation,
				),
			(archived) => archived.includes(counter),
		);
	});
});

describe("a one-shot's reply beside another call", () => {
	it("ends the run after its round, its value kept", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
		let more = 0;
		const code =
			`await tools.subagent({ action: "spawn", name: "mixed", task: "Give a mixed reply", once: true, ` +
			`schema: ${JSON.stringify(schema)} });\n` +
			`return await tools.subagent({ action: "answer", name: "mixed", wait: true });`;
		routed([
			[/mixed once/, () => call("codemode", { code })],
			[
				/Give a mixed reply/,
				() =>
					fauxAssistantMessage([fauxToolCall("reply", { n: 9 }), fauxToolCall("subagent", { action: "list" })], {
						stopReason: "toolUse",
					}),
			],
			[
				/"agents"|Replied\.|Call the reply tool/,
				() => {
					more++;
					return fauxAssistantMessage([fauxText("More.")]);
				},
			],
			[/"result"/, say("Nine.")],
		]);
		await h.ask("mixed once", context);
		await reportersDone();
		const mixed = (await registry()).get("mixed")!;
		const answers = (await entries(conversationId(mixed))).filter((entry) => entry.model?.[0]?.role === "assistant");
		assert.equal(answers.length, 1, "one round: the run ended after it");
		assert.equal(more, 0, "no request after the reply's round");
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /"result":\s*\{\s*"n":\s*9\s*\}/, "its value, the script's result");
	});
});

describe("reports", () => {
	it("a failed run is reported with what ended it, in full", async () => {
		const error = "401 authentication_error: invalid x-api-key";
		routed([
			[/spawn a breaker/, () => call("subagent", { action: "spawn", name: "breaker", task: "Break now" })],
			[/Break now/, () => fauxAssistantMessage([], { stopReason: "error", errorMessage: error })],
		]);
		await h.ask("spawn a breaker", context);
		const breaker = (await eventually(registry, (found) => found.has("breaker"))).get("breaker")!;
		const reports = await eventually(
			() => reportsOf(breaker),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports.map(({ author, said }) => [author.kind === "subagent" ? author.outcome : "", said]),
			[["failed", `Failed: model_error. ${error}`]],
			"what ended the run, in full",
		);
	});

	it("an answer that repeats the message the subagent just sent to main says so", async () => {
		const news = "The build is green.";
		routed([
			[/spawn an echo/, () => call("subagent", { action: "spawn", name: "echo", task: "Tell main the news" })],
			[/Tell main the news/, () => call("subagent", { action: "send", to: "main", message: news })],
			[/"sent"/, say(news)],
		]);
		await h.ask("spawn an echo", context);
		const echo = (await eventually(registry, (found) => found.has("echo"))).get("echo")!;
		const reports = await eventually(
			() => reportsOf(echo),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports.map(({ said }) => said),
			["It answered with the message above."],
			"says the message above, not its text again",
		);
	});
});

describe("reports, what they say", () => {
	it("an answer is reported verbatim", async () => {
		const text = "  indented code\nnext  ";
		routed([
			[/start verbatim/, () => call("subagent", { action: "spawn", name: "verbatim", task: "Please indent" })],
			[/Please indent/, say(text)],
		]);
		await h.ask("start verbatim", context);
		await reportersDone();
		const verbatim = (await registry()).get("verbatim")!;
		assert.deepEqual(
			(await reportsOf(verbatim)).map(({ said }) => said),
			[text],
			"the answer's words exactly",
		);
	});

	it("a refused send is no message sent: the answer with its words is reported", async () => {
		routed([
			[/start a bad sender/, () => call("subagent", { action: "spawn", name: "badsend", task: "Send badly" })],
			[/Send badly/, () => call("subagent", { action: "send", to: "main", message: 42 })],
			[/.*/, say("My actual answer.")],
		]);
		await h.ask("start a bad sender", context);
		await reportersDone();
		const badsend = (await registry()).get("badsend")!;
		assert.deepEqual(
			(await reportsOf(badsend)).map(({ said }) => said),
			["My actual answer."],
		);
	});

	it("a script's sends reach the main agent each, and an answer repeating the last says so", async () => {
		const code =
			"for (const message of ['Part one.', 'Part two.']) await tools.subagent({ action: 'send', to: 'main', message }); " +
			"return 'sent both';";
		routed([
			[/start a messenger/, () => call("subagent", { action: "spawn", name: "messenger", task: "Send two parts" })],
			[/Send two parts/, () => call("codemode", { code })],
			[/sent both/, say("Part two.")],
		]);
		await h.ask("start a messenger", context);
		await reportersDone();
		const messenger = (await registry()).get("messenger")!;
		assert.deepEqual(
			(await inputsBy(ROOT_CONVERSATION_ID, "conversation"))
				.filter(({ author }) => author.kind === "conversation" && author.name === "messenger")
				.map(({ said }) => said),
			["Part one.", "Part two."],
		);
		assert.deepEqual(
			(await reportsOf(messenger)).map(({ said }) => said),
			["It answered with the message above."],
		);
	});

	it("a message to a busy subagent joins its run at its next step: the run is reported once", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/start a steered one/, () => call("subagent", { action: "spawn", name: "steered", task: "Work on it" })],
			[
				/Work on it/,
				async () => {
					asked.resolve();
					await release.promise;
					return call("subagent", { action: "list" });
				},
			],
			[/steer it/, () => call("subagent", { action: "send", to: "steered", message: "One more point" })],
			[/One more point|"agents"/, say("Finished, both points.")],
		]);
		await h.ask("start a steered one", context);
		await asked.promise;
		await h.ask("steer it", context);
		const steered = (await registry()).get("steered")!;
		const open = await h.harness(context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(steered), context),
			(inbox) => JSON.stringify(inbox).includes("One more point"),
		);
		release.resolve();
		await reportersDone();
		assert.deepEqual(
			(await reportsOf(steered)).map(({ said }) => said),
			["Finished, both points."],
			"one report for the run",
		);
	});

	it("reaches a busy main agent at its next step, inside its run", async () => {
		const open = await h.harness(context);
		routed([
			[/spawn a quick one/, () => call("subagent", { action: "spawn", name: "quick", task: "Quick job" })],
			[
				/"name":"quick"/,
				async () => {
					// Main works on: its next step waits until the report is queued for it.
					await eventually(
						() => open.durable.snapshot(InboxDoc, ROOT_CONVERSATION_ID, context),
						(inbox) => JSON.stringify(inbox).includes("Quick done."),
					);
					return call("subagent", { action: "list" });
				},
			],
			[/Quick job/, say("Quick done.")],
			[/Quick done\./, say("Main saw it mid-run.")],
		]);
		await h.ask("spawn a quick one", context);
		const all = await entries(ROOT_CONVERSATION_ID);
		const at = all.findIndex(
			(entry) => inputAuthor(entry)?.kind === "subagent" && JSON.stringify(entry.model).includes("Quick done."),
		);
		assert.ok(at > 0, "reported");
		assert.equal(all[at - 1]!.kind, "pi.tool-result", "taken right after a step of main's run");
		assert.ok(JSON.stringify(all[at + 1]!.model).includes("Main saw it mid-run."), "answered in the same run");
		await reportersDone();
	});

	it("goes to the main conversation of the settlement: a replay after a move of main reports there once", async () => {
		const { store, row } = await agentRow();
		const open = await h.harness(context);
		await open.ready(context);
		const settings = await h.host.registry(SessionSettings, context);
		const branch = await open.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		// The report phase reads no objects.
		const harness = await h.host.registry(SessionHarness, context);
		const report = reporter({ settings, harness, given: undefined as never }).definition.phases.report;
		const task = {
			input: {
				to: branch.id,
				name: "replayed",
				text: "",
				author: { kind: "conversation", conversation: conversationKey(ROOT_CONVERSATION_ID), name: "main" },
				first: false,
			},
			state: {
				checkpoint: {
					phase: "report",
					outcome: { state: "answered", text: "The final report." },
					target: { main: conversationKey(ROOT_CONVERSATION_ID), run: "a1" },
				},
			},
		};
		// The phase's terminal commit fails once (the worker ended after the report's admission), then goes through.
		const ended = new Error("the worker closed before the terminal commit");
		let closing = true;
		const runtime = {
			taskId: 123456,
			readSignal: async () => undefined,
			conversation: (id: ConversationId, ctx: typeof context) => open.durable.conversation(id, ctx),
			commit: async () => {
				if (closing) throw ended;
			},
		};
		routed([]);
		await assert.rejects(report(task as never, runtime as never, context), ended);
		await store.setMain({ agentThing: row.agentThing, conversation: conversationKey(branch.id) }, context);
		try {
			await until(settings, (now) => now?.known === true && now.main === conversationKey(branch.id), context);
			closing = false;
			await report(task as never, runtime as never, context);
			const reports = [
				...(await inputsBy(ROOT_CONVERSATION_ID, "subagent")),
				...(await inputsBy(branch.id, "subagent")),
			].filter(({ said }) => said === "The final report.");
			assert.equal(reports.length, 1, "one report, to the main conversation it was admitted for");
			assert.equal((await inputsBy(branch.id, "subagent")).length, 0);
		} finally {
			await store.setMain(
				{ agentThing: row.agentThing, conversation: conversationKey(ROOT_CONVERSATION_ID) },
				context,
			);
		}
	});

	it("a script waiting for the answer that is stopped before it took it: the answer is reported", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/start a long one/, () => call("subagent", { action: "spawn", name: "long", task: "Long review" })],
			[
				/Long review/,
				async () => {
					asked.resolve();
					await release.promise;
					return say("Review done.")();
				},
			],
			[
				/wait for the review/,
				() =>
					call("codemode", {
						code: "return await tools.subagent({ action: 'answer', name: 'long', wait: true })",
					}),
			],
		]);
		await h.ask("start a long one", context);
		await asked.promise;
		const open = await h.harness(context);
		const long = (await registry()).get("long")!;
		const waiting = h.ask("wait for the review", context);
		try {
			await eventually(
				() => open.durable.commit((tx) => tx.scanTasks({ kind: "pi.subagents.reporter" }, 100), context),
				(page) => page.items.some((task) => task.memos?.["pi.signal.pi.subagents.awaited/awaited"] !== undefined),
			);
			await (await open.durable.root(context)).abort(context);
			assert.equal((await waiting).status, "unanswered");
		} finally {
			release.resolve();
		}
		await reportersDone();
		assert.deepEqual(
			(await reportsOf(long)).map(({ said }) => said),
			["Review done."],
			"reported: the script never took it",
		);
	});

	it("an answer a script waited for and took is not reported", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[
				/review and wait/,
				() =>
					call("codemode", {
						code:
							"await tools.subagent({ action: 'spawn', name: 'awaited', task: 'Quick review' }); " +
							"return await tools.subagent({ action: 'answer', name: 'awaited', wait: true });",
					}),
			],
			[
				/Quick review/,
				async () => {
					asked.resolve();
					await release.promise;
					return say("Quick review done.")();
				},
			],
			[/"state"/, say("Got it.")],
		]);
		const asking = h.ask("review and wait", context);
		await asked.promise;
		// The script waits (its reporter knows) before the subagent answers.
		const open = await h.harness(context);
		await eventually(
			() => open.durable.commit((tx) => tx.scanTasks({ kind: "pi.subagents.reporter" }, 100), context),
			(page) => page.items.some((task) => task.memos?.["pi.signal.pi.subagents.awaited/awaited"] !== undefined),
		);
		release.resolve();
		await asking;
		await reportersDone();
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /Quick review done\./, "the script's answer");
		const awaited = (await registry()).get("awaited")!;
		assert.deepEqual(await reportsOf(awaited), [], "the script took it: no report");
	});
});

describe("tools", () => {
	it("an empty allowlist offers the subagent its subagent tool alone", async () => {
		routed([
			[
				/spawn a thinker/,
				() => call("subagent", { action: "spawn", name: "thinker", task: "Think only", tools: [] }),
			],
			[/Think only/, say("Thought.")],
			[/Thought\./, say("Noted.")],
		]);
		await h.ask("spawn a thinker", context);
		const thinker = (await eventually(registry, (found) => found.has("thinker"))).get("thinker")!;
		const harness = await h.harness(context);
		const agent = await (await harness.durable.conversation(conversationId(thinker), context))!.agent(context);
		assert.deepEqual(agent.tools.map(({ name }) => name).sort(), ["subagent"], "no code mode, no other tool");
	});
});

describe("tools allowlists", () => {
	/** The newest `subagent` call's answer, parsed. */
	const answer = () =>
		JSON.parse(
			h
				.results()
				.findLast(({ tool }) => tool === "subagent")!
				.text.replace(/^[^{]*/, ""),
		) as { tools?: string[]; agents?: { name: string; tools: string[] }[] };
	/** The tools a subagent's conversation offers its model, sorted. */
	const toolsOf = async (name: string) => {
		const key = (await eventually(registry, (found) => found.has(name))).get(name)!;
		const harness = await h.harness(context);
		const agent = await (await harness.durable.conversation(conversationId(key), context))!.agent(context);
		return agent.tools.map(({ name: tool }) => tool).sort();
	};

	it("code mode only when named or brought by a namespace; each answer says exactly what the subagent got", async () => {
		const offered = await (async () => {
			routed([[/what can I give/, () => call("subagent", { action: "list" })]]);
			await h.ask("what can I give", context);
			return (
				JSON.parse(
					h
						.results()
						.findLast(({ tool }) => tool === "subagent")!
						.text.replace(/^[^{]*/, ""),
				) as { tools: { name: string }[] }
			).tools.map(({ name }) => name);
		})();
		// `list` gives the direct tools (this test's main agent has none but `subagent`, which it never gives; direct
		// tools alone are the harness's settings test's), then codemode, then the namespaces.
		assert.equal(offered[0], "codemode", `codemode, then namespaces: ${JSON.stringify(offered)}`);
		const namespace = offered[1]!;
		routed([
			[
				/spawn a scripter/,
				() => call("subagent", { action: "spawn", name: "scripter", task: "Script", tools: ["codemode"] }),
			],
			[
				/spawn a namer/,
				() => call("subagent", { action: "spawn", name: "namer", task: "Name", tools: [namespace] }),
			],
			[
				/spawn a bare one/,
				() => call("subagent", { action: "spawn", name: "bare", task: "Bare", tools: ["nothing"] }),
			],
			[/narrow the namer/, () => call("subagent", { action: "configure", name: "namer", tools: [] })],
			[/list them/, () => call("subagent", { action: "list" })],
			[/^(Script|Name|Bare)$/, say("Done.")],
		]);
		await h.ask("spawn a scripter", context);
		assert.deepEqual(answer().tools, ["codemode", "subagent"], "code mode named");
		assert.deepEqual(await toolsOf("scripter"), ["codemode", "subagent"]);
		await h.ask("spawn a namer", context);
		assert.deepEqual(answer().tools, ["codemode", namespace, "subagent"], "a namespace brings code mode");
		assert.ok((await toolsOf("namer")).includes("codemode"));
		await h.ask("spawn a bare one", context);
		assert.deepEqual(answer().tools, ["subagent"], "a name nothing offers gives nothing, no code mode");
		assert.deepEqual(await toolsOf("bare"), ["subagent"]);
		await h.ask("narrow the namer", context);
		assert.deepEqual(answer().tools, ["subagent"], "[]: subagent alone");
		await h.ask("list them", context);
		const listed = new Map(answer().agents!.map(({ name, tools }) => [name, tools]));
		assert.deepEqual(listed.get("namer"), ["subagent"]);
		assert.deepEqual(listed.get("scripter"), ["codemode", "subagent"]);
		await reportersDone();
	});
});

describe("archived, as A says", () => {
	it("list reads A's archive whoever wrote it: a person's from the page and the main agent's stop", async () => {
		const listed = async () => {
			await h.ask("list all", context);
			const answer = JSON.parse(
				h
					.results()
					.findLast(({ tool }) => tool === "subagent")!
					.text.replace(/^[^{]*/, ""),
			) as { agents: { name: string; archived: boolean }[] };
			return new Map(answer.agents.map(({ name, archived }) => [name, archived]));
		};
		routed([
			[/spawn the pair/, () => call("subagent", { action: "spawn", name: "paged", task: "Pair one" })],
			[/spawn the other/, () => call("subagent", { action: "spawn", name: "tooled", task: "Pair two" })],
			[/stop the other/, () => call("subagent", { action: "stop", name: "tooled", archive: true })],
			[/list all/, () => call("subagent", { action: "list", archived: true })],
			[/^Pair (one|two)$/, say("Ready.")],
		]);
		await h.ask("spawn the pair", context);
		await h.ask("spawn the other", context);
		const paged = (await eventually(registry, (found) => found.has("paged"))).get("paged")!;
		await reportersDone();
		assert.deepEqual(
			[...(await listed())].filter(([name]) => name === "paged"),
			[["paged", false]],
		);
		// A person's Archive (the page's: A's `archiveAgent`, the store's `archive`).
		const { store, row } = await agentRow();
		await store.archive({ agentThing: row.agentThing, conversation: paged, archived: true }, context);
		await eventually(listed, (agents) => agents.get("paged") === true);
		await h.ask("stop the other", context);
		await eventually(listed, (agents) => agents.get("tooled") === true);
		const archivedOnA = (await store.conversations.archivedOf.page({ agentThing: row.agentThing }, 100, context))
			.items;
		assert.ok(
			["paged", "tooled"].every((name) => archivedOnA.some((conversation) => conversation.name === name)),
			"A says the same",
		);
	});
});

describe("stopping", () => {
	it("the main agent's stop reports nothing; the subagent stays listed", async () => {
		const asked = Promise.withResolvers<void>();
		routed([
			[/spawn a sleeper/, () => call("subagent", { action: "spawn", name: "sleeper", task: "Sleep long" })],
			// The sleeper's request answers only once it is stopped (its request's abort).
			[
				/Sleep long/,
				(options) => {
					asked.resolve();
					return new Promise((_resolve, reject) =>
						options?.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true }),
					);
				},
			],
			[/stop the sleeper/, () => call("subagent", { action: "stop", name: "sleeper" })],
		]);
		await h.ask("spawn a sleeper", context);
		await asked.promise;
		const sleeper = (await registry()).get("sleeper")!;
		await h.ask("stop the sleeper", context);
		await reportersDone();
		assert.deepEqual(await reportsOf(sleeper), [], "no report of the main agent's own stop");
		assert.ok((await registry()).has("sleeper"), "still a subagent of the session");
	});
});

describe("stopping a run that took a steer", () => {
	it("the main agent's stop reports nothing for either message", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const consumed = Promise.withResolvers<void>();
		routed([
			[
				/start a steered sleeper/,
				() => call("subagent", { action: "spawn", name: "steerstop", task: "Work steered" }),
			],
			[
				/Work steered/,
				async () => {
					asked.resolve();
					await release.promise;
					return call("subagent", { action: "list" });
				},
			],
			[/steer the sleeper/, () => call("subagent", { action: "send", to: "steerstop", message: "Also this" })],
			[/stop the steered one/, () => call("subagent", { action: "stop", name: "steerstop" })],
			[/Also this|"agents"/, hanging(consumed)],
		]);
		await h.ask("start a steered sleeper", context);
		await asked.promise;
		await h.ask("steer the sleeper", context);
		const steerstop = (await registry()).get("steerstop")!;
		const open = await h.harness(context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(steerstop), context),
			(inbox) => JSON.stringify(inbox).includes("Also this"),
		);
		release.resolve();
		await consumed.promise;
		await h.ask("stop the steered one", context);
		await reportersDone();
		assert.deepEqual(await reportsOf(steerstop), [], "no report of the main agent's own stop");
	});
});

describe("configuring", () => {
	it("a model cleared (null) inherits the caller's again", async () => {
		const { row } = await agentRow();
		const chosen = row.model!;
		routed([
			[
				/spawn a thinker on another model/,
				() =>
					call("subagent", {
						action: "spawn",
						name: "rethink",
						task: "Think about it",
						model: { ...chosen, model: "faux-thinking" },
					}),
			],
			[/reset the thinker/, () => call("subagent", { action: "configure", name: "rethink", model: null })],
		]);
		await h.ask("spawn a thinker on another model", context);
		await reportersDone();
		const rethink = (await registry()).get("rethink")!;
		const open = await h.harness(context);
		const agent = async () =>
			(await (await open.durable.conversation(conversationId(rethink), context))!.agent(context)).model?.modelId;
		assert.equal(await agent(), "faux-thinking");
		await h.ask("reset the thinker", context);
		await open.ready(context);
		assert.equal(await agent(), chosen.model, "the caller's model again");
	});
});

describe("cost", () => {
	it("a name lookup on unchanged settings walks the registry once", async () => {
		let visits = 0;
		const named = new Map(
			Array.from({ length: 300 }, (_, i) => [ids.conversation(String(i + 2)), { name: `helper${i}` }] as const),
		);
		const each = named[Symbol.iterator].bind(named);
		// Counts each entry a walk of the map visits.
		Object.assign(named, {
			[Symbol.iterator]: function* () {
				for (const entry of each()) {
					visits++;
					yield entry;
				}
			},
		});
		const settings = { known: true, main: ids.conversation("1"), conversations: named };
		const sources = { settings: { watch: async () => ({ value: settings, stop: async () => {} }) } };
		const tool = subagentTool({} as never, sources as never, undefined as never);
		const api = { conversationId: 1, snapshot: async () => ({ run: { inputs: [5] } }) };
		const read = () => tool.execute({ action: "answer", name: "helper299" } as never, api as never, context);
		await read();
		assert.ok(visits > 0, "the first lookup indexes the names");
		visits = 0;
		await read();
		assert.equal(visits, 0, "the second reads the index");
	});
});

describe("a person's Stop", () => {
	it("is reported to the main agent as stopped", async () => {
		const asked = Promise.withResolvers<void>();
		routed([
			[/spawn a napper/, () => call("subagent", { action: "spawn", name: "napper", task: "Nap long" })],
			[
				/Nap long/,
				(options) => {
					asked.resolve();
					return new Promise((_resolve, reject) =>
						options?.signal?.addEventListener("abort", () => reject(new Error("stopped")), { once: true }),
					);
				},
			],
			[/stopped this subagent/, say("Noted.")],
		]);
		await h.ask("spawn a napper", context);
		await asked.promise;
		const napper = (await registry()).get("napper")!;
		// A person's Stop: the subagent's conversation aborted from its transcript.
		const harness = await h.harness(context);
		await (await harness.durable.conversation(conversationId(napper), context))!.abort(context);
		const reports = await eventually(
			() => reportsOf(napper),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports.map(({ author, said }) => [author.kind === "subagent" ? author.outcome : "", said]),
			[["stopped", "The user stopped this subagent."]],
		);
	});
});

describe("forking", () => {
	it("starts from the main agent's context before its turn: an earlier turn in, the spawning turn out", async () => {
		routed([
			[/remember the code word/, say("Remembered.")],
			[
				/fork a checker/,
				() => call("subagent", { action: "spawn", name: "checker", task: "Check it", context: "fork" }),
			],
			[/Check it/, say("Checked.")],
			[/Checked\./, say("Noted.")],
		]);
		await h.ask("remember the code word: heron", context);
		await h.ask("fork a checker", context);
		const checker = (await eventually(registry, (found) => found.has("checker"))).get("checker")!;
		const harness = await h.harness(context);
		const forked = (await harness.durable.conversation(conversationId(checker), context))!;
		const text = JSON.stringify((await forked.context(context)).messages);
		assert.ok(text.includes("heron"), "the earlier turn is in its context");
		assert.ok(!text.includes("fork a checker"), "the spawning turn is not");
		await reportersDone();
	});
});

describe("messages between agents", () => {
	it("a subagent's message reaches the main agent by its name; list names the subagents and the tools to give", async () => {
		const code = `return await tools.subagent({ action: "list" });`;
		routed([
			[/spawn a teller/, () => call("subagent", { action: "spawn", name: "teller", task: "Tell main hello" })],
			[/Tell main hello/, () => call("subagent", { action: "send", to: "main", message: "Hello from teller" })],
			[/"sent":true|sent/, say("Told.")],
			[/list them/, () => call("codemode", { code })],
		]);
		await h.ask("spawn a teller", context);
		const teller = (await eventually(registry, (found) => found.has("teller"))).get("teller")!;
		const messages = await eventually(
			async () =>
				(await inputsBy(ROOT_CONVERSATION_ID, "conversation")).filter(({ said }) => said === "Hello from teller"),
			(found) => found.length > 0,
		);
		assert.deepEqual(messages[0]!.author, { kind: "conversation", conversation: teller, name: "teller" });
		await reportersDone();
		await h.ask("list them", context);
		const listed = JSON.parse(
			h
				.results()
				.findLast(({ tool }) => tool === "codemode")!
				.text.replace(/^[^{]*/, ""),
		) as {
			agents: { name: string }[];
			tools: { name: string }[];
		};
		assert.ok(
			listed.agents.some(({ name }) => name === "teller"),
			"the subagents by name",
		);
		assert.ok(listed.tools.length > 0 && !listed.tools.some(({ name }) => name === "subagent"), "the tools to give");
	});
});

describe("orphans", () => {
	it("ends an anchor no registry row names when the harness opens", async () => {
		const harness = await h.harness(context);
		const anchor = await harness.durable.commit(async (tx) => {
			const id = await tx.createTask(Anchor, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
				background: true,
			});
			await tx.createConversation({ ownership: { kind: "task", taskId: id } });
			return id;
		}, context);
		await h.restart(context);
		const reopened = await h.harness(context);
		await eventually(
			async () => (await reopened.durable.getTask(anchor, context))?.state.status,
			(status) => status === "terminal",
		);
	});
});

describe("one-shots", () => {
	it("are a script's: a model's direct spawn with once or a schema is refused, told to spawn a normal subagent", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } } };
		routed([
			[
				/spawn a direct one-shot/,
				() => call("subagent", { action: "spawn", name: "direct", task: "Job", once: true }),
			],
			[
				/spawn a direct schema/,
				() => call("subagent", { action: "spawn", name: "shaped", task: "Job", once: true, schema }),
			],
		]);
		for (const ask of ["spawn a direct one-shot", "spawn a direct schema"]) {
			await h.ask(ask, context);
			const result = h.results().findLast(({ tool }) => tool === "subagent")!;
			assert.ok(result.isError, `${ask}: refused`);
			assert.match(result.text, /once is for scripts; spawn a normal subagent/);
		}
		const names = await registry();
		assert.equal(names.has("direct") || names.has("shaped"), false, "none spawned");
	});
});

describe("waiting for an answer", () => {
	it("is a script's: a model's direct answer with wait is refused, told to end its turn", async () => {
		routed([
			[/spawn a quick one/, () => call("subagent", { action: "spawn", name: "quick", task: "Quick task" })],
			[/Quick task/, say("Quick answer.")],
			[/wait directly/, () => call("subagent", { action: "answer", name: "quick", wait: true })],
		]);
		await h.ask("spawn a quick one", context);
		await h.ask("wait directly", context);
		const result = h.results().findLast(({ tool }) => tool === "subagent")!;
		assert.ok(result.isError, "refused");
		assert.match(result.text, /end your turn: the answer comes to you as a message/);
	});
});

describe("review round 1 recheck", () => {
	it("answer({ wait }) waits for the run it read and tells only that run's reporter", async () => {
		const open = await h.harness(context);
		const settings = await h.host.registry(SessionSettings, context);
		const harness = await h.host.registry(SessionHarness, context);
		const enteredA = Promise.withResolvers<void>();
		const enteredB = Promise.withResolvers<void>();
		const releaseA = Promise.withResolvers<void>();
		const releaseB = Promise.withResolvers<void>();
		routed([
			[
				/spawn a two-turner/,
				() => call("subagent", { action: "spawn", name: "twoturn", task: "First blocked task" }),
			],
			[
				/First blocked task/,
				async () => {
					enteredA.resolve();
					await releaseA.promise;
					return say("Answer A.")();
				},
			],
			[
				/queue a follow-up/,
				() => call("subagent", { action: "send", to: "twoturn", message: "Second blocked task" }),
			],
			[
				/Second blocked task/,
				async () => {
					enteredB.resolve();
					await releaseB.promise;
					return say("Answer B.")();
				},
			],
		]);
		await h.ask("spawn a two-turner", context);
		await enteredA.promise;
		await h.ask("queue a follow-up", context);
		const twoturn = (await registry()).get("twoturn")!;
		const id = conversationId(twoturn);
		await eventually(
			() => open.durable.snapshot(InboxDoc, id, context),
			(inbox) => JSON.stringify(inbox).includes("Second blocked task"),
		);
		const tool = subagentTool(
			open.objects!,
			{ settings, harness, given: undefined as never },
			reporter({ settings, harness, given: undefined as never }),
		);
		const root = await open.durable.root(context);
		const waiter = (await open.durable.commit((tx) => tx.scanTasks({ status: "terminal" }, 1), context)).items[0]!.id;
		let first = true;
		// Run A ends and run B starts before the call reads the run.
		const commit = async (...args: Parameters<typeof open.durable.commit>) => {
			if (first) {
				first = false;
				releaseA.resolve();
				await enteredB.promise;
			}
			return open.durable.commit(...args);
		};
		const api = {
			conversationId: root.id,
			// A script's nested call.
			callId: "call/1",
			taskId: waiter,
			commit,
			snapshot: open.durable.snapshot.bind(open.durable),
		};
		const got = tool.execute({ action: "answer", wait: true, name: "twoturn" } as never, api as never, context);
		await eventually(
			() => open.durable.commit((tx) => tx.scanTasks({ kind: "pi.subagents.reporter" }, 100), context),
			(page) => page.items.some((task) => task.memos?.["pi.signal.pi.subagents.awaited/awaited"] !== undefined),
		);
		releaseB.resolve();
		assert.match(JSON.stringify(await got), /Answer B\./, "the run it read");
		await reportersDone();
		assert.deepEqual(
			(await reportsOf(twoturn)).map(({ said }) => said),
			["Answer A."],
			"run A reported; run B taken by the call",
		);
	});

	it("a spawn by a top-level conversation that is not main is not stamped main", async () => {
		const open = await h.harness(context);
		await open.ready(context);
		const branch = await open.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		routed([
			[/spawn from a branch/, () => call("subagent", { action: "spawn", name: "branchkid", task: "Branch work" })],
		]);
		await (await branch.submit({ type: "input", content: "spawn from a branch" }, context)).wait(context);
		await reportersDone();
		const branchkid = (await registry()).get("branchkid")!;
		const [input] = await inputsBy(conversationId(branchkid), "conversation");
		assert.equal(input!.author.kind === "conversation" && input!.author.conversation, conversationKey(branch.id));
		assert.notEqual(input!.author.kind === "conversation" && input!.author.main, true, "not main when sent");
	});

	it("a steer a run took after a script began waiting for it is not reported: the script took the answer", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/make a producer/, () => call("subagent", { action: "spawn", name: "producer", task: "Blocked producer" })],
			[
				/Blocked producer/,
				async () => {
					asked.resolve();
					await release.promise;
					return call("subagent", { action: "list" });
				},
			],
			[
				/make a consumer/,
				() => call("subagent", { action: "spawn", name: "consumer", task: "Take the producer's answer" }),
			],
			[
				/Take the producer's answer/,
				() =>
					call("codemode", {
						code: "return await tools.subagent({ action: 'answer', wait: true, name: 'producer' })",
					}),
			],
			[/push a late point/, () => call("subagent", { action: "send", to: "producer", message: "Extra steer" })],
			[/Extra steer|"agents"/, say("Finished with the steer.")],
			[/"state"/, say("Consumer got the answer.")],
		]);
		await h.ask("make a producer", context);
		await asked.promise;
		await h.ask("make a consumer", context);
		const open = await h.harness(context);
		const producer = (await registry()).get("producer")!;
		await eventually(
			() => open.durable.commit((tx) => tx.scanTasks({ kind: "pi.subagents.reporter" }, 100), context),
			(page) => page.items.some((task) => task.memos?.["pi.signal.pi.subagents.awaited/awaited"] !== undefined),
		);
		await h.ask("push a late point", context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(producer), context),
			(inbox) => JSON.stringify(inbox).includes("Extra steer"),
		);
		release.resolve();
		await reportersDone();
		const consumer = (await registry()).get("consumer")!;
		assert.match(
			JSON.stringify(await entries(conversationId(consumer))),
			/Finished with the steer\./,
			"taken by the consumer's script",
		);
		assert.deepEqual(await reportsOf(producer), [], "one delivery: taken by the consumer's script");
	});

	it("a failed run that took a steer reports once per input, each in full", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[
				/start a failing one/,
				() => call("subagent", { action: "spawn", name: "fail2", task: "Blocking failed run" }),
			],
			[
				/Blocking failed run/,
				async () => {
					asked.resolve();
					await release.promise;
					return call("subagent", { action: "list" });
				},
			],
			[/queue a point/, () => call("subagent", { action: "send", to: "fail2", message: "Other point" })],
			[/Other point|"agents"/, () => fauxAssistantMessage([], { stopReason: "error", errorMessage: "401 no" })],
			[/Failed: model_error/, say("Noted.")],
		]);
		await h.ask("start a failing one", context);
		await asked.promise;
		await h.ask("queue a point", context);
		const fail2 = (await registry()).get("fail2")!;
		const open = await h.harness(context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(fail2), context),
			(inbox) => JSON.stringify(inbox).includes("Other point"),
		);
		release.resolve();
		await reportersDone();
		assert.equal(
			(await open.durable.snapshot(LiveDoc, conversationId(fail2), context))!.runFailure!.inputs.length,
			2,
		);
		assert.deepEqual(
			(await reportsOf(fail2)).map(({ author }) => author.kind === "subagent" && author.outcome),
			["failed", "failed"],
			"one report per input of the failed run",
		);
	});

	it("a failed input replayed after later runs reports its own failure, whatever failed before it", async () => {
		const busy = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const fail = (message: string) => () => fauxAssistantMessage([], { stopReason: "error", errorMessage: message });
		routed([
			[
				/start two failures/,
				() => call("subagent", { action: "spawn", name: "twofail", task: "Hold the first generation" }),
			],
			[
				/Hold the first generation/,
				async () => {
					busy.resolve();
					await release.promise;
					return fail("401 trace from the first run")();
				},
			],
			[
				/queue a late steer/,
				() => call("subagent", { action: "send", to: "twofail", message: "Start a new generation" }),
			],
			[/Start a new generation|Resume queued work/, fail("401 trace from the second run")],
			[/Replace live/, say("The third succeeded.")],
		]);
		await h.ask("start two failures", context);
		await busy.promise;
		await h.ask("queue a late steer", context);
		const twofail = (await registry()).get("twofail")!;
		const id = conversationId(twofail);
		const open = await h.harness(context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, id, context),
			(inbox) => JSON.stringify(inbox).includes("Start a new generation"),
		);
		release.resolve();
		const first = await eventually(
			() => open.durable.snapshot(LiveDoc, id, context),
			(live) => live?.runFailure?.detail === "401 trace from the first run",
		);
		const child = (await open.durable.conversation(id, context))!;
		await (await child.submit({ type: "input", content: "Resume queued work" }, context)).wait(context);
		await reportersDone();
		const second = (await open.durable.snapshot(LiveDoc, id, context))!.runFailure!;
		assert.notEqual(first!.runFailure!.taskId, second.taskId, "two runs");
		assert.equal(second.detail, "401 trace from the second run");
		// The steer's failure is its own: reported though an earlier run failed for the same reason.
		const failures = async () =>
			(await reportsOf(twofail))
				.filter(({ author }) => author.kind === "subagent" && author.outcome === "failed")
				.map(({ said }) => said);
		await eventually(failures, (found) => found.length >= 2);
		assert.deepEqual(
			(await failures()).toSorted(),
			["Failed: model_error. 401 trace from the first run", "Failed: model_error. 401 trace from the second run"],
			"each failure reported, the second too",
		);
	});

	it("a recovered spawn whose model this worker lacks sends nothing and reports why", async () => {
		const provider = await testModelProvider(
			t,
			{ workspace: h.workspace, by: await owner(t, context), name: "absent after a restart" },
			context,
		);
		const { store, row } = await agentRow();
		const open = await h.harness(context);
		await open.ready(context);
		const settings = await h.host.registry(SessionSettings, context);
		const harness = await h.host.registry(SessionHarness, context);
		const R = reporter({ settings, harness, given: undefined as never });
		// The spawn's commit as a restart finds it, before A's row applied: the anchor, its conversation, its reporter.
		const id = await open.durable.commit(async (tx) => {
			const anchor = await tx.createTask(Anchor, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
				background: true,
			});
			const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
			const child = await tx.createConversation(ownership);
			await tx.createTask(
				R,
				{
					to: child.id,
					name: "recovered",
					text: "Not for the default provider",
					first: true,
					author: {
						kind: "conversation",
						conversation: conversationKey(ROOT_CONVERSATION_ID),
						name: "main",
						main: true,
					},
				},
				ownership,
			);
			return child.id;
		}, context);
		routed([[/Not for the default provider/, say("Ran on the inherited provider.")]]);
		await store.addAgent(
			{
				agentThing: row.agentThing,
				agent: {
					conversation: conversationKey(id),
					name: "recovered",
					model: { provider, model: ids.model("faux-1"), thinking: "off" },
				},
			},
			context,
		);
		await reportersDone();
		assert.equal(
			(await entries(id)).some((entry) => entry.model?.[0]?.role === "assistant"),
			false,
			"never answered on another provider",
		);
		const [notSent] = await eventually(
			() => reportsOf(conversationKey(id)),
			(found) => found.length > 0,
		);
		assert.match(notSent!.said, /isn't available here; the task was not sent/);
	});

	it("waits for a person's input to a restored one-shot with a schema through its submission", async () => {
		const open = await h.harness(context);
		const { store, row } = await agentRow();
		const waiting = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
		routed([
			[
				/start a oncer/,
				() =>
					call("codemode", {
						code: `await tools.subagent({ action: "spawn", name: "restored", task: "First task", once: true, schema: ${JSON.stringify(schema)} }); return "started";`,
					}),
			],
			[/First task/, () => call("reply", { n: 2 })],
			[
				/Next person input/,
				async () => {
					waiting.resolve();
					await release.promise;
					return call("reply", { n: 3 });
				},
			],
			[
				/take the latest/,
				() =>
					call("codemode", {
						code: "return await tools.subagent({ action: 'answer', name: 'restored', wait: true })",
					}),
			],
		]);
		await h.ask("start a oncer", context);
		await reportersDone();
		const restored = (await registry()).get("restored")!;
		await store.archive({ agentThing: row.agentThing, conversation: restored, archived: false }, context);
		const settings = await h.host.registry(SessionSettings, context);
		await until(
			settings,
			(now) => now?.known === true && now.conversations.get(restored)?.archived !== true,
			context,
		);
		await open.ready(context);
		await open.submit(
			restored,
			{ text: "Next person input", author: await owner(t, context), requestId: "person-next" },
			context,
		);
		await waiting.promise;
		const read = h.ask("take the latest", context);
		// The main agent's answer call under way (or already ended, refused).
		await Promise.race([
			read,
			eventually(
				() => open.durable.snapshot(LiveDoc, ROOT_CONVERSATION_ID, context),
				(live) => (live?.tools ?? []).some((slot) => slot.name === "codemode" && slot.status === "running"),
			),
		]);
		release.resolve();
		await read;
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.equal(result.isError, false, "answered, no error");
		assert.match(result.text, /"n":\s*3/, "the person's run's reply");
	});

	it("a one-shot's archive waits out a holding missing for a moment", async () => {
		const open = await h.harness(context);
		const { store, row } = await agentRow();
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const checked = Promise.withResolvers<void>();
		routed([
			[
				/spawn a gapped one-shot/,
				() =>
					call("codemode", {
						code: "await tools.subagent({ action: 'spawn', name: 'oncegap', task: 'Blocked result', once: true }); return 'started';",
					}),
			],
			[
				/Blocked result/,
				async () => {
					entered.resolve();
					await release.promise;
					return say("Plain final.")();
				},
			],
		]);
		await h.ask("spawn a gapped one-shot", context);
		await entered.promise;
		const oncegap = (await registry()).get("oncegap")!;
		const original = Object.getOwnPropertyDescriptor(open, "objects")!;
		Object.defineProperty(open, "objects", {
			...original,
			get() {
				checked.resolve();
				return undefined;
			},
		});
		release.resolve();
		await checked.promise;
		Object.defineProperty(open, "objects", original);
		// It waits for the holding to be given again (as after a hand-over: the parts run again); here, a new worker's.
		await h.restart(context);
		await reportersDone();
		const archived = (await store.conversations.archivedOf.page({ agentThing: row.agentThing }, 100, context)).items;
		assert.ok(
			archived.some(({ conversation }) => conversation === oncegap),
			"archived once the holding was back",
		);
	});
});
