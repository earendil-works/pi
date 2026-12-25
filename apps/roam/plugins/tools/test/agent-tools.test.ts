// The coding tools kind's tools for the agents (`agent-tools.ts`), run by a real session's agents on a faux model
// (`testHarness`, with the tools plugin's worker facet). Each case starts from the same place (`fresh`): the session
// right below Pi, showing things, without coding tools of its own, its agents at the role the case names there. A
// session's own agents (Editor of their session) read the coding tools in effect (Pi's seeded ones) but may neither
// switch them nor make their own (both need Admin for agents), each refused with its fix. Agents Admin of their
// session make their own there: `in-effect`, and the agent's tools lack the one switched off at once; `switch` turns
// it back on; four switches of one script at once all hold (each flips one, in the store's commit); a make at a place
// off the session's path is `elsewhere`, and starts from what is in effect there (a list left out keeps the inherited
// one, a list given replaces it); at an ancestor below the session's own, `overridden`; in a quiet session, `not-yet`;
// an Admin switching `manage` off in its own loses the kind's own tools (a call of one refused), the coding tools
// themselves kept, and gets them back once a person switches it on;
// the ones from above hidden in the session (P's over Pi's), no coding tools and every row hidden, none in effect, Pi's
// shown by its own switch applying alone, P's shown again in effect;
// a reload of the tools plugin started with a make leaves it whole, made once. On stubbed session objects, the faults
// mid-call: a path that can't be read, or that denies, fails the call before anything is written; after the write the
// call answers the committed id, each answer of the harness's give (the successor's after a reload: the harness's own
// rows) mapped to where it applies (a lost link: `not-yet`); the wait for the give runs on the call's own signal after
// its one make, and a Stop ends it.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	type Contract,
	BACKGROUND_CONTEXT as context,
	type Host,
	Locate,
	type Party,
	type PiRoamPrincipal,
	type Presence,
	type Role,
	sessionOf,
	type ThingId,
	ThingsList,
	type WorkspaceId,
	withAbortSignal,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { CodemodeKind } from "@earendil-works/pi-roam/v1/harness";
import { makeThing, makeWorkspace, Things } from "@earendil-works/pi-roam/v1/server";
import {
	owner as machineOwner,
	Place,
	TEST_MODEL_PROVIDER,
	TEST_PLACES,
	type TestHarness,
	type TestServer,
	type TestThings,
	testHarness,
	testServer,
	thingsStore,
} from "@earendil-works/pi-roam/v1/testing";
import { fauxAssistantMessage, fauxText, fauxToolCall, withChordHost } from "@earendil-works/pi-roam/v1/worker";
import type { GivenAnswer, SessionObjects } from "@earendil-works/pi-roam/v1/worker/harness";
import { eventually } from "../../../test/until.ts";
import { AGENT_TOOLS } from "../agent-tools.ts";
import { type CodingToolsId, CodingToolsKind, DEFAULT_MAX_BYTES, DEFAULT_MAX_LINES } from "../contract.ts";

/** The tools plugin's folder: its worker facet is the session's. */
const TOOLS = fileURLToPath(new URL("../", import.meta.url));

let t: TestServer;
let h: TestHarness;
let store: TestThings;
let pi: WorkspaceId;
let by: { readonly kind: "person"; readonly person: Awaited<ReturnType<typeof machineOwner>>["person"] };

before(async () => {
	t = await testServer({ plugins: [TEST_PLACES, TEST_MODEL_PROVIDER] }, context);
	by = { kind: "person", person: (await machineOwner(t, context)).person };
	h = await testHarness(t, { plugins: [TOOLS] }, context);
	store = await thingsStore(t.host, context);
	pi = await t.host.root(async (ctx) => (await ctx.get(Things, {})).pi({}, ctx), context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		await t?.close(context);
	}
});

/** The values a coding tools thing nobody configured reads: Durable's limits. */
const LIMITS = { maxLines: DEFAULT_MAX_LINES, maxBytes: DEFAULT_MAX_BYTES };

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

/** The coding tools kind's own tools the agent is offered now, sorted. */
async function managing(): Promise<string[]> {
	const harness = await h.harness(context);
	const agent = await (await harness.durable.root(context)).agent(context);
	return agent.callable
		.map(({ name }) => name)
		.filter((name) => name.startsWith("pi__tools__coding__"))
		.sort();
}

describe("the coding tools' tools", () => {
	it("let a session's own agents read the coding tools in effect, never switch or make them", async () => {
		await fresh("editor");
		const [pis] = (await script(
			'return (await tools.pi__things__workspace__things({ kind: "pi__tools__coding" })).filter((r) => r.inEffect);',
		)) as { thing: string }[];
		assert.ok(pis !== undefined);
		assert.deepEqual(await script(`return await tools.pi__tools__coding__config({ thing: "${pis.thing}" });`), {
			disabled: [],
			...LIMITS,
		});
		assert.deepEqual(
			[
				await script(
					`return await tools.pi__tools__coding__switch({
						thing: "${pis.thing}",
						tool: "bash",
						on: false,
					});`,
				),
				await script('return await tools.pi__tools__coding__make({ disabled: ["bash"] });'),
			],
			[
				{
					error: `Error: you may read ${pis.thing} but not edit it (pi__things__workspace__ask_elevation asks for Admin for your session or a place above it)`,
				},
				{
					error:
						`Error: you may not make pi__tools__coding in ${h.workspace}: making it needs Admin there ` +
						`(agents; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it); if one lives there already, change that one ` +
						"(pi__things__workspace__things lists it, its tools' namespace in `toolsIn`)",
				},
			],
		);
	});

	it("make their own as Admins: in effect at once, switched back on; elsewhere off the path", async () => {
		await fresh("admin");
		const made = (await script('return await tools.pi__tools__coding__make({ disabled: ["bash"] });')) as {
			thing: string;
			applies: string;
		};
		assert.equal(made.applies, "in-effect");
		assert.deepEqual(await offered(), ["edit", "read", "write"]);
		assert.deepEqual(
			await script(
				`return await tools.pi__tools__coding__switch({
					thing: "${made.thing}",
					tool: "bash",
					on: true,
				});`,
			),
			{ disabled: [] },
		);
		await eventually(offered, (tools) => tools.includes("bash"));
		// Off the session's path: no wait.
		const off = await placeBelow(pi, "Off");
		await store.setRole({ workspace: off, party: agents(), role: "admin", source: by, by }, context);
		const elsewhere = (await script(`return await tools.pi__tools__coding__make({ workspace: "${off}" });`)) as {
			applies: string;
		};
		assert.equal(elsewhere.applies, "elsewhere");
	});

	it("lack the kind's own tools while `manage` is off, and refuse a call of them; back once a person switches it on", async () => {
		await fresh("admin");
		const all = [
			"pi__tools__coding__config",
			"pi__tools__coding__configure",
			"pi__tools__coding__make",
			"pi__tools__coding__switch",
		];
		assert.deepEqual(await managing(), all);
		const { thing: codingTools } = (await script("return await tools.pi__tools__coding__make({});")) as {
			thing: CodingToolsId;
		};
		assert.deepEqual(
			await script(
				`return await tools.pi__tools__coding__switch({ thing: "${codingTools}", tool: "manage", on: false });`,
			),
			{ disabled: ["manage"] },
		);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 0), []);
		assert.deepEqual(await offered(), ["bash", "edit", "read", "write"], "the coding tools themselves kept");
		const refused = await script(`return await tools.pi__tools__coding__config({ thing: "${codingTools}" });`);
		assert.ok(typeof refused === "object" && refused !== null && "error" in refused, JSON.stringify(refused));
		const owner = await t.client(await machineOwner(t, context), context);
		await owner.root(async (ctx) => {
			const edit = withTicks(
				await ctx.get(CodingToolsKind.contract, { workspace: h.workspace, thing: codingTools }),
				"edit",
			);
			assert.ok(edit !== undefined, "the owner switches them");
			await edit.switchTool({ tool: "manage", on: true }, ctx);
		}, context);
		assert.deepEqual(await eventually(managing, (tools) => tools.length === 4), all);
	});

	it("keep all four switches of one script at once: each flips only its own", async () => {
		await fresh("editor");
		const off = await placeBelow(pi, "Four switches");
		await store.setRole({ workspace: off, party: agents(), role: "admin", source: by, by }, context);
		const read = await script(`
			const { thing } = await tools.pi__tools__coding__make({ workspace: "${off}" });
			await Promise.all(
				["read", "write", "edit", "bash"].map((tool) =>
					tools.pi__tools__coding__switch({ thing, tool, on: false }),
				),
			);
			return await tools.pi__tools__coding__config({ thing });
		`);
		assert.deepEqual(read, { disabled: ["read", "write", "edit", "bash"], ...LIMITS });
	});

	it("start a make from those in effect where it is made: a list left out kept, one given replacing it", async () => {
		await fresh("editor");
		// P's own coding tools switch two off; the agents Admin of two places below it.
		const p = await placeBelow(pi, "P");
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					CodingToolsKind,
					{ workspace: p, name: "P's", input: { disabled: ["edit", "bash"] }, by },
					ctx,
				),
			context,
		);
		const [kept, given] = [await placeBelow(p, "Kept"), await placeBelow(p, "Given")];
		for (const at of [kept, given])
			await store.setRole({ workspace: at, party: agents(), role: "admin", source: by, by }, context);
		const read = await script(`
			const a = await tools.pi__tools__coding__make({ workspace: "${kept}" });
			const b = await tools.pi__tools__coding__make({ workspace: "${given}", disabled: ["read"] });
			return {
				kept: await tools.pi__tools__coding__config({ thing: a.thing }),
				given: await tools.pi__tools__coding__config({ thing: b.thing }),
			};
		`);
		assert.deepEqual(read, {
			kept: { disabled: ["edit", "bash"], ...LIMITS },
			given: { disabled: ["read"], ...LIMITS },
		});
	});

	it("open the coding tools the holding holds through its own hold: no new wire hold for the call", async () => {
		await fresh("editor");
		const [pis] = (await script(
			'return (await tools.pi__things__workspace__things({ kind: "pi__tools__coding" })).filter((r) => r.from === ' +
				'"above");',
		)) as { thing: string }[];
		let read: unknown;
		const { max, after } = await holdsOf(CodingToolsKind.contract, pis!.thing, async () => {
			read = await script(`return await tools.pi__tools__coding__config({ thing: "${pis!.thing}" });`);
		});
		// The read answered; the holding's one hold (Pi's coding tools come down to the session), shared by its
		// reference.
		assert.deepEqual([read, max, after], [{ disabled: [], ...LIMITS }, 1, 1]);
	});

	/** The session's own coding tools, the session moved below Pi › P › Q, its agents Admin of P and Q. */
	async function ownBelowAncestors(): Promise<{ readonly p: WorkspaceId; readonly q: WorkspaceId }> {
		await fresh("editor");
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					CodingToolsKind,
					{ workspace: h.workspace, name: "Own", input: { disabled: [] }, by },
					ctx,
				),
			context,
		);
		const p = await placeBelow(pi, "P");
		const q = await placeBelow(p, "Q");
		await store.moveWorkspace({ parent: pi, workspace: h.workspace, to: q }, context);
		for (const at of [p, q])
			await store.setRole({ workspace: at, party: agents(), role: "admin", source: by, by }, context);
		return { p, q };
	}

	it("say a make at an ancestor overridden by the session's own", async () => {
		const { p } = await ownBelowAncestors();
		// The session's own coding tools are nearer than P's.
		const overridden = (await script(`return await tools.pi__tools__coding__make({ workspace: "${p}" });`)) as {
			applies: string;
		};
		assert.equal(overridden.applies, "overridden");
	});

	// Waits out the harness's bound on a give (10 s): a slow case, every gate runs it in a lane of its own.
	it("say not yet for a make a quiet session hides: never given, past the harness's bound (slow)", async () => {
		const { q } = await ownBelowAncestors();
		// The session's own code mode: Pi's doesn't show in a quiet session, and the make is a script's.
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					CodemodeKind,
					{ workspace: h.workspace, name: "Own code mode", input: {}, by },
					ctx,
				),
			context,
		);
		// A quiet session: nothing from above shows, Q's never given (the harness's bound passes).
		await store.setDefaults({ workspace: h.workspace, showsThings: false }, context);
		const notYet = (await script(`return await tools.pi__tools__coding__make({ workspace: "${q}" });`)) as {
			applies: string;
		};
		assert.equal(notYet.applies, "not-yet");
	});

	// Mario, 2026-12-08 (things-decisions 235): hiding one from above means none of the kind applies there, no fallback.
	it("give no coding tools where the ones from above are hidden: no fallback to Pi's; Show brings one back", async () => {
		await fresh("admin");
		// Pi › P › the session: P's own coding tools over Pi's, all on.
		const p = await placeBelow(pi, "Hidden tools");
		const ps = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						CodingToolsKind,
						{ workspace: p, name: "P's", input: { disabled: [] }, by },
						ctx,
					)
				).thing,
			context,
		);
		await store.moveWorkspace({ parent: pi, workspace: h.workspace, to: p }, context);
		const marks = async () =>
			(
				(await script('return await tools.pi__things__workspace__things({ kind: "pi__tools__coding" });')) as {
					thing: string;
					hidden?: true;
					inEffect?: boolean;
				}[]
			).map(
				(row) =>
					`${row.thing === ps ? "P" : "Pi"}${row.hidden ? " hidden" : ""}${row.inEffect ? " in effect" : ""}`,
			);
		const switched = (thing: ThingId, shown: boolean | undefined) =>
			store.setSwitch(
				{ workspace: h.workspace, item: { kind: "thing", thing }, ...(shown === undefined ? {} : { shown }) },
				context,
			);
		const pis = await seededTools();
		try {
			assert.deepEqual(await marks(), ["Pi", "P in effect"]);
			assert.deepEqual(await offered(), ["bash", "edit", "read", "write"]);
			// P's hidden in the session: Pi's doesn't come back, both read hidden, none in effect, no coding tools.
			await switched(ps, false);
			await eventually(offered, (tools) => tools.length === 0);
			assert.deepEqual(await marks(), ["Pi hidden", "P hidden"]);
			// Pi's shown by its own switch: it applies, P's stays hidden.
			await switched(pis, true);
			await eventually(offered, (tools) => tools.length === 4);
			assert.deepEqual(await marks(), ["Pi in effect", "P hidden"]);
			// P's shown again: back as before, P's in effect.
			await switched(ps, true);
			await eventually(
				async () => marks(),
				(rows) => rows.join() === "Pi,P in effect",
			);
		} finally {
			await switched(ps, undefined);
			await switched(pis, undefined);
		}
	});

	it("keep a make whole across a reload of the tools plugin started with it: in effect, made once", async () => {
		await fresh("admin");
		const made = script('return await tools.pi__tools__coding__make({ disabled: ["edit"] });');
		await h.reload(context);
		assert.equal(((await made) as { applies: string }).applies, "in-effect");
		assert.equal((await ownCodingTools()).length, 1, "made once");
	});
});

/**
 * Each case's starting point: the session right below Pi, showing things, its agents at `role` there, without coding
 * tools of its own (Pi's seeded ones in effect).
 */
async function fresh(role: Role) {
	const { parent } = (await store.workspace(h.workspace, context))!;
	if (parent !== pi) await store.moveWorkspace({ parent, workspace: h.workspace, to: pi }, context);
	await store.setDefaults({ workspace: h.workspace, showsThings: true }, context);
	await store.setRole({ workspace: h.workspace, party: agents(), role, source: by, by }, context);
	for (const thing of await ownCodingTools()) await store.remove({ workspace: h.workspace, thing }, context);
}

/** Pi's seeded coding tools, read as the server. */
const seededTools = () =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: pi, kind: CodingToolsKind.name, from: "here" });
		// The list is sent only while followed: one look, then let go.
		const listed = await things.list.watch(ctx);
		const [row] = listed.value.rows;
		await listed.stop();
		return row!.thing;
	}, context);

/** The coding tools living in the session, read as the server. */
const ownCodingTools = () =>
	t.host.root(async (ctx) => {
		const things = await ctx.get(ThingsList, { workspace: h.workspace, kind: CodingToolsKind.name, from: "" });
		// The list is sent only while followed: one look, then let go.
		const listed = await things.list.watch(ctx);
		const rows = listed.value.rows.filter((row) => row.from === null).map((row) => row.thing);
		await listed.stop();
		return rows;
	}, context);

/** A workspace right below `parent`, made by the machine's owner. */
const placeBelow = (parent: WorkspaceId, name: string) =>
	t.host.root(
		async (ctx) =>
			(await makeWorkspace(await ctx.get(Things, {}), Place, { workspace: parent, name, input: {}, by }, ctx))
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
				(principal as PiRoamPrincipal | undefined)?.kind === "worker",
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

/** What the coding tools in effect in `stubbed`'s session give with Read. */
const IN_EFFECT = { disabled: { value: [] }, maxLines: { value: 2000 }, maxBytes: { value: 50_000 } };

/**
 * The make on stubbed session objects (no server): a call scope whose `get` answers the things list (one in effect,
 * from above, nothing off),
 * the session's path (`path`: its ids, a denial, or a failure) and refuses anything else, by the contract alone (its
 * params are not checked: the cases are about order, not about which workspace is read); `here` offering the kind and
 * counting its makes; `given` as each case answers it.
 */
function stubbed(path: readonly string[] | "denied" | Error, given: SessionObjects["given"]) {
	const made: string[] = [];
	const session = "s1" as WorkspaceId;
	const ctx = {
		principal: { kind: "worker", session },
		get: async (Type: Contract) => {
			if (Type.name === ThingsList.name)
				return {
					list: {
						watch: async () => ({ value: { rows: [{ thing: "c0", hidden: false }] }, stop: async () => {} }),
					},
				};
			if (Type.name === CodingToolsKind.name) return { granted: new Set(["read"]), ...IN_EFFECT };
			if (Type.name === Locate.name) {
				if (path instanceof Error) throw path;
				if (path === "denied") return { located: { value: { kind: "denied" } } };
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
	const make = AGENT_TOOLS.tools(objects).find(({ name }) => name === "make")!;
	const host = { root: (fn: (scope: unknown) => Promise<unknown>) => fn(ctx) } as unknown as Host<PiRoamPrincipal>;
	const run = (scope: Context) =>
		make.execute({ disabled: ["bash"] } as never, {} as never, withChordHost(host, scope));
	return { made, run };
}

describe("the coding tools make's faults mid-call", () => {
	it("fails a call whose session's path can't be read, or denies, before anything is written", async () => {
		const failed = stubbed(new Error("the link is down"), async () => "last");
		await assert.rejects(failed.run(context), /the link is down/);
		const denied = stubbed("denied", async () => "last");
		await assert.rejects(
			denied.run(context),
			/s1 is no place you have a role in \(pi__things__workspace__workspaces lists them; pi__things__workspace__ask_elevation asks for Admin for your session or a place above it\)/,
		);
		assert.deepEqual([failed.made, denied.made], [[], []]);
	});

	it("answers the committed id after the write, never a failure: each answer of the give mapped", async () => {
		// The harness's `given` never rejects; after a reload of the tools plugin it is the successor part's give that
		// answers (the harness's rows): the tool maps whichever it gets. A lost link (the holding withdrawn) answers
		// `not-given` at its bound.
		const answers: Record<GivenAnswer, string> = {
			last: "in-effect",
			"not-last": "overridden",
			"not-given": "not-yet",
		};
		for (const [answer, applies] of Object.entries(answers)) {
			const { made, run } = stubbed(["pi", "s1"], async () => answer as GivenAnswer);
			const { structuredOutput } = (await run(context)) as { structuredOutput: unknown };
			assert.deepEqual([structuredOutput, made], [{ thing: "c1", applies }, ["c1"]], answer);
		}
	});

	// This case pins the tool's own part: it waits on the call's signal, after its one make, and answers the committed
	// id when the wait ends. Around it:
	// - the harness's `given` answers `not-given` when its context ends: harness/test/agent-parts.test.ts "answers
	//   not-given at the bound, on a withdrawal and at its context's end";
	// - Durable ends a generation's run aborted with a tool that rejects on its signal (`aborted(signal)`):
	//   harness-view-run.test.ts "ends a call that never runs through its own task, and a tool aborted with its
	//   generation". That a tool resolving after the abort (this make's `not-yet`) ends the run aborted too is not
	//   pinned there.
	it("waits for the give on the call's own signal after its one make; a Stop ends that wait", async () => {
		const stop = new AbortController();
		const entered: { thing: string; made: string[]; signal: AbortSignal | undefined }[] = [];
		let ended = false;
		const stub = stubbed(["pi", "s1"], (_kind, thing, scope) => {
			entered.push({ thing, made: [...stub.made], signal: scope.abortSignal });
			return new Promise((resolve) => {
				scope.abortSignal!.addEventListener(
					"abort",
					() => {
						ended = true;
						resolve("not-given");
					},
					{ once: true },
				);
				stop.abort();
			});
		});
		const { structuredOutput } = (await stub.run(withAbortSignal(stop.signal, context))) as {
			structuredOutput: unknown;
		};
		assert.deepEqual(entered, [{ thing: "c1", made: ["c1"], signal: stop.signal }]);
		assert.deepEqual(
			[stop.signal.aborted, ended, stub.made, structuredOutput],
			[true, true, ["c1"], { thing: "c1", applies: "not-yet" }],
		);
	});
});
