// The subagent tools on a real session's worker (target §9, "Subagents"; `testHarness` with the agent thing's settings),
// called by scripts as the model writes them: a spawn registers the subagent on A and its answer reaches the main agent
// as one report; a one-shot with a schema answers through `reply` (asked once more when its first run ended without
// it), its value the script's result, archived and never reported; a subagent may not spawn, nor anyone one named main;
// an empty allowlist leaves it code mode with send, answer and list alone; the main agent's own stop reports nothing; a
// fork starts from the main agent's context before its turn; an anchor no registry row names is ended when the harness
// opens; the archive follower gives way to the session's end while its Stop waits for the parts or its abort runs,
// never stops a run sent after a restore that came during that wait, archives again after such a restore, and skips a
// row with no conversation (its own world: it drives the settings and the parts' readiness).

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type JsonValue,
	obj,
	type P4Principal,
	plugin,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import {
	type ConversationKey,
	conversationId,
	conversationKey,
	INPUT_ENTRY,
	type InputAuthor,
	inputAuthor,
} from "@earendil-works/p4/v1/harness";
import type { AgentKind, ConversationInfo } from "@earendil-works/p4/v1/sessions";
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
} from "@earendil-works/p4/v1/worker";
import { SessionHarness, SessionSettings } from "@earendil-works/p4/v1/worker/harness";
import { StopsDoc, stopConversation } from "@earendil-works/p4/v1/worker/sessions";
import type { AssistantMessage, FauxResponseFactory } from "@earendil-works/pi-ai";
import { InboxDoc } from "@earendil-works/pi-durable";
import {
	FAUX,
	harnessWorld,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	partFacet,
	SENDER,
	SETTINGS,
} from "../../../test/harness-world.ts";
import { asAgents } from "../../../test/sessions-server.ts";
import { eventually } from "../../../test/until.ts";
import { migrateCarrier } from "../legacy.ts";
import { type SubagentAction, subagentTool } from "../names.ts";
import { Anchor, carrier, requestOf } from "../tasks.ts";
import { subagentTools } from "../tool.ts";
import subagentsFacet from "../worker.ts";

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

/** A script calling subagent tool `action` with `args`, answering what it answers. */
const script = (action: SubagentAction, args: { readonly [name: string]: JsonValue }) =>
	`return await tools.${subagentTool(action)}(${JSON.stringify(args)});`;

/** A model message running a script that calls subagent tool `action` with `args`. */
const subagent = (action: SubagentAction, args: { readonly [name: string]: JsonValue }) =>
	call("codemode", { code: script(action, args) });

/** The subagent tool of `action` as the worker makes it from `made` (the session's objects, sources and carrier). */
function toolOf(action: SubagentAction, ...made: Parameters<typeof subagentTools>) {
	return subagentTools(...made).find(({ name }) => name === subagentTool(action))!;
}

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

/** Waits until no carrier is live (each message's report sent, or none due). */
async function carriersDone(): Promise<void> {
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

/** Runs `fn` with the session's agent thing (A) held as its agents. */
function onA<T>(fn: (a: Reference<(typeof AgentKind)["contract"]>, ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return asAgents(t.host, h.session, fn, context);
}

/** A's subagents, archived (`archived`) or not, as its agents read them. */
function conversationsOnA(archived: boolean) {
	return onA(
		async (a, ctx): Promise<readonly ConversationInfo[]> =>
			archived
				? (await until(a.archivedSubagents, () => true, ctx)).rows
				: (await until(a.conversations, () => true, ctx)).rows,
	);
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

/** The worker's sources as the subagents' tasks and tool read them (the session's objects never given: unused here). */
async function sources() {
	const settings = await h.host.registry(SessionSettings, context);
	const harness = await h.host.registry(SessionHarness, context);
	return { settings, harness, given: undefined as never };
}

/** The session's subagents' rows on A (the registry), by name. */
async function registry(): Promise<ReadonlyMap<string, ConversationKey>> {
	const rows = await onA(async (a, ctx) => (await until(a.settings, () => true, ctx)).rows);
	return new Map(
		rows.flatMap(({ name, conversation }) => (name === undefined ? [] : [[name, conversation] as const])),
	);
}

describe("spawning", () => {
	it("registers the subagent on A, and its answer reaches the main agent as one report", async () => {
		routed([
			[/spawn a reviewer/, () => subagent("spawn", { name: "reviewer", task: "Review the diff" })],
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
		routed([[/spawn main/, () => subagent("spawn", { name: "main", task: "Anything" })]]);
		await h.ask("spawn main", context);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.ok(result.isError && result.text.includes("main names the main agent"), "refused by its name");
		assert.equal((await registry()).has("main"), false, "no subagent named main");
	});

	it("refuses a subagent's spawn: subagents start no subagents", async () => {
		routed([
			[/spawn a helper/, () => subagent("spawn", { name: "helper", task: "Spawn a grandchild" })],
			[/Spawn a grandchild/, () => subagent("spawn", { name: "grandchild", task: "nothing" })],
			[/is for the session's top-level conversations, not a subagent's/, say("Refused.")],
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
		assert.ok(
			said.includes(
				"harness: pi__subagents__tools__spawn is for the session's top-level conversations, not a subagent's",
			),
			"the refusal, the helper's tool result",
		);
	});
});

describe("spawning, cut off or refused", () => {
	it("a restart after the registration and before the task was submitted: its carrier submits it then", async () => {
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
			[/spawn a survivor/, () => subagent("spawn", { name: "survivor", task: "Durable work" })],
			[/Durable work/, say("Finished.")],
		]);
		const asking = h.ask("spawn a survivor", context).catch(() => undefined);
		await registered.promise;
		const survivor = (await registry()).get("survivor")!;
		await h.restart(context);
		await asking;
		open.ready = ready;
		await carriersDone();
		assert.deepEqual(
			(await inputsBy(conversationId(survivor), "conversation")).map(({ said }) => said),
			["Durable work"],
			"the task submitted once, after the restart",
		);
		// The report waits in main's inbox until main's run, resumed by the restart, ends its script (its spawn interrupted).
		const reports = await eventually(
			() => reportsOf(survivor),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			reports.map(({ said }) => said),
			["Finished."],
		);
		// The restarted worker's reports keep it: registered and listed on A.
		assert.equal((await registry()).get("survivor"), survivor, "still registered after the restart");
		const listed = await conversationsOnA(false);
		assert.ok(
			listed.some(({ conversation }) => conversation === survivor),
			"still listed after the restart",
		);
	});

	it("never runs on a model A offers but the worker still lacks once ready: registered, never sent, reported", async () => {
		const provider = await testModelProvider(
			t,
			{ workspace: h.workspace, by: await owner(t, context), name: "only on the server" },
			context,
		);
		routed([
			[
				/spawn elsewhere/,
				() =>
					subagent("spawn", {
						name: "elsewhere",
						task: "Run on the other provider",
						model: { provider, model: "faux-1", thinking: "off" },
					}),
			],
			[/Run on the other provider/, say("Ran on the wrong provider.")],
		]);
		await h.ask("spawn elsewhere", context);
		const elsewhere = (await registry()).get("elsewhere")!;
		await carriersDone();
		// The spawn submits before its call returns: no input there now is none ever.
		assert.deepEqual(
			await inputsBy(conversationId(elsewhere), "conversation"),
			[],
			"no subagent on a model this worker lacks",
		);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.ok(!result.isError, "A offers it: the spawn registers it");
		assert.match(
			result.text,
			/It never ran: the model faux-1 of provider .* isn't available here; the task was not sent/,
		);
		const [notSent] = await eventually(
			() => reportsOf(elsewhere),
			(found) => found.length > 0,
		);
		assert.match(notSent!.said, /isn't available here; the task was not sent/);
	});

	it("refuses a model the session's providers don't offer, through A: nothing registered, nothing run", async () => {
		const chosen = (await onA((a, ctx) => until(a.model, () => true, ctx)))!;
		routed([
			[
				/spawn on nothing/,
				() =>
					subagent("spawn", {
						name: "nowhere",
						task: "Run on no model",
						model: { ...chosen, model: "faux-none" },
					}),
			],
			[/Run on no model/, say("Ran anyway.")],
		]);
		await h.ask("spawn on nothing", context);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.ok(result.isError, "refused");
		assert.match(result.text, /model faux-none of .* is not offered to session/);
		assert.equal((await registry()).has("nowhere"), false, "nothing registered");
		await carriersDone();
	});
});

describe("a one-shot without a schema", () => {
	it("resolves the script's call with its text, reports nothing, is archived and frees its name", async () => {
		const code =
			"const a = await tools.pi__subagents__tools__spawn({ name: 'plain', once: true, task: 'Plain job' }); " +
			"const b = await tools.pi__subagents__tools__spawn({ name: 'plain', once: true, task: 'Plain job again' }); " +
			"return [a, b];";
		routed([
			[/start a plain one-shot/, () => call("codemode", { code })],
			[/Plain job again/, say("Second answer.")],
			[/Plain job/, say("Plain answer.")],
		]);
		await h.ask("start a plain one-shot", context);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /"text":\s*"Plain answer\."[\s\S]*"text":\s*"Second answer\."/, "each call's answer");
		await carriersDone();
		const archived = await conversationsOnA(true);
		const plains = archived.filter(({ name }) => name === "plain").map(({ conversation }) => conversation);
		assert.equal(plains.length, 2, "both archived: the first freed its name for the second");
		for (const plain of plains) {
			assert.deepEqual(await reportsOf(plain), [], "the script took its answer: no report");
			assert.equal((await inputsBy(conversationId(plain), "conversation")).length, 1, "asked nothing more");
		}
	});
});

describe("a one-shot with a schema", () => {
	it("answers through reply, asked once more after a run without it; the script gets the result; no report", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
		const code =
			`return await tools.pi__subagents__tools__spawn({ name: "counter", task: "Count the files", once: true, ` +
			`schema: ${JSON.stringify(schema)} });`;
		routed([
			[/count once/, () => call("codemode", { code })],
			[/Count the files/, say("About three, I think.")],
			[/Call the reply tool/, () => call("reply", { n: 3 })],
			[/"result"/, say("Three.")],
		]);
		assert.equal((await h.ask("count once", context)).status, "done");
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /"result":\s*\{\s*"n":\s*3\s*\}/, "the reply's value, the script's result");
		await carriersDone();
		const counter = (await conversationsOnA(true)).find(({ name }) => name === "counter")!.conversation;
		assert.deepEqual(await reportsOf(counter), [], "the script took its answer: no report");
	});

	it("a schema needs wait or once, and is for spawn", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } } };
		const kept = `return await tools.pi__subagents__tools__spawn({ name: "kept", task: "Job", schema: ${JSON.stringify(schema)} });`;
		const sent = `return await tools.pi__subagents__tools__send({ to: "kept", message: "More", wait: true, schema: ${JSON.stringify(schema)} });`;
		routed([
			[/a kept one with a schema/, () => call("codemode", { code: kept })],
			[/a send with a schema/, () => call("codemode", { code: sent })],
		]);
		await h.ask("a kept one with a schema", context);
		assert.match(h.results().findLast(({ tool }) => tool === "codemode")!.text, /schema needs wait or once/);
		await h.ask("a send with a schema", context);
		assert.ok(
			h
				.results()
				.findLast(({ tool }) => tool === "codemode")!
				.text.includes("schema: unknown field"),
			"a send takes no schema: schema is for spawn",
		);
	});
});

describe("a one-shot's reply beside another call", () => {
	it("ends the run after its round, its value kept", async () => {
		const schema = { type: "object", properties: { n: { type: "number" } }, required: ["n"] };
		let more = 0;
		const code =
			`return await tools.pi__subagents__tools__spawn({ name: "mixed", task: "Give a mixed reply", once: true, ` +
			`schema: ${JSON.stringify(schema)} });`;
		routed([
			[/mixed once/, () => call("codemode", { code })],
			[
				/Give a mixed reply/,
				() =>
					fauxAssistantMessage(
						[fauxToolCall("reply", { n: 9 }), fauxToolCall("codemode", { code: script("list", {}) })],
						{
							stopReason: "toolUse",
						},
					),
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
		await carriersDone();
		const mixed = (await conversationsOnA(true)).find(({ name }) => name === "mixed")!.conversation;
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
			[/spawn a breaker/, () => subagent("spawn", { name: "breaker", task: "Break now" })],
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
});

describe("reports, what they say", () => {
	it("an answer is reported verbatim", async () => {
		const text = "  indented code\nnext  ";
		routed([
			[/start verbatim/, () => subagent("spawn", { name: "verbatim", task: "Please indent" })],
			[/Please indent/, say(text)],
		]);
		await h.ask("start verbatim", context);
		await carriersDone();
		const verbatim = (await registry()).get("verbatim")!;
		assert.deepEqual(
			(await reportsOf(verbatim)).map(({ said }) => said),
			[text],
			"the answer's words exactly",
		);
	});

	it("a refused send is no message sent: the answer with its words is reported", async () => {
		routed([
			[/start a bad sender/, () => subagent("spawn", { name: "badsend", task: "Send badly" })],
			[/Send badly/, () => subagent("send", { to: "main", message: 42 })],
			[/.*/, say("My actual answer.")],
		]);
		await h.ask("start a bad sender", context);
		await carriersDone();
		const badsend = (await registry()).get("badsend")!;
		assert.deepEqual(
			(await reportsOf(badsend)).map(({ said }) => said),
			["My actual answer."],
		);
	});

	it("a script's sends reach the main agent each, and its answer is reported as it said it", async () => {
		const code =
			"for (const message of ['Part one.', 'Part two.']) await tools.pi__subagents__tools__send({ to: 'main', message }); " +
			"return 'sent both';";
		routed([
			[/start a messenger/, () => subagent("spawn", { name: "messenger", task: "Send two parts" })],
			[/Send two parts/, () => call("codemode", { code })],
			[/sent both/, say("Part two.")],
		]);
		await h.ask("start a messenger", context);
		await carriersDone();
		const messenger = (await registry()).get("messenger")!;
		assert.deepEqual(
			(await inputsBy(ROOT_CONVERSATION_ID, "conversation"))
				.filter(({ author }) => author.kind === "conversation" && author.name === "messenger")
				.map(({ said }) => said),
			["Part one.", "Part two."],
		);
		assert.deepEqual(
			(await reportsOf(messenger)).map(({ said }) => said),
			["Part two."],
		);
	});

	it("a message to a busy subagent joins its run at its next step: the run is reported once", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/start a steered one/, () => subagent("spawn", { name: "steered", task: "Work on it" })],
			[
				/Work on it/,
				async () => {
					asked.resolve();
					await release.promise;
					return subagent("list", {});
				},
			],
			[/steer it/, () => subagent("send", { to: "steered", message: "One more point" })],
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
		await carriersDone();
		assert.deepEqual(
			(await reportsOf(steered)).map(({ said }) => said),
			["Finished, both points."],
			"one report for the run",
		);
	});

	it("reaches a busy main agent at its next step, inside its run", async () => {
		const open = await h.harness(context);
		routed([
			[/spawn a quick one/, () => subagent("spawn", { name: "quick", task: "Quick job" })],
			[
				/"name":\s*"quick"/,
				async () => {
					// Main works on: its next step waits until the report is queued for it.
					await eventually(
						() => open.durable.snapshot(InboxDoc, ROOT_CONVERSATION_ID, context),
						(inbox) => JSON.stringify(inbox).includes("Quick done."),
					);
					return subagent("list", {});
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
		await carriersDone();
	});

	it("a script's send with wait gets the answer and main hears nothing; a kept subagent stays for more", async () => {
		routed([
			[/start a critic/, () => subagent("spawn", { name: "critic", task: "Wait for plans" })],
			[/Wait for plans/, say("Ready.")],
			[
				/ask the critic/,
				() =>
					call("codemode", {
						code: "return await tools.pi__subagents__tools__send({ to: 'critic', message: 'Does this plan hold?', wait: true });",
					}),
			],
			[/Does this plan hold/, say("It holds.")],
		]);
		await h.ask("start a critic", context);
		await carriersDone();
		const critic = (await registry()).get("critic")!;
		const before = (await reportsOf(critic)).length;
		await h.ask("ask the critic", context);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.match(result.text, /"text":\s*"It holds\."/, "the script's answer");
		await carriersDone();
		assert.equal((await reportsOf(critic)).length, before, "no report of the waited answer");
		assert.equal((await registry()).get("critic"), critic, "kept, not archived");
	});

	it("a waited answer a run of other messages ended too reaches main once, by its carrier or not at all", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/start a shared one/, () => subagent("spawn", { name: "shared", task: "Hold on" })],
			[
				/Hold on/,
				async () => {
					asked.resolve();
					await release.promise;
					return subagent("list", {});
				},
			],
			[
				/wait on it too/,
				() =>
					call("codemode", {
						code: "return await tools.pi__subagents__tools__send({ to: 'shared', message: 'And this', wait: true });",
					}),
			],
			[/"agents"|And this/, say("Both done.")],
		]);
		await h.ask("start a shared one", context);
		await asked.promise;
		const waiting = h.ask("wait on it too", context);
		const open = await h.harness(context);
		const shared = (await registry()).get("shared")!;
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(shared), context),
			(inbox) => JSON.stringify(inbox).includes("And this"),
		);
		release.resolve();
		await waiting;
		await carriersDone();
		assert.ok((await reportsOf(shared)).length <= 1, "the run's one answer reported at most once");
	});
});

describe("tools", () => {
	it("an empty allowlist offers the subagent code mode with send, answer and list alone", async () => {
		routed([
			[/spawn a thinker/, () => subagent("spawn", { name: "thinker", task: "Think only", tools: [] })],
			[/Think only/, say("Thought.")],
			[/Thought\./, say("Noted.")],
		]);
		await h.ask("spawn a thinker", context);
		const thinker = (await eventually(registry, (found) => found.has("thinker"))).get("thinker")!;
		const harness = await h.harness(context);
		const agent = await (await harness.durable.conversation(conversationId(thinker), context))!.agent(context);
		assert.deepEqual(
			agent.tools.map(({ name }) => name),
			["codemode"],
			"code mode, no other tool",
		);
		assert.deepEqual(
			agent.callable.map(({ name }) => name).sort(),
			(["answer", "list", "send"] as const).map(subagentTool),
			"its scripts call send, answer and list alone",
		);
	});
});

describe("tools allowlists", () => {
	/** What every subagent keeps whatever its allowlist: code mode, and send, answer and list of the subagent tools. */
	const KEPT = ["codemode", ...(["send", "answer", "list"] as const).map(subagentTool)];
	/** The newest script's answer, parsed. */
	const answer = () =>
		JSON.parse(
			h
				.results()
				.findLast(({ tool }) => tool === "codemode")!
				.text.replace(/^[^{]*/, ""),
		) as { tools?: string[]; agents?: { name: string; tools: string[] }[] };
	/** The tools a subagent's conversation offers its model, sorted. */
	const toolsOf = async (name: string) => {
		const key = (await eventually(registry, (found) => found.has(name))).get(name)!;
		const harness = await h.harness(context);
		const agent = await (await harness.durable.conversation(conversationId(key), context))!.agent(context);
		return agent.tools.map(({ name: tool }) => tool).sort();
	};

	it("code mode with send, answer and list always, a namespace when named; each answer says exactly what the subagent got", async () => {
		const offered = await (async () => {
			routed([[/what can I give/, () => subagent("list", {})]]);
			await h.ask("what can I give", context);
			return (
				JSON.parse(
					h
						.results()
						.findLast(({ tool }) => tool === "codemode")!
						.text.replace(/^[^{]*/, ""),
				) as { tools: { name: string }[] }
			).tools.map(({ name }) => name);
		})();
		// Direct tools first, then Code Mode, then its namespaces (the subagent tools' is implicit).
		assert.deepEqual(offered.slice(0, 1), ["codemode"]);
		const namespace = offered[1]!;
		routed([
			[/spawn a scripter/, () => subagent("spawn", { name: "scripter", task: "Script", tools: ["codemode"] })],
			[/spawn a namer/, () => subagent("spawn", { name: "namer", task: "Name", tools: [namespace] })],
			[/spawn a bare one/, () => subagent("spawn", { name: "bare", task: "Bare", tools: ["nothing"] })],
			[/narrow the namer/, () => subagent("update", { name: "namer", tools: [] })],
			[/list them/, () => subagent("list", {})],
			[/^(Script|Name|Bare)$/, say("Done.")],
		]);
		await h.ask("spawn a scripter", context);
		assert.deepEqual(answer().tools, [...KEPT], "code mode named");
		assert.deepEqual(await toolsOf("scripter"), ["codemode"]);
		await h.ask("spawn a namer", context);
		assert.deepEqual(answer().tools, [...KEPT, namespace], "a namespace named");
		assert.ok((await toolsOf("namer")).includes("codemode"));
		await h.ask("spawn a bare one", context);
		assert.deepEqual(answer().tools, [...KEPT], "a name nothing offers gives nothing");
		assert.deepEqual(await toolsOf("bare"), ["codemode"]);
		const bare = (await registry()).get("bare")!;
		const { settings } = await sources();
		assert.deepEqual(
			settings.value?.known === true ? settings.value.conversations.get(bare)?.tools : "unknown",
			[],
			"A stores only the selectors that name something offered: what applies is what the call answered",
		);
		await h.ask("narrow the namer", context);
		assert.deepEqual(answer().tools, [...KEPT], "[]: code mode with send, answer and list alone");
		await h.ask("list them", context);
		const listed = new Map(answer().agents!.map(({ name, tools }) => [name, tools]));
		assert.deepEqual(listed.get("namer"), [...KEPT]);
		assert.deepEqual(listed.get("scripter"), [...KEPT]);
		await carriersDone();
	});
});

describe("archived, as A says", () => {
	it("list reads A's archive whoever wrote it: a person's from the page and the main agent's stop", async () => {
		const listed = async () => {
			await h.ask("list all", context);
			const answer = JSON.parse(
				h
					.results()
					.findLast(({ tool }) => tool === "codemode")!
					.text.replace(/^[^{]*/, ""),
			) as { agents: { name: string; archived: boolean }[] };
			return new Map(answer.agents.map(({ name, archived }) => [name, archived]));
		};
		routed([
			[/spawn the pair/, () => subagent("spawn", { name: "paged", task: "Pair one" })],
			[/spawn the other/, () => subagent("spawn", { name: "tooled", task: "Pair two" })],
			[/stop the other/, () => subagent("stop", { name: "tooled", archive: true })],
			[/list all/, () => subagent("list", { archived: true })],
			[/^Pair (one|two)$/, say("Ready.")],
		]);
		await h.ask("spawn the pair", context);
		await h.ask("spawn the other", context);
		const paged = (await eventually(registry, (found) => found.has("paged"))).get("paged")!;
		await carriersDone();
		assert.deepEqual(
			[...(await listed())].filter(([name]) => name === "paged"),
			[["paged", false]],
		);
		// A person's Archive (the page's: A's `archiveAgent`, the store's `archive`).
		await onA((a, ctx) => a.archiveAgent!({ conversation: paged, archived: true }, ctx));
		await eventually(listed, (agents) => agents.get("paged") === true);
		await h.ask("stop the other", context);
		await eventually(listed, (agents) => agents.get("tooled") === true);
		const archivedOnA = await conversationsOnA(true);
		assert.ok(
			["paged", "tooled"].every((name) => archivedOnA.some((conversation) => conversation.name === name)),
			"A says the same",
		);
	});
});

describe("names", () => {
	it("are unique among the subagents not archived: an archived one's name is taken again, and it isn't restored over it", async () => {
		routed([
			[/spawn a namer/, () => subagent("spawn", { name: "twin", task: "First twin" })],
			[/spawn the twin again/, () => subagent("spawn", { name: "twin", task: "Second twin" })],
			[/(First|Second) twin/, say("Here.")],
		]);
		await h.ask("spawn a namer", context);
		const first = (await eventually(registry, (found) => found.has("twin"))).get("twin")!;
		await h.ask("spawn the twin again", context);
		assert.match(h.results().findLast(({ tool }) => tool === "codemode")!.text, /twin exists already/);
		await onA((a, ctx) => a.archiveAgent!({ conversation: first, archived: true }, ctx));
		await eventually(
			async () => {
				await h.ask("spawn the twin again", context);
				return h.results().findLast(({ tool }) => tool === "codemode")!;
			},
			(result) => !result.isError,
		);
		await carriersDone();
		await assert.rejects(
			onA((a, ctx) => a.archiveAgent!({ conversation: first, archived: false }, ctx)),
			/a subagent named twin exists already/,
			"its name is taken",
		);
	});
});

describe("stopping", () => {
	it("the main agent's stop reports nothing; the subagent stays listed", async () => {
		const asked = Promise.withResolvers<void>();
		routed([
			[/spawn a sleeper/, () => subagent("spawn", { name: "sleeper", task: "Sleep long" })],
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
			[/stop the sleeper/, () => subagent("stop", { name: "sleeper" })],
		]);
		await h.ask("spawn a sleeper", context);
		await asked.promise;
		const sleeper = (await registry()).get("sleeper")!;
		await h.ask("stop the sleeper", context);
		await carriersDone();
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
			[/start a steered sleeper/, () => subagent("spawn", { name: "steerstop", task: "Work steered" })],
			[
				/Work steered/,
				async () => {
					asked.resolve();
					await release.promise;
					return subagent("list", {});
				},
			],
			[/steer the sleeper/, () => subagent("send", { to: "steerstop", message: "Also this" })],
			[/stop the steered one/, () => subagent("stop", { name: "steerstop" })],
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
		await carriersDone();
		assert.deepEqual(await reportsOf(steerstop), [], "no report of the main agent's own stop");
	});
});

describe("configuring", () => {
	it("a model cleared (null) inherits the caller's again", async () => {
		const chosen = (await onA((a, ctx) => until(a.model, () => true, ctx)))!;
		routed([
			[
				/spawn a thinker on another model/,
				() =>
					subagent("spawn", {
						name: "rethink",
						task: "Think about it",
						model: { ...chosen, model: "faux-thinking" },
					}),
			],
			[/reset the thinker/, () => subagent("update", { name: "rethink", model: null })],
		]);
		await h.ask("spawn a thinker on another model", context);
		await carriersDone();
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
		const tool = toolOf("answer", {} as never, sources as never, undefined as never);
		const running = { doc: async () => ({ run: { inputs: [5] } }) };
		const api = { conversationId: 1, commit: async (change: (tx: unknown) => unknown) => change(running) };
		const read = () => tool.execute({ name: "helper299" } as never, api as never, context);
		await read();
		assert.ok(visits > 0, "the first lookup indexes the names");
		visits = 0;
		await read();
		assert.equal(visits, 0, "the second reads the index");
	});
});

describe("a person's Stop", () => {
	it("is reported to the main agent once, as stopped, for a run that took two messages", async () => {
		const first = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		const asked = Promise.withResolvers<void>();
		routed([
			[/spawn a napper/, () => subagent("spawn", { name: "napper", task: "Nap long" })],
			[/tell the napper more/, () => subagent("send", { to: "napper", message: "Also nap" })],
			[
				/Nap long/,
				async () => {
					first.resolve();
					await go.promise;
					return subagent("list", {});
				},
			],
			[/Also nap/, hanging(asked)],
			[/stopped this subagent/, say("Noted.")],
		]);
		await h.ask("spawn a napper", context);
		await first.promise;
		await h.ask("tell the napper more", context);
		const napper = (await registry()).get("napper")!;
		const harness = await h.harness(context);
		await eventually(
			() => harness.durable.snapshot(InboxDoc, conversationId(napper), context),
			(inbox) => JSON.stringify(inbox).includes("Also nap"),
		);
		go.resolve();
		// Both messages are in the run when it hangs.
		await asked.promise;
		// A person's Stop: the subagent's conversation stopped from its transcript (counted, then aborted).
		await stopConversation(harness, napper, context);
		await carriersDone();
		assert.deepEqual(
			(await reportsOf(napper)).map(({ author, said }) => [author.kind === "subagent" ? author.outcome : "", said]),
			[["stopped", "The user stopped this subagent."]],
			"once for the run",
		);
	});

	it("a message withdrawn before it ran says nothing", async () => {
		const asked = Promise.withResolvers<void>();
		routed([
			[/spawn a busy one/, () => subagent("spawn", { name: "busyone", task: "Busy work" })],
			[/queue a note/, () => subagent("send", { to: "busyone", message: "A queued note" })],
			[/Busy work/, hanging(asked)],
		]);
		await h.ask("spawn a busy one", context);
		await asked.promise;
		await h.ask("queue a note", context);
		const busyone = (await registry()).get("busyone")!;
		const harness = await h.harness(context);
		// The note withdrawn while queued (its submission's own abort), then the run stopped by the main agent.
		const inbox = await eventually(
			() => harness.durable.snapshot(InboxDoc, conversationId(busyone), context),
			(found) => JSON.stringify(found).includes("A queued note"),
		);
		const item = inbox!.items!.find((each) => JSON.stringify(each).includes("A queued note"))!;
		await (await harness.durable.submission(item.id, context))!.abort(context);
		routed([[/stop the busy one/, () => subagent("stop", { name: "busyone" })]]);
		await h.ask("stop the busy one", context);
		await carriersDone();
		assert.deepEqual(await reportsOf(busyone), [], "nothing for a message that never ran, nor for main's stop");
	});
});

describe("forking", () => {
	it("starts from the main agent's context before its turn: an earlier turn in, the spawning turn out", async () => {
		routed([
			[/remember the code word/, say("Remembered.")],
			[/fork a checker/, () => subagent("spawn", { name: "checker", task: "Check it", context: "fork" })],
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
		await carriersDone();
	});
});

describe("messages between agents", () => {
	it("a subagent's message reaches the main agent by its name; list names the subagents and the tools to give", async () => {
		const code = `return await tools.pi__subagents__tools__list({});`;
		routed([
			[/spawn a teller/, () => subagent("spawn", { name: "teller", task: "Tell main hello" })],
			[/Tell main hello/, () => subagent("send", { to: "main", message: "Hello from teller" })],
			[/"sent":\s*true|sent/, say("Told.")],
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
		await carriersDone();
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
		assert.ok(
			listed.tools.length > 0 && !listed.tools.some(({ name }) => name === "pi__subagents__tools"),
			"the tools to give",
		);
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

describe("a carrier stored by an earlier version", () => {
	it("migrates by what its checkpoint holds: a plain delivery on today's path, the rest on version 1's own", () => {
		const author = { kind: "conversation", conversation: "1", name: "main" };
		const input = { to: 3, name: "old", text: "Old task", author, first: false, steer: true };
		const kept = { to: 3, name: "old", text: "Old task", author, first: false };
		const once = { reply: true };
		const outcome = { state: "answered", text: "Done." };
		const target = { main: "1", run: "a9" };
		for (const [from, checkpoint] of [
			[{ phase: "setup" }, { phase: "setup" }],
			[{ phase: "deliver" }, { phase: "deliver" }],
			[
				{ phase: "settled", attempt: 1, joined: 7 },
				{ phase: "v1settled", attempt: 1, joined: 7 },
			],
			[
				{ phase: "report", outcome, target },
				{ phase: "v1report", outcome, target },
			],
			[
				{ phase: "handed", outcome, target, waiter: 12 },
				{ phase: "v1handed", outcome, target, waiter: 12 },
			],
		] as const)
			assert.deepEqual(migrateCarrier(input, from, 1), { input: kept, checkpoint }, from.phase);
		for (const [from, checkpoint] of [
			[{ phase: "deliver" }, { phase: "v1deliver", once }],
			[
				{ phase: "settled", attempt: 2 },
				{ phase: "v1settled", attempt: 2, once },
			],
			[{ phase: "ask" }, { phase: "v1ask", once }],
		] as const)
			assert.deepEqual(
				migrateCarrier({ ...input, once }, from, 1),
				{ input: kept, checkpoint },
				`one-shot ${from.phase}`,
			);
	});

	it("version 2's keep their first request id, admitted once with what the spawn submitted", () => {
		const input = {
			to: 3,
			name: "two",
			text: "Task",
			author: { kind: "conversation", conversation: "1", name: "main" },
			first: true,
		};
		assert.deepEqual(migrateCarrier(input, { phase: "settled" }, 2), {
			input: { ...input, plainRequest: true },
			checkpoint: { phase: "settled", attempt: 1 },
		});
		assert.equal(requestOf(5 as never, { plainRequest: true }, 1), "subagent:5");
		assert.equal(requestOf(5 as never, {}, 1), "subagent:5:1", "version 1's, and today's");
	});
});

describe("reports, the edges", () => {
	it("a spawn by a top-level conversation that is not main is not stamped main", async () => {
		const open = await h.harness(context);
		await open.ready(context);
		const branch = await open.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		routed([[/spawn from a branch/, () => subagent("spawn", { name: "branchkid", task: "Branch work" })]]);
		await (await branch.submit({ type: "input", content: "spawn from a branch" }, context)).wait(context);
		await carriersDone();
		const branchkid = (await registry()).get("branchkid")!;
		const [input] = await inputsBy(conversationId(branchkid), "conversation");
		assert.equal(input!.author.kind === "conversation" && input!.author.conversation, conversationKey(branch.id));
		assert.notEqual(input!.author.kind === "conversation" && input!.author.main, true, "not main when sent");
	});

	it("a failed run that took a steer reports once per input, each in full", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/start a failing one/, () => subagent("spawn", { name: "fail2", task: "Blocking failed run" })],
			[
				/Blocking failed run/,
				async () => {
					asked.resolve();
					await release.promise;
					return subagent("list", {});
				},
			],
			[/queue a point/, () => subagent("send", { to: "fail2", message: "Other point" })],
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
		await carriersDone();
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
			[/start two failures/, () => subagent("spawn", { name: "twofail", task: "Hold the first generation" })],
			[
				/Hold the first generation/,
				async () => {
					busy.resolve();
					await release.promise;
					return fail("401 trace from the first run")();
				},
			],
			[/queue a late steer/, () => subagent("send", { to: "twofail", message: "Start a new generation" })],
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
		await carriersDone();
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

	it("a recovered one-shot whose model this worker lacks answers why and is archived: its name is free", async () => {
		const provider = await testModelProvider(
			t,
			{ workspace: h.workspace, by: await owner(t, context), name: "absent for a one-shot" },
			context,
		);
		const open = await h.harness(context);
		await open.ready(context);
		const R = carrier(await sources());
		// A script's one-shot spawn as a restart finds it, before A's row applied: the anchor, its conversation, its carrier.
		const made = await open.durable.commit(async (tx) => {
			const anchor = await tx.createTask(Anchor, null, {
				ownership: { kind: "conversation" },
				conversationId: ROOT_CONVERSATION_ID,
				background: true,
			});
			const ownership = { ownership: { kind: "task", taskId: anchor } } as const;
			const child = await tx.createConversation(ownership);
			const author = {
				kind: "conversation",
				conversation: conversationKey(ROOT_CONVERSATION_ID),
				name: "main",
				main: true,
			} as const;
			const input = { to: child.id, name: "lostonce", text: "Never sent", first: true, author };
			const task = await tx.createTask(R, { ...input, waits: { reply: false, archive: true } }, ownership);
			return { child: child.id, task };
		}, context);
		await onA((a, ctx) =>
			a.addAgent!(
				{
					conversation: conversationKey(made.child),
					name: "lostonce",
					model: { provider, model: ids.model("faux-1"), thinking: "off" },
				},
				ctx,
			),
		);
		const ended = await open.durable.waitForTask(made.task, context);
		assert.match(JSON.stringify(ended.state.outcome), /isn't available here; the task was not sent/);
		const archived = await conversationsOnA(true);
		assert.ok(
			archived.some(({ conversation }) => conversation === conversationKey(made.child)),
			"archived: its name is free",
		);
		assert.deepEqual(await reportsOf(conversationKey(made.child)), [], "its script's answer, never reported");
	});

	it("a recovered spawn whose model this worker lacks sends nothing and reports why", async () => {
		const provider = await testModelProvider(
			t,
			{ workspace: h.workspace, by: await owner(t, context), name: "absent after a restart" },
			context,
		);
		const open = await h.harness(context);
		await open.ready(context);
		const R = carrier(await sources());
		// The spawn's commit as a restart finds it, before A's row applied: the anchor, its conversation, its carrier.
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
		await onA((a, ctx) =>
			a.addAgent!(
				{
					conversation: conversationKey(id),
					name: "recovered",
					model: { provider, model: ids.model("faux-1"), thinking: "off" },
				},
				ctx,
			),
		);
		await carriersDone();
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
});

describe("carriers", () => {
	it("a sibling's message is answered back to it: the sibling gets the answer, main gets nothing for it", async () => {
		routed([
			[/launch worker A/, () => subagent("spawn", { name: "aa", task: "First job" })],
			[/First job/, say("ready for more")],
			[/launch worker B/, () => subagent("spawn", { name: "bb", task: "Message your sibling" })],
			[/Message your sibling/, () => subagent("send", { to: "aa", message: "Second job" })],
			[/"sent":\s*true/, say("Sent it.")],
			[/Second job/, say("second job done")],
			[/second job done/, say("Thanks aa.")],
		]);
		await h.ask("launch worker A", context);
		await carriersDone();
		await h.ask("launch worker B", context);
		await carriersDone();
		const names = await registry();
		const aa = names.get("aa")!;
		const bb = conversationId(names.get("bb")!);
		const back = await eventually(
			() => inputsBy(bb, "subagent"),
			(found) => found.length > 0,
		);
		assert.deepEqual(
			back.map(({ author, said }) => [author.kind === "subagent" && author.name, said]),
			[["aa", "second job done"]],
			"bb gets aa's answer, by aa",
		);
		assert.deepEqual(
			(await reportsOf(aa)).map(({ said }) => said),
			["ready for more"],
			"main hears only of its own message",
		);
	});

	it("one run answering main's message and a sibling's reports to each of them", async () => {
		const asked = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		routed([
			[/launch worker E/, () => subagent("spawn", { name: "ee", task: "Hold on" })],
			[
				/Hold on/,
				async () => {
					asked.resolve();
					await release.promise;
					return subagent("list", {});
				},
			],
			[/launch worker F/, () => subagent("spawn", { name: "ff", task: "Note ee something" })],
			[/Note ee something/, () => subagent("send", { to: "ee", message: "Sibling note" })],
			[/"sent":\s*true/, say("Noted ee.")],
			[/Sibling note|"agents"/, say("both handled")],
		]);
		await h.ask("launch worker E", context);
		await asked.promise;
		await h.ask("launch worker F", context);
		const names = await registry();
		const ee = names.get("ee")!;
		const ff = conversationId(names.get("ff")!);
		const open = await h.harness(context);
		await eventually(
			() => open.durable.snapshot(InboxDoc, conversationId(ee), context),
			(inbox) => JSON.stringify(inbox).includes("Sibling note"),
		);
		release.resolve();
		await carriersDone();
		const answers = (await entries(conversationId(ee))).filter((entry) => entry.model?.[0]?.role === "assistant");
		assert.equal(answers.length, 2, "one run: its tool round, then its one answer");
		assert.deepEqual(
			(await reportsOf(ee)).map(({ said }) => said),
			["both handled"],
			"main hears it, for its task",
		);
		assert.deepEqual(
			(await inputsBy(ff, "subagent")).map(({ said }) => said),
			["both handled"],
			"the sibling hears it too",
		);
	});

	it("an archived sender gets the answer written into its transcript, no run; its next input's context holds it", async () => {
		const release = Promise.withResolvers<void>();
		routed([
			[/launch worker C/, () => subagent("spawn", { name: "cc", task: "Wait for work" })],
			[/Wait for work/, say("waiting")],
			[/launch worker D/, () => subagent("spawn", { name: "dd", task: "Hand cc a job" })],
			[/Hand cc a job/, () => subagent("send", { to: "cc", message: "Slow job" })],
			[/"sent":\s*true/, say("Handed.")],
			[
				/Slow job/,
				async () => {
					await release.promise;
					return say("slow job done")();
				},
			],
			[/Anything new/, say("Yes: cc finished.")],
		]);
		await h.ask("launch worker C", context);
		await carriersDone();
		await h.ask("launch worker D", context);
		const names = await registry();
		const dd = names.get("dd")!;
		const open = await h.harness(context);
		const child = (await open.durable.conversation(conversationId(dd), context))!;
		await child.waitForIdle(context);
		await onA((a, ctx) => a.archiveAgent!({ conversation: dd, archived: true }, ctx));
		const { settings } = await sources();
		await until(settings, (now) => now?.known === true && now.conversations.get(dd)?.archived === true, context);
		release.resolve();
		await carriersDone();
		const said = await inputsBy(conversationId(dd), "subagent");
		assert.deepEqual(
			said.map(({ said }) => said),
			["slow job done"],
			"written into dd's transcript",
		);
		assert.equal((await open.durable.snapshot(LiveDoc, conversationId(dd), context))?.run, undefined, "no run");
		const last = (await entries(conversationId(dd))).at(-1)!;
		assert.equal(inputAuthor(last)?.kind, "subagent", "nothing after it: dd never answered it");
		await onA((a, ctx) => a.archiveAgent!({ conversation: dd, archived: false }, ctx));
		await (await child.submit({ type: "input", content: "Anything new?" }, context)).wait(context);
		const messages = JSON.stringify((await child.context(context)).messages);
		assert.ok(messages.indexOf("slow job done") < messages.indexOf("Anything new?"), "read with its next input");
		assert.ok(messages.includes("slow job done"));
	});

	it("a one-shot frees its name even when its caller stops waiting: its carrier archives it", async () => {
		const asked = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const code =
			"return await tools.pi__subagents__tools__spawn({ name: 'stoppedonce', once: true, task: 'Private background work' })";
		routed([
			[/fan out and stop/, () => call("codemode", { code })],
			[
				/Private background work/,
				async () => {
					asked.resolve();
					await finish.promise;
					return say("job done")();
				},
			],
		]);
		const running = h.ask("fan out and stop", context);
		await asked.promise;
		const open = await h.harness(context);
		// The main agent stopped: its script's call stops waiting.
		await (await open.durable.root(context)).abort(context);
		await running;
		const key = (await registry()).get("stoppedonce")!;
		finish.resolve();
		await carriersDone();
		assert.ok((await entries(conversationId(key))).some((entry) => JSON.stringify(entry.model).includes("job done")));
		const archived = await conversationsOnA(true);
		assert.ok(
			archived.some(({ conversation }) => conversation === key),
			"archived: its name is free",
		);
		assert.deepEqual(await reportsOf(key), [], "a one-shot's answer is its script's, never reported");
	});

	it("a send with once is refused: once is for spawn", async () => {
		routed([
			[/start a kept one for once/, () => subagent("spawn", { name: "argskid", task: "Await input" })],
			[/send it once/, () => subagent("send", { to: "argskid", message: "oops", once: true })],
		]);
		await h.ask("start a kept one for once", context);
		await carriersDone();
		await h.ask("send it once", context);
		const result = h.results().findLast(({ tool }) => tool === "codemode")!;
		assert.ok(
			result.isError && result.text.includes("once: unknown field"),
			"a send takes no once: once is for spawn",
		);
		const argskid = (await registry()).get("argskid")!;
		assert.deepEqual(
			(await inputsBy(conversationId(argskid), "conversation")).map(({ said }) => said),
			["Await input"],
			"nothing sent",
		);
	});

	it("a subagent cannot wait for itself: refused before anything is sent", async () => {
		const code =
			"return await tools.pi__subagents__tools__send({ to: 'selfwait', message: 'Reply to this', wait: true })";
		routed([
			[/start a selfwait/, () => subagent("spawn", { name: "selfwait", task: "Run self wait" })],
			[/Run self wait/, () => call("codemode", { code })],
		]);
		await h.ask("start a selfwait", context);
		await carriersDone();
		const id = conversationId((await registry()).get("selfwait")!);
		const said = JSON.stringify(await entries(id));
		assert.match(said, /a subagent cannot wait for itself/);
		assert.deepEqual(
			(await inputsBy(id, "conversation")).map(({ said }) => said),
			["Run self wait"],
			"nothing sent to itself",
		);
	});
});

describe("stops, reported", () => {
	it("a person's Stop is reported once, even when an entry arrives between its carriers' reports", async () => {
		const open = await h.harness(context);
		await open.ready(context);
		const child = await open.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
		const started = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		const both = Promise.withResolvers<void>();
		routed([
			[
				/pending first/,
				async () => {
					started.resolve();
					await finish.promise;
					return subagent("list", {});
				},
			],
			[/pending second|"agents"/, hanging(both)],
		]);
		const first = await child.submit({ type: "input", content: "pending first" }, context);
		await started.promise;
		const second = await child.submit({ type: "input", content: "pending second", whenBusy: "steer" }, context);
		finish.resolve();
		await both.promise;
		await stopConversation(open, conversationKey(child.id), context);
		const settled = [await first.wait(context), await second.wait(context)];
		assert.equal(
			(await open.durable.snapshot(LiveDoc, child.id, context))!.runFailure!.inputs.length,
			2,
			"one run, two inputs",
		);
		// Each input's carrier wakes on its settlement, in this order, an unrelated entry written between them.
		const phase = carrier(await sources()).definition.phases.settled;
		const wake = (value: (typeof settled)[number]) =>
			phase(
				{
					input: { to: child.id, name: "cut-stop" },
					state: { checkpoint: { phase: "settled", attempt: 1 } },
				} as never,
				{
					readSignal: async (_signal: unknown, key: string) =>
						key === "settled-1" ? { kind: "value", value } : undefined,
					conversation: (id: ConversationId, ctx: typeof context) => open.durable.conversation(id, ctx),
					commit: (change: never, ctx: typeof context) => open.durable.commit(change, ctx),
					now: () => Date.now(),
				} as never,
				context,
			);
		await wake(settled[0]!);
		await (
			await child.submit({ type: "write", entry: { kind: "test.annotation", data: { note: "between" } } }, context)
		).wait(context);
		await wake(settled[1]!);
		await (await open.durable.root(context)).waitForIdle(context);
		assert.deepEqual(
			(await reportsOf(conversationKey(child.id))).map(({ said }) => said),
			["The user stopped this subagent."],
		);
	});

	it("the main agent's stop quiets only its abort: an answer that won the race is reported", async () => {
		const asked = Promise.withResolvers<void>();
		const finish = Promise.withResolvers<void>();
		routed([
			[/start stoprace/, () => subagent("spawn", { name: "stoprace", task: "Almost done" })],
			[
				/Almost done/,
				async () => {
					asked.resolve();
					await finish.promise;
					return say("Completed normally")();
				},
			],
		]);
		await h.ask("start stoprace", context);
		await asked.promise;
		const open = await h.harness(context);
		const id = conversationId((await registry()).get("stoprace")!);
		const child = (await open.durable.conversation(id, context))!;
		// The main agent's stop, its carriers quieted, and the answer lands before its abort.
		const api = {
			conversationId: ROOT_CONVERSATION_ID,
			commit: (change: never, ctx: typeof context) => open.durable.commit(change, ctx),
			conversation: async () => ({
				abort: async () => {
					finish.resolve();
					await child.waitForIdle(context);
					await child.abort(context);
				},
			}),
		};
		const tool = toolOf("stop", open.objects!, await sources(), carrier(await sources()));
		await tool.execute({ name: "stoprace" } as never, api as never, context);
		await carriersDone();
		assert.deepEqual(
			(await reportsOf(conversationKey(id))).map(({ said }) => said),
			["Completed normally"],
		);
	});
});

describe("answer and list, read whole", () => {
	it("answer says working while a run's tool step is under way, never its text as an answer", async () => {
		const step = Promise.withResolvers<void>();
		routed([
			[/make racer/, () => subagent("spawn", { name: "answerrace", task: "Warm up" })],
			[/Warm up/, say("first final")],
			[
				/round two/,
				() =>
					fauxAssistantMessage(
						[fauxText("middle, not final"), fauxToolCall("codemode", { code: script("list", {}) })],
						{
							stopReason: "toolUse",
						},
					),
			],
			[/"agents"/, hanging(step)],
		]);
		await h.ask("make racer", context);
		await carriersDone();
		const open = await h.harness(context);
		const id = conversationId((await registry()).get("answerrace")!);
		const child = (await open.durable.conversation(id, context))!;
		await child.submit({ type: "input", content: "round two" }, context);
		await step.promise;
		const api = {
			conversationId: ROOT_CONVERSATION_ID,
			commit: (change: never, ctx: typeof context) => open.durable.commit(change, ctx),
		};
		const tool = toolOf("answer", open.objects!, await sources(), carrier(await sources()));
		try {
			const got = JSON.stringify(await tool.execute({ name: "answerrace" } as never, api as never, context));
			assert.match(got, /"state":"working"/);
			assert.doesNotMatch(got, /middle, not final/);
		} finally {
			await child.abort(context);
		}
	});

	it("a subagent without an allowlist lists its tools as null: everything the main agent has", async () => {
		routed([
			[/start toolreader/, () => subagent("spawn", { name: "toolreader", task: "List our actual tools" })],
			[/List our actual tools/, () => subagent("list", {})],
		]);
		await h.ask("start toolreader", context);
		await carriersDone();
		const id = conversationId((await registry()).get("toolreader")!);
		const result = (await entries(id))
			.flatMap((entry) => entry.model ?? [])
			.find((message) => message.role === "toolResult" && message.toolName === "codemode");
		assert.ok(result?.role === "toolResult");
		const text = result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		const listed = JSON.parse(text.slice(text.indexOf("{"))) as { agents: { name: string; tools: unknown }[] };
		assert.equal(
			listed.agents.find(({ name }) => name === "toolreader")!.tools,
			null,
			"an allowlist never set lists as null",
		);
	});
});

describe("the archive follower", () => {
	// The archive's Stop waits for the parts; the session's work ending meanwhile is the end of its work, not a failure.
	it("gives way to the session's end while its Stop waits for the parts, without a routine failure", async () => {
		const { world, hold, waiting, release } = await archiveWorld();
		const model = heldAnswer("done");
		try {
			const open = await world.harness(context);
			await open.ready(context);
			const durable = open.durable;
			// An ownerless conversation: the follower decides from the settings map alone, no spawn needed.
			const other = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			const key = conversationKey(other.id);
			FAUX.setResponses([model.respond]);
			await open.submit(key, { author: SENDER, text: "start", requestId: "r" }, context);
			await model.entered;
			// Archived, with a model of its own: the harness's settings follower has a real change to apply too.
			hold();
			world.settle({
				...SETTINGS,
				conversations: new Map([
					[key, { name: "test", archived: true as const, model: { ...SETTINGS.model!, model: ids.model("m2") } }],
				]),
			});
			await waiting;
			assert.equal((await durable.snapshot(StopsDoc, other.id, context))?.count ?? 0, 0, "the Stop waits");
			world.settle({ ...SETTINGS, ended: true });
			await eventually(() => open.closing, Boolean);
			model.release();
			await eventually(
				() => world.closes(),
				(count) => count === 1,
			);
			assert.deepEqual(world.errors, [], "no routine failure");
		} finally {
			release();
			model.release();
			await world.close(context);
		}
	});

	// The archive's Stop waits for the parts, which may outlast the archive: a restore and a send meanwhile start a run
	// the old archive must leave alone. A second subagent, archived throughout, tells when the follower went on.
	for (const active of [false, true]) {
		it(`an archive of an ${active ? "active" : "idle"} subagent never stops a send after its restore`, async () => {
			const { world, hold, waiting, release } = await archiveWorld();
			const first = heldAnswer("first");
			const witness = heldAnswer("witness");
			const restored = heldAnswer("done");
			try {
				const open = await world.harness(context);
				await open.ready(context);
				const durable = open.durable;
				const other = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
				const key = conversationKey(other.id);
				const second = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
				const secondKey = conversationKey(second.id);
				const count = async (id: ConversationId) => (await durable.snapshot(StopsDoc, id, context))?.count ?? 0;
				// The carrier as this world's subagents facet installs it.
				const settings = await world.host.registry(SessionSettings, context);
				const harness = await world.host.registry(SessionHarness, context);
				const Carrier = carrier({ settings, harness, given: undefined as never });
				FAUX.setResponses([...(active ? [first.respond] : []), witness.respond, restored.respond]);
				const input = { author: SENDER, text: "start", requestId: "r" };
				if (active) {
					await open.submit(key, input, context);
					await first.entered;
				}
				await open.submit(secondKey, input, context);
				await witness.entered;
				const stillArchived = { name: "witness", archived: true as const };
				hold();
				world.settle({
					...SETTINGS,
					conversations: new Map([
						[key, { name: "test", archived: true as const }],
						[secondKey, stillArchived],
					]),
				});
				await waiting;
				assert.equal(await count(other.id), 0);
				// Any old run finishes while the archive waits; then the restore, as the worker sees it.
				first.release();
				await other.waitForIdle(context);
				world.settle({
					...SETTINGS,
					conversations: new Map<ConversationKey, { name: string; archived?: true }>([
						[key, { name: "test" }],
						[secondKey, stillArchived],
					]),
				});
				await until(
					settings,
					(now) => now?.known === true && now.conversations.get(key)?.archived !== true,
					context,
				);
				// The main agent's send after the restore: a carrier, which places its message without waiting for the parts.
				const author = { kind: "conversation", conversation: SETTINGS.main, name: "main", main: true } as const;
				const task = await durable.commit(
					(tx) =>
						tx.createTask(
							Carrier,
							{
								to: other.id,
								name: "test",
								text: "work after restore",
								first: false,
								author,
								waits: { reply: false, archive: false },
							},
							{ ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID, background: true },
						),
					context,
				);
				await restored.entered;
				const started = (await durable.snapshot(LiveDoc, other.id, context))!.run!;
				release();
				await open.ready(context);
				// The old archive either (wrongly) marks the restored run aborted, or goes on to the still archived one.
				await eventually(
					async () =>
						(await durable.getTask(started.taskId, context))?.abortRequested === true ||
						(await count(second.id)) > 0,
					Boolean,
				);
				restored.release();
				const result = (await durable.waitForTask(task, context)).state.outcome;
				assert.equal(result.status, "completed");
				await eventually(
					() => count(second.id),
					(n) => n === 1,
				);
				witness.release();
				await durable.waitForIdle(context);
				assert.deepEqual(
					{
						count: await count(other.id),
						outcome: result.result?.state,
						reason: (await durable.snapshot(LiveDoc, other.id, context))?.runFailure?.reason,
					},
					{ count: 0, outcome: "answered", reason: undefined },
					"the old archive stops neither the restored run nor its carrier",
				);
				assert.deepEqual(world.errors, []);
			} finally {
				release();
				first.release();
				witness.release();
				restored.release();
				await world.close(context);
			}
		});
	}

	// A restore and another archive may both arrive while the follower stops a different subagent; its next call sees
	// only the newest settings, so the restore must have freed the first subagent for its second archive.
	for (const active of [true, false]) {
		it(`archives an ${active ? "active" : "idle"} subagent again after a restore while another Stop waits`, async () => {
			const { world, hold, waiting, release } = await archiveWorld();
			const first = heldAnswer("first");
			const second = heldAnswer("second");
			const restored = heldAnswer("restored");
			const last = heldAnswer("last");
			try {
				const open = await world.harness(context);
				await open.ready(context);
				const durable = open.durable;
				const make = () => durable.createConversation({ ownership: { kind: "ownerless" } }, context);
				const a = await make();
				const b = await make();
				const c = await make();
				const key = conversationKey(a.id);
				const secondKey = conversationKey(b.id);
				const lastKey = conversationKey(c.id);
				const count = async (id: ConversationId) => (await durable.snapshot(StopsDoc, id, context))?.count ?? 0;
				const settings = await world.host.registry(SessionSettings, context);
				const harness = await world.host.registry(SessionHarness, context);
				const Carrier = carrier({ settings, harness, given: undefined as never });
				FAUX.setResponses([...(active ? [first.respond] : []), second.respond, last.respond, restored.respond]);
				const input = { author: SENDER, text: "start", requestId: "r" };
				if (active) {
					await open.submit(key, input, context);
					await first.entered;
				}
				await open.submit(secondKey, input, context);
				await second.entered;
				await open.submit(lastKey, input, context);
				await last.entered;
				// A and B archived, in that order; C still works.
				const archived = { name: "test", archived: true as const };
				const other = { name: "second", archived: true as const };
				hold();
				world.settle({
					...SETTINGS,
					conversations: new Map([
						[key, archived],
						[secondKey, other],
					]),
				});
				await waiting;
				first.release();
				await a.waitForIdle(context);
				// A restored while the archive waits for the parts, and the main agent sends to it.
				world.settle({
					...SETTINGS,
					conversations: new Map<ConversationKey, { name: string; archived?: true }>([
						[key, { name: "test" }],
						[secondKey, other],
					]),
				});
				await until(
					settings,
					(now) => now?.known === true && now.conversations.get(key)?.archived !== true,
					context,
				);
				const author = { kind: "conversation", conversation: SETTINGS.main, name: "main", main: true } as const;
				const task = await durable.commit(
					(tx) =>
						tx.createTask(
							Carrier,
							{
								to: a.id,
								name: "test",
								text: "work after restore",
								first: false,
								author,
								waits: { reply: false, archive: false },
							},
							{ ownership: { kind: "conversation" }, conversationId: ROOT_CONVERSATION_ID, background: true },
						),
					context,
				);
				await restored.entered;
				const restoredRun = (await durable.snapshot(LiveDoc, a.id, context))!.run!;
				// A's first archive spares its new work; B's Stop is admitted and waits for B's model.
				release();
				await eventually(
					() => count(b.id),
					(n) => n === 1,
				);
				assert.equal(await count(a.id), 0);
				const secondRun = (await durable.snapshot(LiveDoc, b.id, context))!.run!;
				await eventually(
					async () => (await durable.getTask(secondRun.taskId, context))?.abortRequested === true,
					Boolean,
				);
				// A archived again while the follower still stops B; C, archived now, tells when the next call ran.
				world.settle({
					...SETTINGS,
					conversations: new Map([
						[key, archived],
						[secondKey, other],
						[lastKey, { name: "last", archived: true as const }],
					]),
				});
				await until(
					settings,
					(now) =>
						now?.known === true &&
						now.conversations.get(key)?.archived === true &&
						now.conversations.get(lastKey)?.archived === true,
					context,
				);
				second.release();
				// The new archive stops A, or the follower (wrongly) skips A and reaches C.
				await eventually(
					async () =>
						(await durable.getTask(restoredRun.taskId, context))?.abortRequested === true ||
						(await count(c.id)) > 0,
					Boolean,
				);
				restored.release();
				const result = (await durable.waitForTask(task, context)).state.outcome;
				assert.equal(result.status, "completed");
				await eventually(
					() => count(c.id),
					(n) => n === 1,
				);
				last.release();
				await durable.waitForIdle(context);
				assert.deepEqual(
					{
						stops: [await count(a.id), await count(b.id), await count(c.id)],
						result: result.result?.state,
						errors: world.errors,
					},
					{ stops: [1, 1, 1], result: "stopped", errors: [] },
					"the restore freed A for its second archive",
				);
			} finally {
				release();
				first.release();
				second.release();
				restored.release();
				last.release();
				await world.close(context);
			}
		});
	}

	// The session can end after the Stop was admitted too: Durable closes while the abort waits for its model.
	it("gives way to the session's end while an admitted archive Stop waits for its model", async () => {
		const { world } = await archiveWorld();
		const first = heldAnswer("first");
		const second = heldAnswer("second");
		try {
			const open = await world.harness(context);
			await open.ready(context);
			const durable = open.durable;
			const a = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			const b = await durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			FAUX.setResponses([first.respond, second.respond]);
			const input = { author: SENDER, text: "start", requestId: "r" };
			await open.submit(conversationKey(a.id), input, context);
			await first.entered;
			await open.submit(conversationKey(b.id), input, context);
			await second.entered;
			const run = (await durable.snapshot(LiveDoc, a.id, context))!.run!;
			world.settle({
				...SETTINGS,
				conversations: new Map([
					[conversationKey(a.id), { name: "first", archived: true as const }],
					[conversationKey(b.id), { name: "second", archived: true as const }],
				]),
			});
			// Past the wait for the parts and the counting commit: Durable's abort waits for the first model.
			await eventually(async () => (await durable.getTask(run.taskId, context))?.abortRequested === true, Boolean);
			world.settle({ ...SETTINGS, ended: true });
			await eventually(() => open.closing, Boolean);
			first.release();
			second.release();
			await eventually(
				() => world.closes(),
				(n) => n === 1,
			);
			assert.deepEqual(world.errors, [], "closing Durable ends the archive follower's work");
		} finally {
			first.release();
			second.release();
			await world.close(context);
		}
	});

	// A settings row whose conversation Durable doesn't have (a spawn cut off before it) is no reason to stop following.
	it("skips an archived row with no conversation and stops the archived runs after it", async () => {
		const { world } = await archiveWorld();
		const model = heldAnswer("done");
		try {
			const open = await world.harness(context);
			await open.ready(context);
			const other = await open.durable.createConversation({ ownership: { kind: "ownerless" } }, context);
			FAUX.setResponses([model.respond]);
			await open.submit(conversationKey(other.id), { author: SENDER, text: "start", requestId: "r" }, context);
			await model.entered;
			const archived = { name: "gone", archived: true as const };
			world.settle({
				...SETTINGS,
				conversations: new Map([
					[ids.conversation("777"), archived],
					[conversationKey(other.id), { ...archived, name: "running" }],
				]),
			});
			await eventually(
				async () => (await open.durable.snapshot(StopsDoc, other.id, context))?.count ?? 0,
				(count) => count === 1,
			);
			model.release();
			await open.durable.waitForIdle(context);
			assert.deepEqual(world.errors, [], "no routine failure");
			const live = await open.durable.snapshot(LiveDoc, other.id, context);
			assert.equal(live?.runFailure?.reason, "aborted", "the running one stopped");
		} finally {
			model.release();
			await world.close(context);
		}
	});
});

/** A world with the real subagents facet whose next wait for the parts the test holds (`hold`, then `release`). */
async function archiveWorld() {
	const Slow = plugin("test").thing("slow", { version: 1, ticks: {}, input: obj({}) });
	const ready = Promise.withResolvers<void>();
	const waiting = Promise.withResolvers<void>();
	let slow = false;
	const part = partFacet("test.slow", Slow, () => ({
		ready: async () => {
			if (!slow) return;
			waiting.resolve();
			await ready.promise;
		},
	}));
	const world = await harnessWorld(context, {
		settings: SETTINGS,
		facets: [{ name: "pi.subagents", facet: subagentsFacet }, part],
		holding: holdingOf({ [ModelProviderKind.name]: [PROVIDER], [Slow.name]: [PROVIDER] }),
	});
	return {
		world,
		hold: () => {
			slow = true;
		},
		waiting: waiting.promise,
		release: () => ready.resolve(),
	};
}

/** One model answer of `text`, told when its request arrives (`entered`) and held until `release`. */
function heldAnswer(text: string) {
	const entered = Promise.withResolvers<void>();
	const gate = Promise.withResolvers<void>();
	return {
		entered: entered.promise,
		release: () => gate.resolve(),
		respond: async () => {
			entered.resolve();
			await gate.promise;
			return fauxAssistantMessage(text);
		},
	};
}
