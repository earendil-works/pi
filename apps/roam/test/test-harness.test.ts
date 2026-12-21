// `testHarness` (`src/api/v1/testing/test-harness.ts`): a plugin's harness part run with an agent on a faux model, the
// session's worker in the test's process linked to a test server. The plugin under test is the harness probe
// (`test/plugins/harness-probe/`, a counter kind written as a third party writes one). Pins: the part gets what the
// agent is given in its workspace, and nothing of another workspace; a script calls the part's tools as the agent, its
// writes reaching the server's object; a direct tool is called by the model and from a script; a tick withheld while
// held reruns the part without the tool it gave; the part's prompt section reaches the model and follows its value;
// `results` and `sections` are what the model received, after a plugin's `beforeRequest` hook; a restart resumes the
// conversation on the same store and the tools work in the next run; a submission under way across a restart settles in
// the next worker; `ask` sends its own input beside a test's own submit; a reload ships an edit of the plugin's worker
// facet to the running worker; close is once and terminal, joins a restart under way and closes its worker; restarts
// asked together start one next worker; a failed restart releases what it acquired; given a location, the conversation
// works there and an environment opens in its folder; a setup cancelled midway closes its store and removes its
// directory; a worker facet that throws at load, a server without the test model provider and a plugin the server
// doesn't load are refused, leaving nothing.
//
// The part's cases share one server: each has a harness of its own (its session, workspace and worker) and makes its
// own counters and workspaces; none edits, applies or stops the server or changes its owner (a mock of its runtime's
// `workerScripts` ends with its case). A case that stops the server or needs other plugins has a server of its own.

import assert from "node:assert/strict";
import { cp, mkdir, mkdtemp, readdir, readFile, readlink, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, afterEach, before, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	until,
	uuidv7,
	Workspace,
	type WorkspaceId,
	withCancel,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import { conversationKey } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, OneThing, ServerRuntime, Things } from "@earendil-works/pi-roam/v1/server";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	Harness,
	ROOT_CONVERSATION_ID,
	WorkerRuntime,
} from "@earendil-works/pi-roam/v1/worker";
import { type CounterId, CounterKind } from "./plugins/harness-probe/contract.ts";

const PROBE = fileURLToPath(new URL("./plugins/harness-probe/", import.meta.url));
const HOOK_PROBE = fileURLToPath(new URL("./plugins/harness-hook-probe/", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../plugins/environments/", import.meta.url));

/** Linux names a process's open files in `/proc/self/fd`; elsewhere the cases reading them are skipped. */
const FDS = { skip: process.platform !== "linux" && "reads /proc/self/fd" };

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

/** The text of the last code-mode result the model received. */
function lastScript(h: TestHarness): { readonly isError: boolean; readonly text: string } {
	const found = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1);
	assert.ok(found !== undefined, "no code-mode result");
	return found;
}

/** The worker's directory (its store's), from its runtime. */
async function dirOf(h: TestHarness): Promise<string> {
	return (await h.host.registry(WorkerRuntime, context)).value.dir;
}

/** The files this process holds open below `dir`. */
async function openBelow(dir: string): Promise<string[]> {
	const fds = await readdir("/proc/self/fd");
	const paths = await Promise.all(fds.map((fd) => readlink(`/proc/self/fd/${fd}`).catch(() => "")));
	return paths.filter((path) => path.startsWith(`${dir}/`));
}

/** Whether `path` exists. */
const exists = (path: string) =>
	stat(path).then(
		() => true,
		() => false,
	);

/** Closes `h`, then `t`, also when the first close throws (its failure still reaches the case). */
async function closeBoth(h: TestHarness | undefined, t: TestServer | undefined): Promise<void> {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
}

describe("a part with its plugin's server", () => {
	let t: TestServer;
	let h: TestHarness;
	let owner: PagePerson;

	before(async () => {
		t = await testServer({ plugins: [TEST_PLACES, PROBE, TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
	});

	after(async () => {
		await t?.close(context);
	});

	beforeEach(async () => {
		h = await testHarness(t, { plugins: [PROBE] }, context);
	});

	afterEach(async () => {
		await h?.close(context);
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

	/** The owner as an input's author. */
	const author = () => ({ kind: "person", person: owner.person, name: owner.name }) as const;

	it("gives the part what the agent is given in its workspace, nothing of another workspace", async () => {
		const here = await counterIn(t, owner.person, h.workspace);
		const elsewhere = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: owner.person } as const;
			const pi = await things.pi({}, ctx);
			return (await makeWorkspace(things, Place, { workspace: pi, name: "Other", input: {}, by }, ctx)).workspace;
		}, context);
		const there = await counterIn(t, owner.person, elsewhere);
		const held = await h.held(here, () => true, within("the counter held", context));
		assert.equal(held.kind, CounterKind.name, "the agent holds what it is given in its workspace");
		h.respond([scripted("return await tools.roam_test_harness_probe__counter__list({});"), answer("ok")]);
		assert.equal((await h.ask("list", context)).status, "done");
		const { isError, text } = lastScript(h);
		assert.equal(isError, false, text);
		assert.match(text, new RegExp(`"counter":"${here}","count":0,"add":true`));
		assert.doesNotMatch(text, new RegExp(there));
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("works in a real session of its own, whose worker nothing on the server starts", async () => {
		// Its session: a session workspace with its agent thing, the session's own agents Editors there.
		const kind = await t.host.root(async (ctx) => {
			const ws = await ctx.get(Workspace, { workspace: h.workspace });
			await until(ws.state, (state) => state.kind === "live", ctx);
			return ws.info.value.kind;
		}, context);
		assert.equal(kind, SessionWorkspace.name);
		h.respond([scripted("return await tools.roam_test_harness_probe__counter__list({});"), answer("ok")]);
		assert.equal((await h.ask("list", context)).status, "done");
		// The runner the server's route uses started no worker: the fixture's own linked worker answered everything.
		const runner = await (await t.host.registry(ServerRuntime, context)).value.runner(context);
		assert.deepEqual(runner?.pids() ?? [], []);
	});

	it("runs a script's calls of the part's tools as the agent, writing through the server's object", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		h.respond([
			scripted(`return await tools.roam_test_harness_probe__counter__add({ counter: "${counter}", by: 2 });`),
			answer("ok"),
		]);
		assert.equal((await h.ask("count", context)).status, "done", "the run is answered by the faux steps");
		assert.match(lastScript(h).text, /"count":2/);
		const { value, lastBy } = await counterAs(counter, (n) => n === 2);
		assert.equal(value, 2);
		assert.deepEqual(lastBy, { kind: "agent", session: h.session });
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("lets the model call a direct tool, and a script too", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		h.respond([
			fauxAssistantMessage([fauxToolCall("counter__peek", { counter })], { stopReason: "toolUse" }),
			scripted(`return (await tools.counter__peek({ counter: "${counter}" })).count + 10;`),
			answer("ok"),
		]);
		assert.equal((await h.ask("peek", context)).status, "done");
		const [peeked, script] = h.results();
		assert.deepEqual([peeked?.tool, peeked?.text], ["counter__peek", "count: 0"]);
		assert.equal(script?.tool, "codemode");
		assert.match(script!.text, /\b10\b/);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("calls the part again without the writing tool once Count goes while held (a Viewer row)", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		const agents = { kind: "agent", session: h.session } as const;
		// Asked while the agent still has Count: it answers once the Viewer row reached the holding.
		const waiting = h.held(counter, (held) => !held.granted.has("count"), within("Count gone", context));
		await t.host.root(
			async (ctx) => {
				const share = withTicks(await ctx.get(Workspace, { workspace: h.workspace }), "share")!;
				// The session's agents only Viewers of it: Read stays, Count goes.
				await share.setRole({ thing: counter, party: agents, role: "viewer" }, ctx);
			},
			context,
			{ principal: owner },
		);
		const withheld = await waiting;
		assert.equal(withheld.granted.has("count"), false, "held answers the entry its predicate waited for");
		h.respond([
			scripted(`return await tools.roam_test_harness_probe__counter__add({ counter: "${counter}", by: 1 });`),
			scripted(`return {
				peek: "counter__peek" in tools,
				counters: await tools.roam_test_harness_probe__counter__list({}),
			};`),
			answer("ok"),
		]);
		assert.equal((await h.ask("count", context)).status, "done");
		const [add, list] = h.results().filter(({ tool }) => tool === "codemode");
		assert.match(
			add?.text ?? "",
			/tools\.roam_test_harness_probe__counter__add does not exist\./,
			"the tool is gone once Count is withheld",
		);
		assert.equal(add?.isError, true);
		assert.match(list!.text, /"peek":true/, "the direct read tool stays available");
		assert.match(list!.text, /"count":0,"add":false/, "the list tool still runs");
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("sends the part's prompt section to the model, following the counter's value", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		assert.deepEqual([h.results(), h.sections().size], [[], 0], "nothing before the first request");
		h.respond([answer("hi")]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.equal(h.sections().get("counters"), `<counters>\n${counter}: 0\n</counters>`);
		h.respond([
			scripted(`return await tools.roam_test_harness_probe__counter__add({ counter: "${counter}", by: 3 });`),
			answer("ok"),
		]);
		assert.equal((await h.ask("count", context)).status, "done");
		await counterAs(counter, (n) => n === 3);
		h.respond([answer("again")]);
		assert.equal((await h.ask("again", context)).status, "done");
		assert.equal(h.sections().get("counters"), `<counters>\n${counter}: 3\n</counters>`);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("restarts the worker on its store: the conversation resumes and the tools work in the next run", async () => {
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		const add = scripted(
			`return await tools.roam_test_harness_probe__counter__add({ counter: "${counter}", by: 1 });`,
		);
		h.respond([add, answer("ok")]);
		assert.equal((await h.ask("count", context)).status, "done");
		const before = h.host;
		await h.restart(context);
		assert.notEqual(h.host, before);
		await h.held(counter, () => true, within("the counter held again", context));
		h.respond([add, answer("ok")]);
		assert.equal((await h.ask("count again", context)).status, "done");
		const scripts = h.results().filter(({ tool }) => tool === "codemode");
		assert.deepEqual(
			scripts.map(({ text }) => /"count":(\d)/.exec(text)?.[1]),
			["1", "2"],
			"the conversation resumes on the same store",
		);
		assert.equal((await counterAs(counter, (n) => n === 2)).value, 2);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("settles a submission under way across a restart in the next worker, its input sent once", async () => {
		const asked = Promise.withResolvers<void>();
		h.respond([
			// The first request waits until the restart cuts it off; the next worker sends it again.
			async (_context, options) => {
				asked.resolve();
				await new Promise((resolve) => options?.signal?.addEventListener("abort", resolve, { once: true }));
				return answer("cut off");
			},
			answer("after the restart"),
		]);
		const open = await h.harness(context);
		const id = await open.submit(undefined, { text: "hi", requestId: uuidv7(), author: author() }, context);
		await asked.promise;
		await h.restart(context);
		const durable = (await h.harness(context)).durable;
		assert.equal((await (await durable.submission(id, context))!.wait(context)).status, "done");
		const { messages } = await (await durable.root(context)).context(context);
		assert.equal(messages.filter((message) => message.role === "user").length, 1, "the input is sent once");
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});

	it("sends ask's own input beside a test's own submit, whatever request id that one took", async () => {
		const open = await h.harness(context);
		h.respond([answer("one"), answer("two")]);
		const own = await open.submit(undefined, { text: "other", requestId: "ask-1", author: author() }, context);
		await (await open.durable.submission(own, context))!.wait(context);
		const asked = await h.ask("new input", context);
		assert.notEqual(asked.id, own, "ask's input took the other submission's place");
		assert.equal(asked.status, "done");
	});

	it("closes once, for good: a restart after the close is refused and leaves no directory", async () => {
		const dir = await dirOf(h);
		await Promise.all([h.close(context), h.close(context)]);
		await assert.rejects(h.restart(context), /restarted after its close/, "the closed harness refuses its restart");
		await h.close(context);
		assert.equal(await exists(dir), false);
	});

	it("closes the worker a restart under way starts, when the close comes during it", FDS, async (test) => {
		const dir = await dirOf(h);
		const runtime = (await t.host.registry(ServerRuntime, context)).value;
		const scripts = runtime.workerScripts.bind(runtime);
		const entered = Promise.withResolvers<void>();
		const go = Promise.withResolvers<void>();
		// The restart's read of the scripts waits until the close began.
		test.mock.method(runtime, "workerScripts", async (ctx: typeof context) => {
			entered.resolve();
			await go.promise;
			return scripts(ctx);
		});
		const restarting = h.restart(context);
		await entered.promise;
		const closing = h.close(context);
		go.resolve();
		const settled = await Promise.allSettled([restarting, closing]);
		assert.deepEqual(await openBelow(dir), [], "the restarted worker's store is closed");
		assert.deepEqual(
			settled.map(({ status }) => status),
			["fulfilled", "fulfilled"],
		);
		assert.equal(await exists(dir), false);
	});

	it("starts one next worker for restarts asked together, the one the close stops", FDS, async () => {
		const dir = await dirOf(h);
		await Promise.all([h.restart(context), h.restart(context)]);
		await h.close(context);
		assert.deepEqual(await openBelow(dir), [], "the one next worker's store is closed");
	});
});

describe("a failed restart", () => {
	let t: TestServer;
	let h: TestHarness;

	beforeEach(async () => {
		t = await testServer({ plugins: [TEST_PLACES, PROBE, TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [PROBE] }, context);
	});

	afterEach(() => closeBoth(h, t));

	it("releases what a failed restart acquired: its store closes", FDS, async () => {
		const dir = await dirOf(h);
		await t.stop(context);
		await assert.rejects(h.restart(context));
		await h.close(context);
		assert.deepEqual(await openBelow(dir), [], "the failed start's store is closed");
	});
});

describe("what the model received", () => {
	let t: TestServer | undefined;
	let h: TestHarness | undefined;

	afterEach(() => closeBoth(h, t));

	it("answers results and sections as the request after a plugin's beforeRequest hook", async () => {
		t = await testServer({ plugins: [HOOK_PROBE, TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [HOOK_PROBE] }, context);
		h.respond([scripted('return "stored";'), answer("ok")]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.equal(h.sections().get("marker"), "on request", "the hook's section reached the model");
		assert.deepEqual(
			h.results().map(({ tool, text }) => [tool, text]),
			[["codemode", "redacted"]],
		);
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});
});

describe("a reload", () => {
	let t: TestServer;
	let h: TestHarness;
	let copy: string;

	beforeEach(async () => {
		// A copy of the probe, edited by the case.
		copy = join(await mkdtemp(join(tmpdir(), "pi-roam-harness-probe-")), "harness-probe");
		await cp(PROBE, copy, { recursive: true });
		t = await testServer({ plugins: [copy, TEST_MODEL_PROVIDER] }, context);
		h = await testHarness(t, { plugins: [copy] }, context);
	});

	afterEach(async () => {
		try {
			await closeBoth(h, t);
		} finally {
			await rm(join(copy, ".."), { recursive: true, force: true });
		}
	});

	it("ships an applied edit of the plugin's worker facet to the running worker", async () => {
		const owner = await machineOwner(t, context);
		const counter = await counterIn(t, owner.person, h.workspace);
		await h.held(counter, () => true, within("the counter held", context));
		const worker = join(copy, "worker.ts");
		const source = await readFile(worker, "utf8");
		await writeFile(worker, source.replace("numbers people and agents count up", "edited counters"));
		await until(t.plugins, (state) => state.dirty.length > 0, within("the edit's mark", context));
		assert.equal((await t.apply(context)).stopped, undefined);
		await h.reload(context);
		h.respond([answer("ok")]);
		assert.equal((await h.ask("hi", context)).status, "done");
		assert.match(h.sections().get("codemode") ?? "", /Counters: edited counters\./, "the reload shipped the edit");
		assert.deepEqual([h.errors, t.errors], [[], []]);
	});
});

describe("a repository of several plugins", () => {
	it("loads every plugin of a repository the server loaded, at the start and at a restart", async () => {
		const repo = await mkdtemp(join(tmpdir(), "pi-roam-harness-suite-"));
		const loaded: string[] = [];
		(globalThis as { suiteLoaded?: string[] }).suiteLoaded = loaded;
		let t: TestServer | undefined;
		try {
			await writeFile(join(repo, "package.json"), JSON.stringify({ chord: { plugins: ["a", "b"] } }));
			for (const plugin of ["a", "b"]) {
				await mkdir(join(repo, plugin));
				await writeFile(
					join(repo, plugin, "plugin.json"),
					JSON.stringify({ name: `test.suite-${plugin}`, version: "1.0.0", title: plugin, description: "x" }),
				);
				await writeFile(
					join(repo, plugin, "worker.ts"),
					[
						'import { defineFacet } from "@earendil-works/pi-roam/v1";',
						`export default defineFacet(() => void (globalThis as { suiteLoaded?: string[] }).suiteLoaded?.push("${plugin}"));`,
					].join("\n"),
				);
			}
			t = await testServer({ plugins: [repo, TEST_MODEL_PROVIDER] }, context);
			const harness = await testHarness(t, { plugins: [repo] }, context);
			try {
				assert.deepEqual([...loaded].sort(), ["a", "b"], "both plugins of the repository load");
				await harness.restart(context);
				assert.deepEqual([...loaded].sort(), ["a", "a", "b", "b"], "both load again in the next worker");
			} finally {
				await harness.close(context);
			}
		} finally {
			await t?.close(context);
			await rm(repo, { recursive: true, force: true });
		}
	});
});

describe("a location", () => {
	it("works where its location says: the conversation there, and an environment in its folder", async () => {
		const t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		let h: TestHarness | undefined;
		try {
			const one = await t.host.get(OneThing, { kind: ThisDevice.name }, context);
			// `OneThing` answers any kind's id: this one is This device's.
			const machine = ids.thing(
				await until(one.thing, (id) => id !== "", within("This device", context)),
				ThisDevice,
			);
			const location = { machine, folder: ids.folder(t.home) };
			h = await testHarness(t, { plugins: [ENVIRONMENTS], location }, context);
			const harness = await h.harness(context);
			assert.deepEqual(await harness.location(conversationKey(ROOT_CONVERSATION_ID), context), location);
			assert.equal((await harness.env(location, context))?.cwd, t.home, "an environment in the location's folder");
		} finally {
			await closeBoth(h, t);
		}
	});
});

describe("refusals", () => {
	let t: TestServer | undefined;
	let copy: string | undefined;

	afterEach(async () => {
		try {
			await t?.close(context);
		} finally {
			if (copy !== undefined) await rm(join(copy, ".."), { recursive: true, force: true });
			t = undefined;
			copy = undefined;
		}
	});

	it("refuses a worker facet that throws at load, naming its plugin, leaving no directory", async () => {
		copy = join(await mkdtemp(join(tmpdir(), "pi-roam-harness-probe-")), "harness-probe");
		await cp(PROBE, copy, { recursive: true });
		await writeFile(
			join(copy, "worker.ts"),
			[
				'import { defineFacet } from "@earendil-works/pi-roam/v1";',
				"",
				"export default defineFacet(() => {",
				'\tthrow new Error("probe: broken");',
				"});",
				"",
			].join("\n"),
		);
		t = await testServer({ plugins: [copy, TEST_MODEL_PROVIDER] }, context);
		// The harness makes its directory in the temporary folder of the moment: one of the case's own, so nothing
		// running beside it shows there.
		const temporary = join(copy, "..", "tmp");
		await mkdir(temporary);
		const was = process.env.TMPDIR;
		process.env.TMPDIR = temporary;
		try {
			const started = testHarness(t, { plugins: [copy] }, context);
			await assert.rejects(started, /"harness-probe": probe: broken/);
		} finally {
			if (was === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = was;
		}
		assert.deepEqual(await readdir(temporary), [], "the failed start left its directory");
		assert.deepEqual(t.errors, []);
	});

	it("removes its directory and closes its store when cancelled while setting up", FDS, async (test) => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		copy = join(await mkdtemp(join(tmpdir(), "pi-roam-harness-cancel-")), "harness");
		const temporary = join(copy, "..", "tmp");
		await mkdir(temporary);
		const { context: cancellable, cancel } = withCancel(context);
		// Only the abort's timing is injected: the setup is cancelled as it looks up the main conversation.
		const open = Harness.open.bind(Harness);
		test.mock.method(Harness, "open", async (...args: Parameters<typeof Harness.open>) => {
			const harness = await open(...args);
			const root = harness.root.bind(harness);
			test.mock.method(harness, "root", (ctx: typeof context, ...rest: unknown[]) => {
				if (ctx === cancellable) cancel(new Error("cancelled at the lookup"));
				return (root as (...all: unknown[]) => ReturnType<typeof root>)(ctx, ...rest);
			});
			return harness;
		});
		const was = process.env.TMPDIR;
		process.env.TMPDIR = temporary;
		try {
			const started = testHarness(t, { plugins: [] }, cancellable);
			await assert.rejects(started, /cancelled at the lookup/, "the setup's own failure is reported");
		} finally {
			if (was === undefined) delete process.env.TMPDIR;
			else process.env.TMPDIR = was;
		}
		assert.deepEqual(await openBelow(temporary), [], "the cancelled setup's store is closed");
		assert.deepEqual(await readdir(temporary), [], "the cancelled setup left its directory");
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
