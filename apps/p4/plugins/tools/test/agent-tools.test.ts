// The coding tools kind's tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, with the tools plugin's worker facet). A session's own agents (Editor of their session) read the
// coding tools in effect (Pi's seeded ones) but may neither switch them nor make their own (both need Admin for
// agents), each refused with its fix. Agents Admin of their session make their own there: `in-effect`, and the
// agent's tools lack the one switched off at once; `switch` turns it back on; a make at a place off the session's path
// is `elsewhere`; at an ancestor below the session's own, `overridden`; in a quiet session, `not-yet`; across a reload
// of the tools plugin, from the successor's give, made once. On stubbed session objects, the faults mid-call: a path
// that can't be read fails the call before anything is written; after the write the call answers the committed id
// (a lost link: `not-yet`); a cancelled call leaves no waiter and makes once.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	type Contract,
	BACKGROUND_CONTEXT as context,
	type Host,
	Locate,
	type P4Principal,
	type Party,
	Plain,
	type Presence,
	type Reference,
	sessionOf,
	ThingsList,
	type WorkspaceId,
	withAbortSignal,
} from "@earendil-works/p4/v1";
import { makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import {
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	type SessionObjects,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../../things/contract.server.ts";
import { CODING_TOOLS_TOOLS } from "../agent-tools.ts";
import { CodingToolsKind } from "../contract.ts";

/** The tools plugin's folder: its worker facet is the session's. */
const TOOLS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [TOOLS] }, context);
	store = await t.host.get(ThingsStore, {}, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The session's agents as a party. */
const agents = (): Party => ({ kind: "agent", session: sessionOf(h.workspace) });

/** Runs `code` as a script of the agents' next turn: its value parsed, or its error's line. */
async function script(code: string): Promise<unknown> {
	h.respond([
		fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
		fauxAssistantMessage([fauxText("ok")]),
	]);
	assert.equal((await h.ask("go", context)).status, "done");
	const { isError, text } = h
		.results()
		.filter(({ tool }) => tool === "codemode")
		.at(-1)!;
	if (isError) return { error: text.slice(text.indexOf("Error:"), text.indexOf("\n", text.indexOf("Error:"))) };
	return JSON.parse(text.slice(text.indexOf(text.includes("[") && text.indexOf("[") < text.indexOf("{") ? "[" : "{")));
}

/** The direct coding tools the agent is offered now, sorted. */
async function offered(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.tools
		.map(({ name }) => name)
		.filter((name) => ["read", "write", "edit", "bash"].includes(name))
		.sort();
}

describe("the coding tools' tools", () => {
	it("let a session's own agents read the coding tools in effect, never switch or make them", async () => {
		const [pis] = (await script(
			'return (await tools.p4__things__workspace__things({ kind: "p4__tools__coding" })).filter((r) => r.inEffect);',
		)) as { thing: string }[];
		assert.ok(pis !== undefined);
		assert.deepEqual(await script(`return await tools.p4__tools__coding__read({ codingTools: "${pis.thing}" });`), {
			disabled: [],
		});
		assert.deepEqual(
			[
				await script(
					`return await tools.p4__tools__coding__switch({ codingTools: "${pis.thing}", tool: "bash", on: false });`,
				),
				await script('return await tools.p4__tools__coding__make({ disabled: ["bash"] });'),
			],
			[
				{ error: `Error: you may read ${pis.thing} but not edit it (ask a person for a role there)` },
				{
					error: `Error: you may not make p4__tools__coding in ${h.workspace}: making it needs Admin there (agents); if one lives there already, edit it (p4__things__workspace__things)`,
				},
			],
		);
	});

	it("make their own as Admins: in effect at once without the tool switched off, switched back on; elsewhere off the path", async () => {
		await store.setRole({ workspace: h.workspace, party: agents(), role: "admin", source: by, by }, context);
		const made = (await script('return await tools.p4__tools__coding__make({ disabled: ["bash"] });')) as {
			codingTools: string;
			applies: string;
		};
		assert.equal(made.applies, "in-effect");
		assert.deepEqual(await offered(), ["edit", "read", "write"]);
		assert.deepEqual(
			await script(
				`return await tools.p4__tools__coding__switch({ codingTools: "${made.codingTools}", tool: "bash", on: true });`,
			),
			{ disabled: [] },
		);
		await eventually(offered, (tools) => tools.includes("bash"));
		// Off the session's path: no wait.
		const off = await t.host.root(
			async (ctx) =>
				(await makeWorkspace(await ctx.get(Things, {}), Plain, { workspace: pi, name: "Off", input: {}, by }, ctx))
					.workspace,
			context,
		);
		await store.setRole({ workspace: off, party: agents(), role: "admin", source: by, by }, context);
		const elsewhere = (await script(`return await tools.p4__tools__coding__make({ workspace: "${off}" });`)) as {
			applies: string;
		};
		assert.equal(elsewhere.applies, "elsewhere");
	});

	it("open the coding tools the holding holds through its own hold: no new wire hold for the call", async () => {
		const [pis] = (await script(
			'return (await tools.p4__things__workspace__things({ kind: "p4__tools__coding" })).filter((r) => r.from === "above");',
		)) as { thing: string }[];
		const { max, after } = await holdsOf(CodingToolsKind.contract, pis!.thing, () =>
			script(`return await tools.p4__tools__coding__read({ codingTools: "${pis!.thing}" });`),
		);
		// The holding's one hold (Pi's coding tools come down to the session), shared by the call's reference.
		assert.deepEqual([max, after], [1, 1]);
	});

	it("say a make at an ancestor overridden by the session's own, and not yet one a quiet session hides", async () => {
		// Pi › P › Q › the session: the agents Admin of P and Q too.
		const p = await placeBelow(pi, "P");
		const q = await placeBelow(p, "Q");
		await store.moveWorkspace({ parent: pi, workspace: h.workspace, to: q }, context);
		for (const at of [p, q])
			await store.setRole({ workspace: at, party: agents(), role: "admin", source: by, by }, context);
		// The session's own coding tools (made above) are nearer than P's.
		const overridden = (await script(`return await tools.p4__tools__coding__make({ workspace: "${p}" });`)) as {
			applies: string;
		};
		assert.equal(overridden.applies, "overridden");
		// A quiet session: nothing from above shows, Q's never given (the harness's bound passes).
		await store.setDefaults({ workspace: h.workspace, showsThings: false }, context);
		const notYet = (await script(`return await tools.p4__tools__coding__make({ workspace: "${q}" });`)) as {
			applies: string;
		};
		assert.equal(notYet.applies, "not-yet");
	});

	it("answer a make across a reload of the tools plugin from the successor's give, made once", async () => {
		// The session shows things again; its own coding tools removed, so a new one there is the nearest.
		await store.setDefaults({ workspace: h.workspace, showsThings: true }, context);
		const own = (await script(
			'return (await tools.p4__things__workspace__things({ kind: "p4__tools__coding" })).filter((r) => r.from === "here");',
		)) as { thing: string }[];
		for (const { thing } of own) await store.remove({ workspace: h.workspace, thing: thing as never }, context);
		const made = script('return await tools.p4__tools__coding__make({ disabled: ["edit"] });');
		await h.reload(context);
		assert.equal(((await made) as { applies: string }).applies, "in-effect");
		const here = (await script(
			'return (await tools.p4__things__workspace__things({ kind: "p4__tools__coding" })).filter((r) => r.from === "here");',
		)) as unknown[];
		assert.equal(here.length, 1, "made once");
	});
});

/** A plain workspace right below `parent`, made by the machine's owner. */
const placeBelow = (parent: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Plain, { workspace: parent, name, input: {}, by }, ctx))
				.workspace,
		context,
	);

/**
 * The session's worker's wire holds of `Type` for thing `thing` on the server while `during` runs (the most seen at
 * once) and after it: the server's references of `Type`, one entry per hold a host shares (Chord's `references`).
 */
async function holdsOf(Type: Contract, thing: string, during: () => Promise<unknown>) {
	const refs = t.host.references(Type);
	const count = (entries: readonly Presence[]) =>
		entries.filter(
			({ params, principal }) =>
				(params as { readonly thing?: string }).thing === thing &&
				(principal as P4Principal | undefined)?.kind === "worker",
		).length;
	const watch = await refs.watch(context);
	let max = count(watch.value);
	watch.start(async (call) => {
		if (call.kind === "value") max = Math.max(max, count(call.value));
	});
	await during();
	await watch.stop();
	return { max, after: count(refs.value) };
}

/**
 * The make on stubbed session objects (no server): a call scope whose `get` answers the things list (none in effect),
 * the session's path (`path`: its ids, or a failure) and refuses anything else; `here` offering the kind and counting
 * its makes; `given` as each case answers it.
 */
function stubbed(path: readonly string[] | Error, given: SessionObjects["given"]) {
	const made: string[] = [];
	const session = "s1" as WorkspaceId;
	const ctx = {
		principal: { kind: "worker", session },
		get: async (Type: Contract) => {
			if (Type.name === ThingsList.name)
				return { list: { watch: async () => ({ value: { rows: [] }, stop: async () => {} }) } };
			if (Type.name === Locate.name) {
				if (path instanceof Error) throw path;
				return { located: { value: { kind: "ready", path: path.map((workspace) => ({ workspace })) } } };
			}
			throw new Error(`no ${Type.name} here`);
		},
	};
	const here = {
		info: { value: { workspace: session } },
		makes: { value: [CodingToolsKind.name] },
		makeThing: async () => {
			made.push("c1");
			return { thing: "c1" };
		},
	};
	// The stand-ins answer only what the make reads of them.
	const objects = { here, agent: undefined, given } as unknown as SessionObjects;
	const make = CODING_TOOLS_TOOLS.tools(objects).find(({ name }) => name === "make")!;
	const host = { root: (fn: (scope: unknown) => Promise<unknown>) => fn(ctx) } as unknown as Host<P4Principal>;
	const run = (scope: Context) =>
		make.execute({ disabled: ["bash"] } as never, {} as never, withChordHost(host, scope));
	return { made, run };
}

describe("the coding tools make's faults mid-call", () => {
	it("fails a call whose session's path can't be read before anything is written", async () => {
		const { made, run } = stubbed(new Error("the link is down"), async () => "last");
		await assert.rejects(run(context), /the link is down/);
		assert.deepEqual(made, []);
	});

	it("answers the committed id after the write, never a failure: a link lost before the give is `not-yet`", async () => {
		// The harness's `given` never rejects: a lost link (the holding withdrawn) answers `not-given` at its bound.
		const { made, run } = stubbed(["pi", "s1"], async () => "not-given");
		const { structuredOutput } = (await run(context)) as { structuredOutput: unknown };
		assert.deepEqual([structuredOutput, made], [{ codingTools: "c1", applies: "not-yet" }, ["c1"]]);
	});

	it("leaves no waiter behind a cancelled call, and makes once", async () => {
		const stop = new AbortController();
		let waiting = 0;
		const given: SessionObjects["given"] = (_kind, _thing, scope) =>
			new Promise((resolve) => {
				waiting++;
				// The harness's wait ends with its context: `not-given`.
				scope.abortSignal!.addEventListener("abort", () => {
					waiting--;
					resolve("not-given");
				});
				stop.abort();
			});
		const { made, run } = stubbed(["pi", "s1"], given);
		await run(withAbortSignal(stop.signal, context)).catch(() => undefined);
		assert.deepEqual([waiting, made], [0, ["c1"]]);
	});
});
