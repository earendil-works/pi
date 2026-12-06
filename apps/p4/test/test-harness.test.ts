// `testHarness` (`src/api/v1/test-harness.ts`): a plugin's harness part run with an agent on a faux model, the
// session's worker in the test's process linked to a test server. The plugin under test is the harness probe
// (`test/plugins/harness-probe/`, a counter kind written as a third party writes one). Pins: the part gets what the agent
// is given in its workspace, and nothing of another workspace; a script calls the part's tools as the agent, its writes
// reaching the server's object; a direct tool is called by the model and from a script; a tick withheld while held
// reruns the part without the tool it gave; the part's prompt section reaches the model and follows its value; a
// restart resumes the conversation on the same store and the tools work in the next run; a reload ships an edit of the
// plugin's worker facet to the running worker; a server without the test model provider or a plugin it doesn't load is
// refused, leaving nothing; close is once.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	Plain,
	until,
	Workspace,
	type WorkspaceId,
	withTicks,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, HeldThings } from "@earendil-works/p4/v1/worker";
import { type CounterId, CounterKind } from "./plugins/harness-probe/contract.ts";
import { within } from "./until.ts";

const PROBE = fileURLToPath(new URL("./plugins/harness-probe/", import.meta.url));

/** The model's turn that runs `code` as a code-mode script. */
const scripted = (code: string) =>
	fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" });

/** The model's final answer. */
const answer = (text: string) => fauxAssistantMessage([fauxText(text)]);

/** Makes a counter in `workspace` as server code, by the machine's owner; its id. */
async function counterIn(t: TestServer, by: PersonId, workspace: WorkspaceId): Promise<CounterId> {
	return t.host.root(async (ctx) => {
		const things = await ctx.get(Things, {});
		const author = { kind: "person", person: by } as const;
		return (await makeThing(things, CounterKind, { workspace, name: "Laps", input: {}, by: author }, ctx)).thing;
	}, context);
}

/** Waits until the worker holds `n` counters; their held entries. */
async function holdsCounters(h: TestHarness, n: number) {
	const held = await h.host.registry(HeldThings, context);
	const holding = await until(
		held,
		(value) => (value?.things.get(CounterKind.name)?.length ?? 0) === n,
		within(`${n} counters held`, context),
	);
	return holding!.things.get(CounterKind.name) ?? [];
}

/** The text of the last code-mode result. */
async function lastScript(h: TestHarness): Promise<{ readonly isError: boolean; readonly text: string }> {
	const found = (await h.results(context)).filter(({ tool }) => tool === "codemode").at(-1);
	assert.ok(found !== undefined, "no code-mode result");
	return found;
}

describe("a part with its plugin's server", () => {
	let t: TestServer;
	let h: TestHarness;
	let owner: PagePerson;

	beforeEach(async () => {
		t = await testServer({ plugins: [PROBE, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		h = await testHarness(t, { plugins: [PROBE] }, context);
	});

	afterEach(async () => {
		await h?.close(context);
		await t?.close(context);
	});

	/** The counter `counter` as the owner holds it in the agent's workspace: its value and last counter, once `done`. */
	const counterAs = (counter: CounterId, done: (value: number) => boolean) =>
		t.host.root(
			async (ctx) => {
				const ref = await ctx.get(CounterKind.contract, { workspace: h.workspace, thing: counter });
				const value = await until(ref.value!, done, within("the counter's value", ctx));
				return { value, lastBy: ref.lastBy!.value };
			},
			context,
			{ principal: owner },
		);

	it("gives the part what the agent is given in its workspace, nothing of another workspace", async () => {
		const here = await counterIn(t, owner.person, h.workspace);
		const elsewhere = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: owner.person } as const;
			const pi = await things.pi({}, ctx);
			return (await makeWorkspace(things, Plain, { workspace: pi, name: "Other", input: {}, by }, ctx)).workspace;
		}, context);
		const there = await counterIn(t, owner.person, elsewhere);
		assert.deepEqual(
			(await holdsCounters(h, 1)).map(({ thing }) => thing),
			[here],
			"the agent holds what it is given in its workspace",
		);
		h.respond([scripted("return await tools.counter_list({});"), answer("ok")]);
		assert.equal((await h.ask("list", context)).status, "done");
		const { isError, text } = await lastScript(h);
		assert.equal(isError, false, text);
		assert.match(text, new RegExp(`"counter":"${here}","count":0,"add":true`));
		assert.doesNotMatch(text, new RegExp(there));
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("runs a script's calls of the part's tools as the agent, writing through the server's object", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		h.respond([scripted(`return await tools.counter_add({ counter: "${counter}", by: 2 });`), answer("ok")]);
		assert.equal((await h.ask("count", context)).status, "done", "the run is answered by the faux steps");
		assert.match((await lastScript(h)).text, /"count":2/);
		const { value, lastBy } = await counterAs(counter, (n) => n === 2);
		assert.equal(value, 2);
		assert.deepEqual(lastBy, { kind: "agent", session: h.session });
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("lets the model call a direct tool, and a script too", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		h.respond([
			fauxAssistantMessage([fauxToolCall("counter_peek", { counter })], { stopReason: "toolUse" }),
			scripted(`return (await tools.counter_peek({ counter: "${counter}" })).count + 10;`),
			answer("ok"),
		]);
		assert.equal((await h.ask("peek", context)).status, "done");
		const [peeked, script] = await h.results(context);
		assert.deepEqual([peeked?.tool, peeked?.text], ["counter_peek", "count: 0"]);
		assert.equal(script?.tool, "codemode");
		assert.match(script!.text, /\b10\b/);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("calls the part again without the writing tool once Count is withheld while held", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		const agents = { kind: "agents" } as const;
		await t.host.root(
			async (ctx) => {
				const ticks = withTicks(await ctx.get(Workspace, { workspace: h.workspace }), "manageTicks")!;
				// Read on its own first: without it, taking Count back leaves the agent nothing here.
				await ticks.setTick({ thing: counter, party: agents, tick: "read", value: "given" }, ctx);
				await ticks.setTick({ thing: counter, party: agents, tick: "count", value: "withheld" }, ctx);
			},
			context,
			{ principal: owner },
		);
		await until(
			await h.host.registry(HeldThings, context),
			(holding) => holding?.things.get(CounterKind.name)?.[0]?.granted.has("count") === false,
			within("Count withheld", context),
		);
		h.respond([
			scripted(`return await tools.counter_add({ counter: "${counter}", by: 1 });`),
			scripted("return await tools.counter_list({});"),
			answer("ok"),
		]);
		assert.equal((await h.ask("count", context)).status, "done");
		const [add, list] = (await h.results(context)).filter(({ tool }) => tool === "codemode");
		assert.equal(add?.isError, true);
		assert.match(add!.text, /tools\.counter_add does not exist\. Available: counter_list, counter_peek\./);
		assert.match(list!.text, /"count":0,"add":false/);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("sends the part's prompt section to the model, following the counter's value", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		h.respond([answer("hi")]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.equal((await h.sections(context)).get("counters"), `<counters>\n${counter}: 0\n</counters>`);
		h.respond([scripted(`return await tools.counter_add({ counter: "${counter}", by: 3 });`), answer("ok")]);
		assert.equal((await h.ask("count", context)).status, "done");
		await counterAs(counter, (n) => n === 3);
		h.respond([answer("again")]);
		assert.equal((await h.ask("again", context)).status, "done");
		assert.equal((await h.sections(context)).get("counters"), `<counters>\n${counter}: 3\n</counters>`);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("restarts the worker on its store: the conversation resumes and the tools work in the next run", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		const add = scripted(`return await tools.counter_add({ counter: "${counter}", by: 1 });`);
		h.respond([add, answer("ok")]);
		assert.equal((await h.ask("count", context)).status, "done");
		const before = h.host;
		await h.restart(context);
		assert.notEqual(h.host, before);
		await holdsCounters(h, 1);
		h.respond([add, answer("ok")]);
		assert.equal((await h.ask("count again", context)).status, "done");
		const scripts = (await h.results(context)).filter(({ tool }) => tool === "codemode");
		assert.deepEqual(
			scripts.map(({ text }) => /"count":(\d)/.exec(text)?.[1]),
			["1", "2"],
			"the conversation resumes on the same store",
		);
		assert.equal((await counterAs(counter, (n) => n === 2)).value, 2);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("closes once", async () => {
		await Promise.all([h.close(context), h.close(context)]);
		await h.close(context);
	});
});

describe("a reload", () => {
	let t: TestServer;
	let h: TestHarness;
	let copy: string;

	beforeEach(async () => {
		// A copy of the probe, edited by the case.
		copy = join(await mkdtemp(join(tmpdir(), "p4-harness-probe-")), "harness-probe");
		await cp(PROBE, copy, { recursive: true });
		t = await testServer({ plugins: [copy, TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [copy] }, context);
	});

	afterEach(async () => {
		await h?.close(context);
		await t?.close(context);
		await rm(join(copy, ".."), { recursive: true, force: true });
	});

	it("ships an applied edit of the plugin's worker facet to the running worker", async () => {
		const owner = await machineOwner(t, context);
		await counterIn(t, owner.person, h.workspace);
		await holdsCounters(h, 1);
		const worker = join(copy, "worker.ts");
		const source = await readFile(worker, "utf8");
		await writeFile(worker, source.replace("numbers people and agents count up", "edited counters"));
		await until(t.plugins, (state) => state.dirty.length > 0, within("the edit's mark", context));
		const applied = await t.apply(context);
		assert.equal(applied.stopped, undefined);
		await h.reload(context);
		h.respond([answer("ok")]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.match(
			(await h.sections(context)).get("codemode") ?? "",
			/Counters: edited counters\./,
			"the reload shipped the edit",
		);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});
});

describe("refusals", () => {
	let t: TestServer | undefined;

	afterEach(async () => {
		await t?.close(context);
		t = undefined;
	});

	it("refuses a server without the test model provider", async () => {
		t = await testServer({ plugins: [PROBE] }, context);
		await assert.rejects(testHarness(t, { plugins: [PROBE] }, context), /no TEST_MODEL_PROVIDER/);
	});

	it("refuses a plugin the server doesn't load", async () => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		await assert.rejects(testHarness(t, { plugins: [PROBE] }, context), /loads no plugin at/);
	});
});
