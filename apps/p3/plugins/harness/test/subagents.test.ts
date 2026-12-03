// The subagents' part on a worker (`harnessed`: the harness plugin beside stand-ins and a scripted login): the one
// `subagent` tool for the main conversation while Use is granted, and never a subagent's; each action (spawn, send,
// configure, stop, archive, restore, answer, status, models) and its refusals; answers reported back once to each
// sender; follow-ups delivered after the current answer, in the order sent, each with its sender's tools; a subagent's
// tools taken from the agent again with each message (never `main` ones, never one the agent lacks); Use withheld
// giving a running subagent no new message and withdrawing the waiting ones; stop and archive bound to the generation
// they end, also against a send in one round; the session's subagents in every top-level branch.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	allow,
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	obj,
	type Watchable,
} from "@earendil-works/p3/v1";
import { configure, defineTool, fauxProvider, type OpenHarness } from "@earendil-works/p3/v1/worker";
import { FAUX_MODEL, FAUX_PROVIDER, FauxRequests, keyOf } from "../../../test/plugins/faux-login/contract.ts";
import fauxWorker from "../../../test/plugins/faux-login/worker.ts";
import { eventually } from "../../../test/until.ts";
import { type LoginDefinitions, SessionModels } from "../../providers/contract.ts";
import { LoginKind } from "../../providers/kind.ts";
import providersWorker from "../../providers/worker.ts";
import type { HarnessTool } from "../../things/contract.worker.ts";
import { SESSION } from "../../things/test/part.ts";
import { Subagents } from "../roster.ts";
import { subagentsPart } from "../subagents.ts";
import {
	calls,
	coding,
	type Extra,
	type Harnessed,
	type Holding,
	harnessed,
	login,
	other,
	runs,
	SENDER,
	type Step,
	says,
	sessionRow,
	subagents,
} from "./stubs.ts";

/** A spawn of `reader` with `message`, and `more` fields. */
function spawn(when: string, message: string, more: object = {}): Step {
	return calls(when, "subagent", { action: "spawn", name: "reader", message, ...more });
}

/** The action `action` on `reader`, with `more` fields. */
function on(when: string, action: string, more: object = {}): Step {
	return calls(when, "subagent", { action, name: "reader", ...more });
}

/** A tool that answers `ran <name>`, a `main` one with `scope`. */
function testTool(name: string, scope?: "main"): HarnessTool {
	const tool = defineTool({
		name,
		description: `The test tool ${name}`,
		parameters: obj({}),
		execute: async () => ({ output: [{ type: "text", text: `ran ${name}` }] }),
	});
	return scope === undefined ? tool : { ...tool, scope };
}

/**
 * A tool `block` that ignores its abort until `release` resolves: `reached` once it runs, `aborted` once its call is
 * aborted.
 */
function blocking() {
	const reached = Promise.withResolvers<void>();
	const aborted = Promise.withResolvers<void>();
	const release = Promise.withResolvers<void>();
	const tool: HarnessTool = defineTool({
		name: "block",
		description: "Blocks until released",
		parameters: obj({}),
		execute: async (_args, _api, context) => {
			context.abortSignal?.addEventListener("abort", () => aborted.resolve());
			reached.resolve();
			await release.promise;
			return { output: [{ type: "text", text: "released" }] };
		},
	});
	return { tool, reached, aborted, release };
}

/** A top-level branch of the root conversation, forked at its first entry. */
async function fork(open: OpenHarness) {
	const root = await open.durable.root(context);
	const entry = (await root.entries({}, 1, undefined, context)).items[0];
	assert.ok(entry !== undefined);
	return root.fork(entry.id, { ownership: { kind: "ownerless" } }, context);
}

describe("the subagents' part", () => {
	let folder: string;
	let loaded: Harnessed | undefined;

	beforeEach(async () => {
		folder = await realpath(await mkdtemp(join(tmpdir(), "p3-subagents-")));
	});

	afterEach(async () => {
		// A case that waits on a gate releases it, also when it failed.
		for (const gate of ["gate", "gate2", "parent-gate"]) await writeFile(join(folder, gate), "");
		await loaded?.t.close(context);
		loaded = undefined;
		await rm(folder, { recursive: true, force: true });
	});

	/** Loads the harness holding `held`, with the `extras` parts. */
	async function start(held: Holding[], extras: Extra[] = []): Promise<Harnessed> {
		loaded = await harnessed(sessionRow("s1", folder), held, context, extras);
		return loaded;
	}

	/** What the scripted logins received so far. */
	function requests() {
		assert.ok(loaded !== undefined);
		return loaded.control.requests;
	}

	/** The last text of the first request answering `when` (a tool's result the model got). */
	function seen(when: (last: string) => boolean): string {
		const found = requests().find(({ last }) => when(last));
		assert.ok(
			found !== undefined,
			`no request matched: ${requests()
				.map(({ last }) => last)
				.join(" | ")}`,
		);
		return found.last;
	}

	/** The JSON results of the status calls, in order. */
	function statuses(): unknown[] {
		return requests()
			.filter(({ last }) => last.startsWith('{"subagents"'))
			.map(({ last }) => JSON.parse(last));
	}

	/** Waits until the agent got the report `text` once, then until the session is idle. */
	async function reported(text: string): Promise<void> {
		await eventually(
			() => requests().filter(({ last }) => last === text).length,
			(count) => count === 1,
		).catch((error: unknown) => {
			// What the model got instead says where the script went.
			throw new Error(
				`${String(error)}; the requests: ${requests()
					.map(({ last }) => last)
					.join(" | ")}`,
			);
		});
		assert.ok(loaded !== undefined);
		await (await loaded.harness()).durable.waitForIdle(context);
	}

	/** Waits until `count` follow-ups to `reader` wait for its current answer. */
	async function waiting(count: number): Promise<void> {
		assert.ok(loaded !== undefined);
		const { durable } = await loaded.harness();
		await eventually(
			async () => (await durable.snapshot(Subagents, context))?.agents.reader?.followUps.length,
			(length) => length === count,
		);
	}

	/**
	 * Waits until a message of generation 1 is held back by a pending stop (its reporter waits) or admitted to the
	 * subagent (queued or placed).
	 */
	async function heldOrQueued(durable: Awaited<ReturnType<Harnessed["harness"]>>["durable"]): Promise<void> {
		await eventually(
			() => durable.inspect(context),
			({ tasks, submissions }) =>
				tasks.some(
					({ record, state }) => record.kind === "harness.subagent-reporter" && state.kind === "waiting",
				) || submissions.some((each) => each.requestId?.endsWith(":1") === true),
		);
	}

	/** Waits until the bash call of a subagent's first step started. */
	async function started(): Promise<void> {
		await eventually(() => existsSync(join(folder, "started")), Boolean);
	}

	it("starts a subagent, a copy without the subagent tool, whose answer comes back; Use withheld: no tool", async () => {
		const script = [
			spawn("@spawn", "Summarize the plan"),
			says('"done":"started"', "started"),
			says("Summarize the plan", "the summary"),
			says("[subagent reader answered] the summary", "noted"),
			calls("@status", "subagent", { action: "status" }),
			says("", "ok"),
		];
		const held = [login("login", "faux", script), coding(), subagents()];
		const { ask, control } = await start(held);
		await ask("@spawn");
		await reported("[subagent reader answered] the summary");
		assert.deepEqual(requests()[0]?.tools, ["bash", "edit", "read", "subagent", "write"]);
		const child = requests().find(({ last }) => last === "Summarize the plan");
		assert.deepEqual(child?.tools, ["bash", "edit", "read", "write"], "the subagent has no subagent tool");
		await ask("@status");
		const all = "all";
		const reader = { name: "reader", working: false, model: "faux-model", thinkingLevel: "off", tools: all };
		assert.deepEqual(statuses(), [{ subagents: [reader] }]);
		control.hold([held[0]!, held[1]!, subagents(false)]);
		await ask("after");
		assert.deepEqual(requests().at(-1)?.tools, ["bash", "edit", "read", "write"]);
	});

	it("delivers a follow-up sent while the run fails after it, not left queued (Astra, rounds 1, 2)", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo not-scripted"),
			says('"done":', "ok"),
			on("@queue", "send", { message: "later", followUp: true }),
			says("later", "taken after the failure"),
			says("[subagent reader failed:", "noted"),
			says("[subagent reader answered]", "noted"),
		];
		const { harness } = await start([login("l", "faux", script), coding(), subagents()]);
		const open = await harness();
		await open.submit(undefined, { text: "@spawn", requestId: "spawn", author: SENDER }, context);
		await started();
		await open.submit(undefined, { text: "@queue", requestId: "q", author: SENDER }, context);
		await waiting(1);
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] taken after the failure");
		assert.ok(
			requests().some(({ last }) => last.startsWith("[subagent reader failed:")),
			"the first run's failure",
		);
		await eventually(
			() => open.durable.inspect(context),
			(found) => found.tasks.length === 0 && found.submissions.length === 0,
		);
	});

	it("reports each answer once; archived: out of status but by name; send and restore bring it back", async () => {
		const script = [
			spawn("@spawn", "first task"),
			says("first task", "first answer"),
			says("[subagent reader answered] first answer", "noted one"),
			on("@send", "send", { message: "second task" }),
			says("second task", "second answer"),
			says("[subagent reader answered] second answer", "noted two"),
			on("@hide-1", "archive"),
			calls("@all", "subagent", { action: "status" }),
			on("@named", "status"),
			on("@restore", "restore"),
			on("@hide-2", "archive"),
			on("@third", "send", { message: "third task" }),
			says("third task", "third answer"),
			says("", "ok"),
		];
		const { ask } = await start([login("login", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await reported("[subagent reader answered] first answer");
		await ask("@send");
		await reported("[subagent reader answered] second answer");
		// Each request has its own text: the text is its request id.
		await ask("@hide-1");
		await ask("@all-1");
		await ask("@named");
		await ask("@restore");
		await ask("@all-2");
		await ask("@hide-2");
		await ask("@third");
		await reported("[subagent reader answered] third answer");
		await ask("@all-3");
		const reader = { name: "reader", working: false, model: "faux-model", thinkingLevel: "off", tools: "all" };
		assert.deepEqual(statuses(), [
			{ subagents: [], archived: 1 },
			{ subagents: [{ ...reader, archived: true }] },
			{ subagents: [reader] },
			{ subagents: [reader] },
		]);
		assert.equal(requests().filter(({ last }) => last.startsWith("[subagent reader answered]")).length, 3);
	});

	it("reports an answer that ends two messages once: a steer taken into the running work", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo first done"),
			says("and this too", "both done"),
			on("@steer", "send", { message: "and this too" }),
			says("", "ok"),
		];
		const { ask, harness } = await start([login("login", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await started();
		await ask("@steer");
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] both done");
		await eventually(
			async () => (await (await harness()).durable.inspect(context)).tasks.length,
			(count) => count === 0,
		);
		assert.equal(requests().filter(({ last }) => last.startsWith("[subagent reader answered]")).length, 1);
	});

	it("gives a running subagent no new message once Use is withheld (ERNDL-1171, test 2)", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo first done"),
			says('"done":', "ok"),
			on("@send", "send", { message: "a new message" }),
			says("", "ok"),
		];
		const held = [login("login", "faux", script), coding(), subagents()];
		const { ask, control, harness } = await start(held);
		const open = await harness();
		await open.submit(undefined, { text: "@spawn", requestId: "spawn", author: SENDER }, context);
		await started();
		control.hold([held[0]!, held[1]!, subagents(false)]);
		await ask("@send");
		const offered = requests().find(({ last }) => last === "@send")?.tools ?? [];
		assert.ok(!offered.includes("subagent"), offered.join());
		await writeFile(join(folder, "gate"), "");
		await open.durable.waitForIdle(context);
		// The running subagent finished its step; it never got the new message.
		assert.ok(!requests().some(({ last }) => last.includes("a new message")));
	});

	it("configures a subagent's model, thinking level and tools for its later work", async () => {
		const a = login("a", "faux-a", [
			spawn("@spawn", "one"),
			says("one", "first"),
			on("@configure", "configure", { model: "faux-b/faux-b-model", thinkingLevel: "high", tools: ["read"] }),
			on("@send", "send", { message: "two" }),
			says("", "ok"),
		]);
		const b = login("b", "faux-b", [says("two", "second"), says("", "b")]);
		const { ask } = await start([a, b, coding(), subagents()]);
		await ask("@spawn");
		await reported("[subagent reader answered] first");
		await ask("@configure");
		await ask("@send");
		await reported("[subagent reader answered] second");
		const configured = JSON.parse(seen((last) => last.startsWith('{"name":"reader","working"')));
		assert.deepEqual(configured, {
			name: "reader",
			working: false,
			model: "faux-b-model",
			// Clamped: the faux model has no reasoning.
			thinkingLevel: "off",
			tools: ["read"],
		});
		const [first, second] = [
			requests().find(({ last }) => last === "one"),
			requests().find(({ last }) => last === "two"),
		];
		assert.deepEqual([first?.provider, first?.tools], ["faux-a", ["bash", "edit", "read", "write"]]);
		assert.deepEqual([second?.provider, second?.tools], ["faux-b", ["read"]]);
	});

	it("refuses what it cannot do, and writes nothing then", async () => {
		const script = [
			spawn("@own", "child-task", { tools: ["subagent"] }),
			spawn("@model", "child-task", { model: "faux/model" }),
			spawn("@spawn", "child-task"),
			says("child-task", "child answer"),
			spawn("@again", "another"),
			calls("@nobody", "subagent", { action: "send", name: "nobody", message: "hi" }),
			on("@empty", "configure"),
			on("@nameless", "send", { name: undefined, message: "hi" }),
			says("", "ok"),
		];
		const { ask } = await start([login("login", "faux", script), coding(), subagents()]);
		for (const text of ["@own", "@model", "@spawn"]) await ask(text);
		await reported("[subagent reader answered] child answer");
		for (const text of ["@again", "@nobody", "@empty", "@nameless"]) await ask(text);
		const refusals = requests()
			.map(({ last }) => last)
			.filter((last) => last.includes("subagent: "));
		const expected = [
			/you cannot give the tool subagent; you may give: read, write, edit, bash/,
			/no model faux\/model\. Close matches: faux-model\./,
			/reader exists already/,
			/you have no subagent named nobody/,
			/configure takes `model`, `thinkingLevel` or `tools`/,
			/send takes `name`/,
		];
		assert.equal(refusals.length, expected.length, refusals.join(" | "));
		for (const [at, pattern] of expected.entries()) assert.match(refusals[at] ?? "", pattern);
		// The refused spawns started nothing: the one spawn that went through is the only subagent.
		assert.equal(requests().filter(({ last }) => last === "child-task").length, 1);
	});

	it("stops a subagent's work; it stays and takes the next message", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo not stopped"),
			on("@stop", "stop"),
			on("@status", "status"),
			on("@send", "send", { message: "after the stop" }),
			says("after the stop", "back"),
			says("", "ok"),
		];
		const { ask } = await start([login("login", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await started();
		await ask("@stop");
		await ask("@status");
		await ask("@send");
		await reported("[subagent reader answered] back");
		assert.equal((statuses()[0] as { subagents: { working: boolean }[] }).subagents[0]?.working, false);
		// The stopped message was withdrawn by the stop: nothing reported for it, and its tool call never finished.
		assert.ok(
			!requests().some(({ last }) => last.startsWith("[subagent reader failed") || last.includes("not stopped")),
		);
	});

	it("answers a subagent's latest answer again, and whether it is working on a newer one (Opus, round 1)", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo ran"),
			says("ran", "the final answer"),
			on("@early", "answer"),
			on("@late", "answer"),
			on("@more", "send", { message: "more-work" }),
			runs("more-work", "touch more; until [ -e gate2 ]; do sleep 0.02; done; echo again"),
			says("again", "a newer answer"),
			on("@during", "answer"),
			says("", "ok"),
		];
		const { ask } = await start([login("login", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await started();
		await ask("@early");
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] the final answer");
		await ask("@late");
		await ask("@more");
		await eventually(() => existsSync(join(folder, "more")), Boolean);
		await ask("@during");
		await writeFile(join(folder, "gate2"), "");
		await reported("[subagent reader answered] a newer answer");
		const answers = requests()
			.filter(({ last }) => last.startsWith('{"name":"reader","working"'))
			.map(({ last }) => JSON.parse(last));
		assert.deepEqual(answers, [
			{ name: "reader", working: true, answer: null },
			{ name: "reader", working: false, answer: "the final answer" },
			{ name: "reader", working: true, answer: "the final answer" },
		]);
	});

	it("lists the models with credentials, all or those a query matches", async () => {
		const script = [
			calls("@all", "subagent", { action: "models" }),
			calls("@b", "subagent", { action: "models", model: "faux b" }),
			says("", "ok"),
		];
		const { ask } = await start([login("a", "faux-a", script), login("b", "faux-b", [says("", "b")]), subagents()]);
		await ask("@all");
		await ask("@b");
		const listed = requests()
			.filter(({ last }) => last.startsWith('{"models"'))
			.map(({ last }) => (JSON.parse(last) as { models: { model: string }[] }).models.map(({ model }) => model));
		assert.deepEqual(listed, [["faux-a-model", "faux-b-model"], ["faux-b-model"]]);
	});

	it("leaves main tools out of a subagent's, also one given after its spawn", async () => {
		const script = [
			spawn("@spawn", "child-hello"),
			says("child-hello", "hi"),
			on("@send", "send", { message: "use later" }),
			says("use later", "later done"),
			says("", "ok"),
		];
		const held = [login("login", "faux", script), coding(), subagents(), other("test.scoped", "s")];
		const extras: Extra[] = [
			{ kind: "test.scoped", tools: [testTool("test_main", "main")] },
			{ kind: "test.later", tools: [testTool("test_later", "main")] },
		];
		const { ask, control } = await start(held, extras);
		await ask("@spawn");
		await reported("[subagent reader answered] hi");
		assert.deepEqual(requests()[0]?.tools, ["bash", "edit", "read", "subagent", "test_main", "write"]);
		const child = requests().find(({ last }) => last === "child-hello");
		assert.deepEqual(child?.tools, ["bash", "edit", "read", "write"]);
		control.hold([...held, other("test.later", "l")]);
		await ask("@send");
		await reported("[subagent reader answered] later done");
		assert.deepEqual(requests().find(({ last }) => last === "use later")?.tools, ["bash", "edit", "read", "write"]);
	});

	it("gives a subagent the agent's tools again with each message: new ones, none let go of (Opus S1)", async () => {
		const script = [
			spawn("@spawn", "child-hello"),
			says("child-hello", "hi"),
			on("@send", "send", { message: "second message" }),
			says("second message", "second done"),
			says("", "ok"),
		];
		const held = [login("login", "faux", script), coding(), subagents()];
		const { ask, control } = await start(held, [{ kind: "test.later", tools: [testTool("test_plain")] }]);
		await ask("@spawn");
		await reported("[subagent reader answered] hi");
		// The coding tools let go of, a plain tool given.
		control.hold([held[0]!, held[2]!, other("test.later", "l")]);
		await ask("@send");
		await reported("[subagent reader answered] second done");
		assert.deepEqual(requests().find(({ last }) => last === "second message")?.tools, ["test_plain"]);
	});

	it("gives a default subagent only the agent's tools, also from a selection (Astra, must 1)", async () => {
		const script = [spawn("@spawn", "child"), says("child", "done"), says("", "ok")];
		const { ask, harness } = await start(
			[login("a", "faux", script), subagents(), other("test.labels", "labels")],
			[{ kind: "test.labels", tools: [testTool("red_label"), testTool("blue_label")] }],
		);
		const open = await harness();
		const parent = await open.durable.root(context);
		const keep = (await parent.agent(context)).tools.filter((t) => t.name === "subagent" || t.name === "red_label");
		await open.durable.commit((tx) => configure(tx, parent.id, { tools: keep }), context);
		await ask("@spawn");
		await reported("[subagent reader answered] done");
		assert.deepEqual(requests().find((r) => r.last === "@spawn")?.tools, ["red_label", "subagent"]);
		assert.deepEqual(requests().find((r) => r.last === "child")?.tools, ["red_label"]);
	});

	it("withdraws a waiting follow-up when Use is withheld, reports it, never delivers it (Opus S2)", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo first done"),
			says("first done", "first answer"),
			on("@queue", "send", { message: "queued message", followUp: true }),
			says("", "ok"),
		];
		const held = [login("login", "faux", script), coding(), subagents()];
		const { ask, control } = await start(held);
		await ask("@spawn");
		await started();
		await ask("@queue");
		await waiting(1);
		control.hold([held[0]!, held[1]!, subagents(false)]);
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] first answer");
		await eventually(
			() =>
				requests().filter(({ last }) => last.startsWith("[subagent reader failed: the message was withdrawn"))
					.length,
			(count) => count === 1,
		);
		assert.ok(!requests().some(({ last }) => last.includes("queued message")));
	});

	it("takes two partial configurations in one model round both (Astra, must 4)", async () => {
		const model = "faux-b/faux-b-model";
		const script = [
			spawn("@spawn", "initial"),
			says("initial", "done"),
			{
				when: "@both",
				reply: [...on("", "configure", { model }).reply, ...on("", "configure", { tools: ["read"] }).reply],
			},
			on("@status", "status"),
			says("", "ok"),
		];
		const { ask } = await start([
			login("a", "faux-a", script),
			login("b", "faux-b", [says("", "b")]),
			coding(),
			subagents(),
		]);
		await ask("@spawn");
		await reported("[subagent reader answered] done");
		await ask("@both");
		await ask("@status");
		const [
			{
				subagents: [reader],
			},
		] = statuses() as [{ subagents: [{ model: string; tools: string[] }] }];
		assert.deepEqual({ model: reader.model, tools: reader.tools }, { model: "faux-b-model", tools: ["read"] });
	});

	it("gives a running subagent's next step its new model and tools (Astra, round 1 of the port)", async () => {
		const script = [
			spawn("@spawn", "start slow"),
			runs("start slow", "touch started; until [ -e gate ]; do sleep 0.02; done; echo continued"),
			on("@change", "configure", { model: "faux-b/faux-b-model", tools: [] }),
			says("", "ok"),
		];
		const { ask } = await start([
			login("a", "faux-a", script),
			login("b", "faux-b", [says("continued", "done")]),
			coding(),
			subagents(),
		]);
		await ask("@spawn");
		await started();
		await ask("@change");
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] done");
		const next = requests().find((r) => r.last.trim() === "continued");
		assert.deepEqual([next?.provider, next?.tools], ["faux-b", []]);
	});

	it("keeps a subagent's queued report when the agent is stopped: its next input takes it (Astra, must 3)", async () => {
		const script = [
			spawn("@spawn", "child-start"),
			runs("child-start", "touch started; until [ -e gate ]; do sleep 0.02; done; echo child-released"),
			says("child-released", "completed"),
			runs("@parent-block", "touch parent-busy; until [ -e parent-gate ]; do sleep 0.02; done"),
			says("", "ok"),
		];
		const { ask, harness } = await start([login("a", "faux", script), coding(), subagents()]);
		const open = await harness();
		await ask("@spawn");
		await started();
		try {
			await open.submit(undefined, { text: "@parent-block", requestId: "block", author: SENDER }, context);
			await eventually(() => existsSync(join(folder, "parent-busy")), Boolean);
			await writeFile(join(folder, "gate"), "");
			await eventually(
				() => open.durable.inspect(context),
				(info) =>
					info.submissions.some(
						(s) => s.status === "queued" && s.requestId?.startsWith("subagent-report:") === true,
					),
			);
			const parent = await open.durable.root(context);
			await parent.abort(context);
			await ask("next input");
			assert.equal(requests().filter((r) => r.last === "[subagent reader answered] completed").length, 1);
		} finally {
			await writeFile(join(folder, "parent-gate"), "");
		}
	});

	it("never leaves an archived subagent running after a send and an archive in one round (Astra, must 2)", async () => {
		const script = [
			spawn("@spawn", "first task"),
			says("first task", "ready"),
			{ when: "@both", reply: [...on("", "send", { message: "second task" }).reply, ...on("", "archive").reply] },
			runs("second task", "touch started; until [ -e gate ]; do sleep 0.02; done"),
			on("@status", "status"),
			says("", "ok"),
		];
		const { ask } = await start([login("a", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await reported("[subagent reader answered] ready");
		await ask("@both");
		await ask("@status");
		const [
			{
				subagents: [reader],
			},
		] = statuses() as [{ subagents: [{ working: boolean; archived?: true }] }];
		assert.ok(!reader.archived || !reader.working, JSON.stringify(reader));
	});

	it("shows the session's subagents in every top-level branch (Astra, round 1 of the port)", async () => {
		const script = [
			spawn("@spawn", "child-task"),
			says("child-task", "ready"),
			calls("@all", "subagent", { action: "status" }),
			says("", "ok"),
		];
		const { ask, harness } = await start([login("a", "faux", script), subagents()]);
		await ask("@spawn");
		await reported("[subagent reader answered] ready");
		const open = await harness();
		const root = await open.durable.root(context);
		const entry = (await root.entries({}, 1, undefined, context)).items[0]!;
		const branch = await root.fork(entry.id, { ownership: { kind: "ownerless" } }, context);
		await open.submit(String(branch.id), { text: "@all", requestId: "branch", author: SENDER }, context);
		await branch.waitForIdle(context);
		const [{ subagents: children }] = statuses() as [{ subagents: { name: string }[] }];
		assert.deepEqual(
			children.map((c) => c.name),
			["reader"],
		);
	});

	it("refuses a second reader from a duplicate spawn in one round and from an archived name (Astra)", async () => {
		const duplicate = { when: "@two", reply: [...spawn("", "work one").reply, ...spawn("", "work two").reply] };
		const script = [
			duplicate,
			says("work one", "done"),
			says("work two", "done"),
			on("@archive", "archive"),
			spawn("@reuse", "work three"),
			says("", "ok"),
		];
		const { ask } = await start([login("a", "faux", script), subagents()]);
		await ask("@two");
		await reported("[subagent reader answered] done");
		await ask("@archive");
		await ask("@reuse");
		assert.equal(requests().filter((r) => ["work one", "work two", "work three"].includes(r.last)).length, 1);
		assert.match(requests().at(-1)?.last ?? "", /reader exists already/);
	});

	it("shows the thinking level the model runs at (Astra, round 1 of the port)", async () => {
		const script = [
			spawn("@spawn", "child-task", { thinkingLevel: "max" }),
			says("child-task", "done"),
			on("@named", "status"),
			says("", "ok"),
		];
		// The faux login's model has no reasoning: only off.
		const { ask } = await start([login("a", "faux", script), subagents()]);
		await ask("@spawn");
		await reported("[subagent reader answered] done");
		await ask("@named");
		const [
			{
				subagents: [reader],
			},
		] = statuses() as [{ subagents: [{ thinkingLevel: string }] }];
		assert.equal(reader.thinkingLevel, "off");
	});

	it("reports an answer two senders' messages share to each of them once (Astra, round 2 of the port)", async () => {
		const script = [
			spawn("@spawn", "root task"),
			runs("root task", "touch started; until [ -e gate ]; do sleep 0.02; done; echo ready"),
			on("@steer", "send", { message: "branch task" }),
			says("branch task", "joint result"),
			says("", "ok"),
		];
		const { ask, harness } = await start([login("a", "faux", script), coding(), subagents()]);
		await ask("@spawn");
		await started();
		const open = await harness();
		const root = await open.durable.root(context);
		const entry = (await root.entries({}, 1, undefined, context)).items[0]!;
		const branch = await root.fork(entry.id, { ownership: { kind: "ownerless" } }, context);
		await open.submit(String(branch.id), { text: "@steer", requestId: "branch", author: SENDER }, context);
		await branch.waitForIdle(context);
		await eventually(
			() => open.durable.inspect(context),
			(info) => info.submissions.some((s) => s.status === "queued" && s.requestId?.startsWith("subagent:") === true),
		);
		await writeFile(join(folder, "gate"), "");
		await eventually(
			() => requests(),
			(rs) => rs.some((r) => r.last === "[subagent reader answered] joint result"),
		);
		await eventually(
			() => open.durable.inspect(context),
			(info) => info.tasks.length === 0 && info.submissions.length === 0,
		);
		const counts = await Promise.all(
			[root, branch].map(
				async (chat) =>
					(await chat.entries({}, 100, undefined, context)).items.filter(
						(e) =>
							e.conversationId === chat.id &&
							e.model?.some(
								(m) =>
									m.role === "user" &&
									JSON.stringify(m.content).includes("[subagent reader answered] joint result"),
							),
					).length,
			),
		);
		assert.deepEqual(counts, [1, 1]);
	});

	it("gives each follow-up its own sender's tools, in the order sent (Astra, round 2 of the port)", async () => {
		const script = [
			spawn("@spawn", "busy work"),
			runs("busy work", "touch started; until [ -e gate ]; do sleep 0.02; done; echo released"),
			on("@one", "send", { message: "first follow up", followUp: true }),
			on("@two", "send", { message: "second follow up", followUp: true }),
			says("first follow up", "one done"),
			says("second follow up", "two done"),
			says("", "ok"),
		];
		const { ask, harness } = await start(
			[login("a", "faux", script), coding(), subagents(), other("test.label", "label")],
			[{ kind: "test.label", tools: [testTool("alpha_label"), testTool("beta_label")] }],
		);
		await ask("@spawn");
		await started();
		const { durable, ...open } = await harness();
		const root = await durable.root(context);
		const entry = (await root.entries({}, 1, undefined, context)).items[0]!;
		const branch = await root.fork(entry.id, { ownership: { kind: "ownerless" } }, context);
		for (const [sender, label] of [
			[root, "alpha_label"],
			[branch, "beta_label"],
		] as const) {
			const tools = (await sender.agent(context)).tools.filter((t) => t.name === "subagent" || t.name === label);
			await durable.commit((tx) => configure(tx, sender.id, { tools }), context);
		}
		// The follow-ups wait in their reporters, in the order sent, until the subagent's current work answered.
		await ask("@one");
		await waiting(1);
		await open.submit(String(branch.id), { text: "@two", requestId: "two", author: SENDER }, context);
		await branch.waitForIdle(context);
		await waiting(2);
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] two done");
		const offers = (text: string) =>
			requests()
				.find((r) => r.last === text)
				?.tools.filter((t) => t.endsWith("_label"));
		assert.deepEqual(
			[offers("@one"), offers("@two"), offers("first follow up"), offers("second follow up")],
			[["alpha_label"], ["beta_label"], ["alpha_label"], ["beta_label"]],
		);
	});

	it("holds a message sent during an archive's stop back from its abort, then delivers it (Astra, port 3)", async () => {
		const block = blocking();
		const script = [
			spawn("@spawn", "old run"),
			calls("old run", "block", {}),
			on("@archive", "archive"),
			on("@new", "send", { message: "new steer" }),
			says("new steer", "restored answer"),
			says("", "ok"),
		];
		const { ask, harness } = await start(
			[login("a", "faux", script), subagents(), other("test.block", "b")],
			[{ kind: "test.block", tools: [block.tool] }],
		);
		const open = await harness();
		await ask("@spawn");
		await block.reached.promise;
		const root = await open.durable.root(context);
		await open.submit(undefined, { text: "@archive", requestId: "archive", author: SENDER }, context);
		// The stopper aborts the old run, whose tool takes its time to end.
		await block.aborted.promise;
		const branch = await fork(open);
		await open.submit(String(branch.id), { text: "@new", requestId: "new", author: SENDER }, context);
		await branch.waitForIdle(context);
		await heldOrQueued(open.durable);
		block.release.resolve();
		await reported("[subagent reader answered] restored answer");
		await root.waitForIdle(context);
		assert.deepEqual(
			requests()
				.filter((r) => r.last.startsWith("[subagent reader "))
				.map((r) => r.last),
			["[subagent reader answered] restored answer"],
		);
	});

	it("finishes an archive's stop when the agent is stopped during it (Astra, port round 4)", async () => {
		const block = blocking();
		const script = [
			spawn("@spawn", "old run"),
			calls("old run", "block", {}),
			on("@archive", "archive"),
			on("@again", "send", { message: "after the stop" }),
			says("after the stop", "after answer"),
			says("", "ok"),
		];
		const { ask, harness } = await start(
			[login("a", "faux", script), subagents(), other("test.block", "b")],
			[{ kind: "test.block", tools: [block.tool] }],
		);
		const open = await harness();
		await ask("@spawn");
		await block.reached.promise;
		const root = await open.durable.root(context);
		await open.submit(undefined, { text: "@archive", requestId: "archive", author: SENDER }, context);
		await block.aborted.promise;
		// The agent is stopped while the archive waits for its stopper: the stop still finishes.
		await root.abort(context);
		block.release.resolve();
		await eventually(
			async () => (await open.durable.snapshot(Subagents, context))?.agents.reader?.stopping,
			(stopping) => stopping === undefined,
		);
		await ask("@again");
		await reported("[subagent reader answered] after answer");
	});

	it("reuses a pending stop's stopper for a second archive, so one stopper decides and clears (Astra, port round 5)", async () => {
		// The subagents' tool as the agent's call runs it, over a stand-in of the commits and the waits it makes.
		const tool = subagentsPart.part([subagents().held], SESSION).extension?.tools?.[0];
		assert.ok(tool !== undefined);
		const reader = { conversationId: 2, generation: 1, reported: [], reportedTo: [], followUps: [] } as {
			generation: number;
			stopping?: number;
			archived?: true;
		};
		const created: unknown[] = [];
		const waited: number[] = [];
		const tx = {
			doc: async () => ({ agents: { reader } }),
			createTask: async (_task: unknown, input: unknown) => created.push(input) + 40,
		};
		const api = {
			conversationId: 1,
			commit: async (change: (tx: unknown) => unknown) => change(tx),
			waitForTask: async (id: number) => void waited.push(id),
		};
		const archive = () => tool.execute({ action: "archive", name: "reader" } as never, api as never, context);
		await archive();
		// The first stopper is still pending (its wait here ended early): a second archive takes it over.
		await archive();
		assert.deepEqual(
			[created.length, waited, reader.stopping, reader.generation, reader.archived],
			[1, [41, 41], 41, 3, true],
		);
	});

	it("never delivers a follow-up withdrawn by a withhold, also after a regrant (Astra, port round 3)", async () => {
		const script = [
			spawn("@spawn", "busy"),
			runs("busy", "touch started; until [ -e gate ]; do sleep 0.02; done; echo released"),
			on("@queue", "send", { message: "queued follow up", followUp: true }),
			says("queued follow up", "revived"),
			says("", "ok"),
		];
		const held = [login("a", "faux", script), coding(), subagents()];
		const { ask, harness, control } = await start(held);
		const { durable } = await harness();
		await ask("@spawn");
		await started();
		await ask("@queue");
		await waiting(1);
		control.hold([held[0]!, held[1]!, subagents(false)]);
		await eventually(
			() => durable.snapshot(Subagents, context),
			(v) => v?.withheld === true,
		);
		control.hold(held);
		await eventually(
			() => durable.snapshot(Subagents, context),
			(v) => v?.withheld === undefined,
		);
		await writeFile(join(folder, "gate"), "");
		await eventually(
			() => durable.inspect(context),
			(v) => v.tasks.length === 0 && v.submissions.length === 0,
		);
		assert.equal(
			requests().some((r) => r.last === "queued follow up"),
			false,
		);
		assert.ok(requests().some((r) => r.last.startsWith("[subagent reader failed: the message was withdrawn")));
	});

	it("delivers a follow-up sent before the thing was let go of and given back: only a withhold of Use counts", async () => {
		// Opus, check of the port's explainer: the tool gone with the thing (hidden, unlinked) recorded a withhold.
		const script = [
			spawn("@spawn", "busy"),
			runs("busy", "touch started; until [ -e gate ]; do sleep 0.02; done; echo released"),
			on("@queue", "send", { message: "queued follow up", followUp: true }),
			says("queued follow up", "revived"),
			says("", "ok"),
		];
		const held = [login("a", "faux", script), coding(), subagents()];
		const { ask, harness, control } = await start(held);
		const { durable } = await harness();
		await ask("@spawn");
		await started();
		await ask("@queue");
		await waiting(1);
		control.hold([held[0]!, held[1]!]);
		await ask("@gone");
		assert.equal(
			requests()
				.find(({ last }) => last === "@gone")
				?.tools.includes("subagent"),
			false,
		);
		control.hold(held);
		await ask("@back");
		assert.equal(
			requests()
				.find(({ last }) => last === "@back")
				?.tools.includes("subagent"),
			true,
		);
		const roster = await durable.snapshot(Subagents, context);
		assert.deepEqual([roster?.withheld, roster?.withholds], [undefined, undefined]);
		await writeFile(join(folder, "gate"), "");
		await reported("[subagent reader answered] revived");
	});

	it("records a withhold a hide follows at once, and a hide alone records none (Astra, round 5 of the port)", async () => {
		const held = [login("a", "faux", [says("", "ok")]), subagents()];
		const { harness, control } = await start(held);
		const { durable } = await harness();
		const roster = () => durable.snapshot(Subagents, context);
		await eventually(roster, (v) => v !== undefined);
		control.hold([held[0]!]);
		control.hold(held);
		control.hold([held[0]!, subagents(false)]);
		control.hold([held[0]!]);
		await eventually(roster, (v) => v?.withheld === true);
		assert.equal((await roster())?.withholds, 1);
		control.hold(held);
		await eventually(roster, (v) => v?.withheld === undefined);
		assert.equal((await roster())?.withholds, 1);
	});

	it("names a model two real logins of one provider offer by its login, one only one offers by its id", async () => {
		// Opus, check of the port's explainer: a login's provider is `<provider>~<login thing>` (ERNDL-705).
		const one = [
			calls("@models", "subagent", { action: "models" }),
			spawn("@ambiguous", "child", { model: `${FAUX_PROVIDER}/${FAUX_MODEL}` }),
			spawn("@spawn", "child", { model: `two/${FAUX_MODEL}` }),
			on("@status", "status"),
			says("", "ok"),
		];
		const two = [says("child", "from two"), says("", "ok two")];
		const { ask, lasts } = await withLogins([realLogin("one", one), realLogin("two", two), subagents()]);
		for (const text of ["@models", "@ambiguous", "@spawn"]) await ask(text);
		await eventually(lasts, (all) => all.includes("[subagent reader answered] from two"));
		await ask("@status");
		const all = await lasts();
		assert.deepEqual(listedOf(all), [
			[`one/${FAUX_MODEL}`, FAUX_PROVIDER, "one"],
			["faux-solo", FAUX_PROVIDER, "one"],
			[`two/${FAUX_MODEL}`, FAUX_PROVIDER, "two"],
		]);
		assert.ok(
			all.some((last) =>
				last.includes(`names more than one model; name one: one/${FAUX_MODEL}, two/${FAUX_MODEL}.`),
			),
			all.join(" | "),
		);
		assert.deepEqual(modelsOf(all), { reader: `two/${FAUX_MODEL}` });
	});

	it("lists every model by a name spawn takes: a provider's own model beside two logins of it (Astra, port 5)", async () => {
		// The provider's own `faux/faux-model` is also the logins' `<provider>/<model id>`: its reference names it.
		const names = [`one/${FAUX_MODEL}`, "faux-solo", `two/${FAUX_MODEL}`, `${FAUX_PROVIDER}/${FAUX_MODEL}`];
		const script = [
			calls("@models", "subagent", { action: "models" }),
			calls("@ambiguous", "subagent", { action: "spawn", name: "any", message: "work", model: FAUX_MODEL }),
			...names.map((model, at) =>
				calls(`@spawn-${at}`, "subagent", { action: "spawn", name: `s${at}`, message: "work", model }),
			),
			on("@status", "status", { name: undefined }),
			says("", "ok"),
		];
		const held = [realLogin("one", script), realLogin("two", script), login("own", FAUX_PROVIDER, script)];
		const { ask, lasts } = await withLogins([...held, subagents()]);
		await ask("@models");
		await ask("@ambiguous");
		for (const at of names.keys()) await ask(`@spawn-${at}`);
		await ask("@status");
		const all = await lasts();
		assert.deepEqual(listedOf(all), [
			[`one/${FAUX_MODEL}`, FAUX_PROVIDER, "one"],
			["faux-solo", FAUX_PROVIDER, "one"],
			[`two/${FAUX_MODEL}`, FAUX_PROVIDER, "two"],
			[`${FAUX_PROVIDER}/${FAUX_MODEL}`, FAUX_PROVIDER, undefined],
		]);
		const ambiguous = `names more than one model; name one: one/${FAUX_MODEL}, two/${FAUX_MODEL}, faux/${FAUX_MODEL}.`;
		assert.ok(
			all.some((last) => last.includes(ambiguous)),
			all.join(" | "),
		);
		assert.deepEqual(modelsOf(all), Object.fromEntries(names.map((model, at) => [`s${at}`, model])));
	});

	/**
	 * Loads the harness with the real providers worker over `held` (real logins: `realLogin`), whose session's catalog
	 * has login `one` offering `faux-model` and `faux-solo` and login `two` offering `faux-model`; `lasts` are the
	 * texts the faux provider and the scripted logins got last, in that order.
	 */
	async function withLogins(held: Holding[]) {
		const both = fauxProvider({ provider: FAUX_PROVIDER, api: "faux", models: [{ id: FAUX_MODEL }] }).models;
		const solo = fauxProvider({ provider: FAUX_PROVIDER, api: "faux", models: [{ id: "faux-solo" }] }).models;
		const catalog: LoginDefinitions[] = [
			{ login: "one", models: [...both, ...solo] },
			{ login: "two", models: [...both] },
		];
		const models = defineFacet((host) =>
			host.serve(
				SessionModels,
				() => ({
					complete: constant(true),
					models: constant([]),
					// pi-ai's definitions are JSON: the catalog as the member types it.
					catalog: () => constant(catalog as unknown as JsonValue) as unknown as Watchable<LoginDefinitions[]>,
				}),
				{ admit: () => constant(allow({ granted: ["worker" as const] })) },
			),
		);
		const harness = await harnessed(sessionRow("s1", folder), held, context, [], {
			stubs: [
				{ name: "p3-providers", facet: providersWorker },
				{ name: "p3-test-faux-login", facet: fauxWorker },
			],
			server: [{ name: "p3-test-models", facet: models }],
		});
		loaded = harness;
		const lasts = async () => [
			...(await harness.t.host.get(FauxRequests, { session: "s1" }, context)).requests.value.map(({ last }) => last),
			...harness.control.requests.map(({ last }) => last),
		];
		return { ask: harness.ask, lasts };
	}
});

/** The models a `models` answer among `lasts` lists: each as name, provider and login. */
function listedOf(lasts: readonly string[]) {
	const listed = lasts.find((last) => last.startsWith('{"models"'));
	assert.ok(listed !== undefined, lasts.join(" | "));
	const { models } = JSON.parse(listed) as { models: { model: string; provider: string; login?: string }[] };
	return models.map(({ model, provider, login }) => [model, provider, login]);
}

/** Each subagent's model as the last `status` answer among `lasts` shows it, by name. */
function modelsOf(lasts: readonly string[]): Record<string, string> {
	const status = lasts.findLast((last) => last.startsWith('{"subagents"'));
	assert.ok(status !== undefined, lasts.join(" | "));
	const { subagents } = JSON.parse(status) as { subagents: { name: string; model: string }[] };
	return Object.fromEntries(subagents.map(({ name, model }) => [name, model]));
}

/** A real login `thing` of the faux provider for the providers worker, answering from `script` (its credential). */
function realLogin(thing: string, script: Step[]): Holding {
	// The providers part reads a held login's `login` and `authorize` only.
	const ref = {
		login: constant({ provider: FAUX_PROVIDER, providerName: thing }),
		authorize: async () => ({ auth: { apiKey: keyOf(script) } }),
	};
	return {
		kind: LoginKind.name,
		held: { workspace: "s1", thing, depth: 0, ref } as unknown as Holding["held"],
	};
}
