// The things plugin's extension for the agents (`agent-tools.ts`). The override marks from a things list's order (the
// nearest not hidden in effect over the one before it, a hidden row never in effect, none in a place with none shown);
// each row's `toolsIn`, the kind's namespace, else its interface's, else none (absent from the row); the namespaces a
// conversation can call (a namespace whose tools none may call is none); what may be made in the session (the kinds
// `makes` offers with a make tool, sorted, none until live); the inert places on the agents' paths (once each, no
// siblings or children, from `under`, never a place with a role); `workspaces`' order by path, a parent before its
// children though their ids sort otherwise; the `where` line (a plain parent, a project's word, right below Pi, then
// what may be made), silent on a cold worker until the session's path has come. Through a real session's worker (with
// the notes plugin) on a faux model: `things` lists what is in the session and comes down to it with what the agents
// may do, where each lives, named, and the namespace acting on it from the conversation's own; `kind` takes a row's
// kind or an interface's (every machine) and refuses a name of none with its fix; a place without a role is refused
// alike whether it exists or not, and so is one whose path denies after the list; a move between the list and the path
// fails the call with "try again", never a home without its name; on a cold worker each call takes each list once (the
// session's path shared with `where`) and follows nothing after it. Every field of both answers and parameters carries
// a description in its schema. `workspaces` lists the session and Pi above it, inert, filters by a workspace kind
// (then no inert row) and refuses another kind with its fix, and without a `kind` reads only the places; every kind
// the agents read (rows, places, the `where` sentence, a refusal) is in agent form, each acting namespace one `api()`
// shows tools of; the session's `Workspace` costs the worker no hold beyond the holding's; the `where` section follows
// a move of the session and a rename of its parent.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	agentTool,
	type Context,
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	type KindName,
	kindOfAgent,
	Locate,
	NotesKind,
	type P4Principal,
	PI_WORKSPACE,
	Plain,
	type Presence,
	type Reference,
	RolePlaces,
	type Schema,
	SessionDefaultsKind,
	sessionOf,
	type ThingId,
	type ThingListRow,
	ThingsList,
	type Watchable,
	Workspace,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { makeThing, makeWorkspace, Things } from "@earendil-works/p4/v1/server";
import {
	owner as machineOwner,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import {
	type Agent,
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	HarnessPlugins,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import { FIRST_DEFAULTS } from "../../sessions/contract.ts";
import {
	byPath,
	makeableHere,
	marked,
	type PlaceRow,
	type RowFacts,
	toolNamespaces,
	toolsIn,
	whereText,
	withInert,
} from "../agent-tools.ts";
import { ThingsStore } from "../contract.server.ts";
import type { RolePlaceRow } from "../lists.ts";
import type { PathRow } from "../locate.ts";
import { thingsPlugin } from "../plugin.ts";
import thingsWorker from "../worker.ts";
import { workerBase } from "./worker-base.ts";

/** The notes plugin: an acting kind with tools, its make offered in the session. */
const NOTES = fileURLToPath(new URL("../../notes/", import.meta.url));

const id = (text: string) => text as WorkspaceId;
const thing = (text: string) => text as ThingId;

/** A things list's row of kind `kind` at `from` (`null`: here), hidden or not. */
const row = (name: string, kind: string, from: string | null, hidden = false): ThingListRow => ({
	thing: thing(name),
	kind: kind as KindName,
	implements: "" as KindName,
	name,
	view: null,
	from: from === null ? null : id(from),
	level: 0,
	hidden,
	available: true,
	letIn: true,
	fixed: false,
	shares: false,
	ticks: ["read"],
});

/** What `marked` reads besides the rows: the defaults kind overriding, each home named by its id, no tools. */
const facts: RowFacts = {
	overrides: (r) => r.kind === "p4.sessions.defaults",
	home: (workspace) => ({ workspace, name: workspace }),
	toolsIn: () => undefined,
};

/** The override marks `marked` gives `rows`, as `thing:inEffect>overrides`. */
const marks = (rows: readonly ThingListRow[]) =>
	marked(rows, id("s1"), facts).map(
		(r) => `${r.thing}:${r.inEffect ?? "-"}>${r.overrides ?? ""}${r.hidden ? " hidden" : ""}`,
	);

describe("things' rows", () => {
	it("mark the nearest shown override thing in effect over the one before it; others not, hidden never", () => {
		const D = "p4.sessions.defaults";
		assert.deepEqual(
			marks([row("pi", D, "pi"), row("note", "p4.notes.notes", "w1"), row("ws", D, "w1"), row("s1", D, null)]),
			["pi:false>", "note:->", "ws:false>", "s1:true>ws"],
		);
		// A quiet place with Pi's shown again, the webshop's hidden: Pi's applies.
		assert.deepEqual(marks([row("pi", D, "pi"), row("ws", D, "w1", true)]), ["pi:true>", "ws:false> hidden"]);
		// None shown: none in effect.
		assert.deepEqual(marks([row("ws", D, "w1", true)]), ["ws:false> hidden"]);
	});

	it("carry the kind's agent form, where they come from, their home and the agents' ticks", () => {
		const [here] = marked([row("n", "p4.notes.notes", null)], id("s1"), {
			...facts,
			overrides: () => false,
			home: (workspace) => ({ workspace, name: "Fix deploy" }),
		});
		assert.deepEqual(here, {
			thing: "n",
			name: "n",
			kind: "p4__notes__notes",
			from: "here",
			home: { workspace: "s1", name: "Fix deploy" },
			may: ["read"],
		});
	});

	it("name the namespace whose tools act on each: the kind's, else its interface's, else none", () => {
		const namespaces = new Set(["p4__notes__notes", "p4__providers__model_provider", "p4__things__workspace"]);
		const implementing = (name: string, kind: string, implemented: string) => ({
			...row(name, kind, "pi"),
			implements: implemented as KindName,
		});
		const rows = [
			row("notebook", "p4.notes.notes", null),
			implementing("anthropic", "p4.providers.anthropic", "p4.providers.model-provider"),
			implementing("device", "p4.environments.this-device", "p4.environments.machine"),
			row("agent", "p4.sessions.agent", null),
		];
		assert.deepEqual(
			marked(rows, id("s1"), { ...facts, toolsIn: (r) => toolsIn(r, namespaces) }).map((r) => [r.thing, r.toolsIn]),
			[
				["notebook", "p4__notes__notes"],
				["anthropic", "p4__providers__model_provider"],
				["device", undefined],
				["agent", undefined],
			],
		);
		// No `toolsIn` field at all on a row without tools (absent, never `undefined` in the JSON).
		assert.equal("toolsIn" in marked([rows[3]!], id("s1"), facts)[0]!, false);
	});
});

describe("what the agents' conversation can call", () => {
	/** A tool named `name` as an agent resolves it (only its name is read). */
	const tool = (name: string) => ({ name }) as never;
	it("is each namespace with a callable tool; a namespace whose tools nobody may call is none", () => {
		const agent = {
			extensions: [
				{
					name: "notes",
					namespace: { name: "p4__notes__notes", description: "" },
					tools: [tool("p4__notes__notes__add")],
				},
				{
					name: "machines",
					namespace: { name: "p4__environments__machine", description: "" },
					tools: [tool("hidden")],
				},
				{ name: "plain", tools: [tool("bash")] },
			],
			callable: [tool("p4__notes__notes__add"), tool("bash")],
		} as unknown as Agent;
		assert.deepEqual([...toolNamespaces(agent)], ["p4__notes__notes"]);
	});

	it("names what may be made in the session: the kinds `makes` offers with a make tool, sorted; none until live", () => {
		const agent = {
			callable: [tool("p4__notes__notes__make"), tool("p4__tools__coding__make"), tool("p4__notes__notes__add")],
		} as unknown as Agent;
		const here = (kind: string, makes: readonly string[] | undefined) =>
			({ state: { value: { kind } }, makes: makes === undefined ? undefined : { value: makes } }) as never;
		assert.deepEqual(
			[
				makeableHere(here("live", ["p4.tools.coding", "p4.notes.notes", "p4.prompt.agents-files"]), agent),
				makeableHere(here("live", undefined), agent),
				makeableHere(here("loading", ["p4.notes.notes"]), agent),
			],
			[["p4__notes__notes", "p4__tools__coding"], [], []],
		);
	});
});

describe("the inert places on the agents' paths", () => {
	const place = (ids: string[], role: RolePlaceRow["role"] = "editor"): RolePlaceRow => ({
		workspace: id(ids.at(-1)!),
		kind: "p4.things.plain" as KindName,
		name: ids.at(-1)!,
		role,
		path: ids.map((workspace) => ({ workspace: id(workspace), name: workspace })),
	});
	/** The step of `ids`' path down to `last`. */
	const pathTo = (ids: string[], last: string) =>
		ids.slice(0, ids.indexOf(last) + 1).map((workspace) => ({ workspace: id(workspace), name: workspace }));
	/** The inert row of `last` on the path `ids`. */
	const inert = (ids: string[], last: string): PlaceRow => ({
		workspace: id(last),
		name: last,
		inert: true,
		path: pathTo(ids, last),
	});
	/** A place row as `workspaces` answers it. */
	const placed = (ids: string[], role: RolePlaceRow["role"] = "editor"): PlaceRow => ({
		workspace: id(ids.at(-1)!),
		name: ids.at(-1)!,
		kind: "p4__things__plain",
		role,
		path: pathTo(ids, ids.at(-1)!),
	});

	it("names each place above the agents' places where they have none, once, on its path: no siblings, no children", () => {
		// The session right below Pi; a project W2 in Team, where the agents have no role.
		const session = ["pi", "s1"];
		const w2 = ["pi", "team", "w2"];
		assert.deepEqual(byPath(withInert([place(session), place(w2, "admin")], PI_WORKSPACE)), [
			inert(session, "pi"),
			placed(session),
			inert(w2, "team"),
			placed(w2, "admin"),
		]);
	});

	it("starts at `under`, inert itself when the agents have no role there; a place with a role is never inert", () => {
		const s2 = ["pi", "team", "w2", "s2"];
		const w2 = ["pi", "team", "w2"];
		assert.deepEqual(byPath(withInert([place(s2), place(w2, "viewer")], id("team"))), [
			inert(s2, "team"),
			placed(w2, "viewer"),
			placed(s2),
		]);
	});
});

describe("workspaces' order", () => {
	it("is by path: a parent before its children though their ids sort otherwise", () => {
		const place = (ids: string[]): RolePlaceRow => ({
			workspace: id(ids.at(-1)!),
			kind: "p4.things.plain" as KindName,
			name: ids.at(-1)!,
			role: "editor",
			path: ids.map((workspace) => ({ workspace: id(workspace), name: workspace })),
		});
		// By key: "a" (below "z") before "z"; by path: "z" first, then its child "a", then "y".
		const rows = [place(["pi", "z", "a"]), place(["pi", "z"]), place(["pi", "y"])];
		assert.deepEqual(
			byPath(rows).map(({ workspace }) => workspace),
			["y", "z", "a"],
		);
	});
});

describe("the where line", () => {
	const step = (workspace: string, kind: string, name: string): PathRow => ({
		workspace: id(workspace),
		kind: kind as KindName,
		name,
		present: true,
		opensWith: null,
	});
	const session = step("s1", "p4.sessions.session", "Fix deploy");
	const pi = step("pi", "p4.things.pi", "Pi");
	it("names the session and its parent by their kinds' words, a plain one a workspace, or right below Pi; then what may be made", () => {
		const where = (path: PathRow[], makeable: readonly string[] = []) =>
			whereText({ kind: "ready", placement: "workspace", path, row: path.at(-1)! }, makeable);
		assert.deepEqual(
			[
				where([pi, step("w1", "p4.coding.project", "webshop"), session]),
				where([pi, step("f1", "p4.things.plain", "Family"), session]),
				where([pi, session]),
				where([pi, session], ["p4__notes__notes", "p4__tools__coding"]),
				whereText({ kind: "denied" }, ["p4__notes__notes"]),
			],
			[
				'You are in session "Fix deploy" (s1), in project "webshop" (w1).',
				'You are in session "Fix deploy" (s1), in workspace "Family" (f1).',
				'You are in session "Fix deploy" (s1), right below Pi.',
				'You are in session "Fix deploy" (s1), right below Pi. Here you may make: p4__notes__notes, p4__tools__coding.',
				undefined,
			],
		);
	});
});

describe("the where section on a cold worker", () => {
	let host: Host<P4Principal> | undefined;

	after(async () => {
		await host?.close(context);
	});

	it("is silent until the session's path has come: no render error", async () => {
		// No server: the session's `Locate` never comes.
		const errors: unknown[] = [];
		host = createHost<P4Principal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
		const loaded = await host.load([...workerBase(() => host!), { name: "p4.things", facet: thingsWorker }], context);
		assert.deepEqual(loaded.failed, []);
		const extension = (await host.registry(HarnessPlugins, context)).value.get(thingsPlugin.id("agent"))!.value;
		const where = extension.sections!.find(({ key }) => key === "where")!;
		assert.deepEqual([await where.render({} as never, context), errors], [undefined, []]);
	});
});

describe("the extension in a session", () => {
	let t: TestServer;
	let h: TestHarness;
	let store: Reference<typeof ThingsStore>;
	let pi: WorkspaceId;
	let owner: Awaited<ReturnType<typeof machineOwner>>;

	before(async () => {
		t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
		owner = await machineOwner(t, context);
		h = await testHarness(t, { plugins: [NOTES] }, context);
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

	const by = () => ({ kind: "person", person: owner.person }) as const;

	/** The session's agents as a party. */
	const agents = () => ({ kind: "agent", session: sessionOf(h.workspace) }) as const;

	/** Runs `code` as a script of the agents' next turn; answers its result's text and whether it is an error. */
	async function script(code: string): Promise<{ readonly isError: boolean; readonly text: string }> {
		h.respond([
			fauxAssistantMessage([fauxToolCall("codemode", { code })], { stopReason: "toolUse" }),
			fauxAssistantMessage([fauxText("ok")]),
		]);
		assert.equal((await h.ask("go", context)).status, "done");
		return h
			.results()
			.filter(({ tool }) => tool === "codemode")
			.at(-1)!;
	}

	/** A script's value (its result's JSON), failing on an error. */
	function parsed({ isError, text }: { readonly isError: boolean; readonly text: string }): unknown {
		assert.equal(isError, false, text);
		return JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
	}

	/** A plain workspace right below `parent`, made by the machine's owner. */
	const plainBelow = (parent: WorkspaceId, name: string) =>
		t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Plain,
						{ workspace: parent, name, input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);

	/** The extension's tool `verb` as the session's worker has it. */
	async function extensionTool(verb: string) {
		const extension = (await h.host.registry(HarnessPlugins, context)).value.get(thingsPlugin.id("agent"))!.value;
		return extension.tools!.find(({ name }) => name === agentTool(Workspace.name, verb))!;
	}

	/**
	 * The extension's tool `verb` run on the session's worker as a call of the agents', each `get` of its call scope
	 * seen by `seen` first: what it answers (not `undefined`) stands in for the get's answer; else the reference got,
	 * passed through `got` (a counting stand-in, say).
	 */
	async function runTool(
		verb: string,
		args: object,
		seen: (Type: Contract) => unknown | Promise<unknown>,
		got: (Type: Contract, ref: object) => object = (_Type, ref) => ref,
	): Promise<unknown> {
		const tool = await extensionTool(verb);
		const host = {
			root: <T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>, scope: Context) =>
				h.host.root((ctx) => {
					const get = async (Type: Contract, params: object) =>
						(await seen(Type)) ?? got(Type, await ctx.get(Type as never, params as never));
					// The call scope as it is, its `get` seen first.
					return fn(new Proxy(ctx, { get: (target, key) => (key === "get" ? get : Reflect.get(target, key)) }));
				}, scope),
		};
		// The stand-in host answers only `root`, all `chord` reads of it; the call's agent, only what `things` reads.
		const api = { agent: async () => ({ extensions: [], callable: [] }) };
		return tool.execute(args as never, api as never, withChordHost(host as unknown as Host<P4Principal>, context));
	}

	it("lists what is in the session with what the agents may do, and where it lives, named", async () => {
		const notebook = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						NotesKind,
						{ workspace: h.workspace, name: "Plan", input: {}, by: by() },
						ctx,
					)
				).thing,
			context,
		);
		const { isError, text } = await script(
			'return await tools.p4__things__workspace__things({ kind: "p4__notes__notes" });',
		);
		assert.equal(isError, false, text);
		const rows = JSON.parse(text.slice(text.indexOf("["), text.lastIndexOf("]") + 1));
		assert.deepEqual(rows, [
			{
				thing: notebook,
				name: "Plan",
				kind: "p4__notes__notes",
				toolsIn: "p4__notes__notes",
				from: "here",
				home: { workspace: h.workspace, name: "Agent" },
				may: rows[0].may,
			},
		]);
		assert.ok(rows[0].may.includes("read") && rows[0].may.includes("write"), JSON.stringify(rows[0].may));
	});

	it("refuses a kind naming none with its fix, and a place without a role alike, existing or not", async () => {
		const other = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Plain,
						{ workspace: pi, name: "Other", input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		const kind = await script('return await tools.p4__things__workspace__things({ kind: "p4__nothing__here" });');
		assert.match(kind.text, /p4__nothing__here is no kind here: use a row's `kind`, or leave `kind` out/);
		const unseen = await script(`return await tools.p4__things__workspace__things({ workspace: "${other}" });`);
		const none = await script('return await tools.p4__things__workspace__things({ workspace: "nowhere" });');
		assert.match(unseen.text, /is no place you have a role in \(p4__things__workspace__workspaces lists them\)/);
		// The scripts' errors, without their wall times.
		const refusal = (text: string) => text.slice(text.indexOf("Error:"));
		assert.equal(refusal(unseen.text).replace(other, "<w>"), refusal(none.text).replace("nowhere", "<w>"));
	});

	it("reads each list once on a cold worker and follows nothing after the call", async () => {
		const holds = await Promise.all(
			[ThingsList, Locate, RolePlaces].map(async (Type) => {
				const refs = t.host.references(Type);
				const mine = (entries: readonly Presence[]) =>
					entries.filter(({ principal }) => (principal as P4Principal | undefined)?.kind === "worker").length;
				const watch = await refs.watch(context);
				// Each rise of the worker's holds is a hold made.
				const seen = { before: mine(watch.value), last: mine(watch.value), made: 0 };
				watch.start(async (call) => {
					if (call.kind !== "value") return;
					const now = mine(call.value);
					if (now > seen.last) seen.made += now - seen.last;
					seen.last = now;
				});
				return { seen, watch, now: () => mine(refs.value) };
			}),
		);
		await script(
			"await tools.p4__things__workspace__things({}); return await tools.p4__things__workspace__workspaces({});",
		);
		for (const { watch } of holds) await watch.stop();
		// The list and the places: one hold made each, none before or after the call. The session's path: the `where`
		// section's one hold for the worker's life, shared by the call (none made).
		assert.deepEqual(
			holds.map(({ seen, now }) => [seen.before, seen.made, now()]),
			[
				[0, 1, 0],
				[1, 0, 1],
				[0, 1, 0],
			],
		);
	});

	it("describes every field of its answers' rows and its parameters in their schemas: what the model reads", async () => {
		/** The fields of `schema` (at `at`: an object's, each union member's, an array's items', nested) without a description. */
		const undescribed = (schema: Schema, at = ""): string[] => {
			const { anyOf, items, properties } = schema as {
				anyOf?: Schema[];
				items?: Schema;
				properties?: Record<string, Schema & { description?: string }>;
			};
			if (anyOf !== undefined) return anyOf.flatMap((member) => undescribed(member, at));
			if (items !== undefined) return undescribed(items, at);
			return Object.entries(properties ?? {}).flatMap(([name, field]) => [
				...(field.description === undefined || field.description === "" ? [`${at}${name}`] : []),
				...undescribed(field, `${at}${name}.`),
			]);
		};
		const tools = [await extensionTool("things"), await extensionTool("workspaces")];
		assert.deepEqual(
			tools.flatMap(({ parameters, structuredOutputSchema }) => [
				...undescribed(parameters as Schema),
				...undescribed(structuredOutputSchema as Schema),
			]),
			[],
		);
	});

	it("show a setup agent, Admin of a place, it and every place below, and its things with Admin's ticks", async () => {
		// P › Q, the agents Admin of P; P has session defaults of its own over Pi's.
		const p = await plainBelow(pi, "Setup's place");
		const q = await plainBelow(p, "Below it");
		await store.setRole({ workspace: p, party: agents(), role: "admin", source: by(), by: by() }, context);
		const own = await t.host.root(
			async (ctx) =>
				(
					await makeThing(
						await ctx.get(Things, {}),
						SessionDefaultsKind,
						{ workspace: p, name: "P's", input: { defaults: FIRST_DEFAULTS }, by: by() },
						ctx,
					)
				).thing,
			context,
		);
		try {
			const places = parsed(await script("return await tools.p4__things__workspace__workspaces({});")) as {
				workspace: string;
				role: string;
			}[];
			// P before Q (a parent before its children), both Admin; the session too.
			assert.deepEqual(
				places
					.filter(({ workspace }) => workspace === p || workspace === q)
					.map((row) => [row.workspace, row.role]),
				[
					[p, "admin"],
					[q, "admin"],
				],
			);
			assert.ok(places.some(({ workspace }) => workspace === h.workspace));
			const rows = parsed(
				await script(
					`return await tools.p4__things__workspace__things({
						workspace: "${p}",
						kind: "p4__sessions__defaults",
					});`,
				),
			) as { thing: string; from: string; may: string[]; inEffect?: boolean; overrides?: string }[];
			const [pis, mine] = rows;
			assert.deepEqual(
				[rows.length, pis!.from, pis!.inEffect, mine!.thing, mine!.from, mine!.inEffect, mine!.overrides],
				[2, "above", false, own, "here", true, pis!.thing],
			);
			// Admin at P edits P's own; Pi's comes down to P at Participant at most (rule (c)): read only.
			assert.deepEqual(
				[mine!.may.includes("edit"), pis!.may.includes("edit"), pis!.may.includes("read")],
				[true, false, true],
			);
		} finally {
			await store.unsetRole({ workspace: p, party: agents() }, context);
		}
	});

	it("takes each list's snapshot once per call: one watch, one look at its rows, one stop", async () => {
		const reads: string[] = [];
		/** `ref` with its `list` watched through a recorder of each watch, look at its value and stop. */
		const counted = (Type: Contract, ref: object) => {
			if (Type.name !== ThingsList.name && Type.name !== RolePlaces.name) return ref;
			const list = (ref as { readonly list: Watchable<unknown> }).list;
			const watching = {
				watch: async (scope: Context) => {
					reads.push(`${Type.name}: watch`);
					const listed = await list.watch(scope);
					return {
						get value() {
							reads.push(`${Type.name}: look`);
							return listed.value;
						},
						stop: () => {
							reads.push(`${Type.name}: stop`);
							return listed.stop();
						},
					};
				},
			};
			return new Proxy(ref, { get: (target, key) => (key === "list" ? watching : Reflect.get(target, key)) });
		};
		const none = () => undefined;
		await runTool("things", {}, none, counted);
		await runTool("workspaces", {}, none, counted);
		const once = (Type: Contract) => ["watch", "look", "stop"].map((step) => `${Type.name}: ${step}`);
		assert.deepEqual(reads, [...once(ThingsList), ...once(RolePlaces)]);
	});

	it("takes an interface's agent form for `kind`: every machine, This device among them", async () => {
		const rows = parsed(
			await script('return await tools.p4__things__workspace__things({ kind: "p4__environments__machine" });'),
		) as { name: string; kind: string }[];
		assert.ok(rows.length > 0);
		assert.deepEqual(
			rows.map(({ name, kind }) => [name, kind]),
			rows.map(() => ["This device", "p4__environments__this_device"]),
		);
	});

	it("filters the workspaces by a workspace kind, and refuses a kind of things with its fix", async () => {
		const sessions = parsed(
			await script('return await tools.p4__things__workspace__workspaces({ kind: "p4__sessions__session" });'),
		) as { workspace: string; kind: string }[];
		assert.ok(sessions.some(({ workspace }) => workspace === h.workspace));
		assert.deepEqual(new Set(sessions.map(({ kind }) => kind)), new Set(["p4__sessions__session"]));
		const notes = await script('return await tools.p4__things__workspace__workspaces({ kind: "p4__notes__notes" });');
		assert.match(notes.text, /p4__notes__notes is no workspace kind here: use a row's `kind`, or leave `kind` out/);
	});

	it("reads only the places for the workspaces without a `kind`", async () => {
		const got: string[] = [];
		await runTool("workspaces", {}, (Type) => void got.push(Type.name));
		assert.deepEqual(got, [RolePlaces.name]);
	});

	it("refuses a place whose path denies after its list, as one without a role", async () => {
		await assert.rejects(
			runTool("things", {}, (Type) =>
				Type.name === Locate.name ? { located: { value: { kind: "denied" } } } : undefined,
			),
			new RegExp(`${h.workspace} is no place you have a role in \\(p4__things__workspace__workspaces lists them\\)`),
		);
	});

	it("fails with 'try again' when a place moves between the list and the path: never an unnamed home", async () => {
		// The session below Before, where notebook Plan lives (it comes down to the session).
		const { parent } = (await store.workspaces.one.page({ workspace: h.workspace }, 1, context)).items[0]!;
		const before = await plainBelow(pi, "Before");
		await store.moveWorkspace({ parent, workspace: h.workspace, to: before }, context);
		await t.host.root(
			async (ctx) =>
				makeThing(
					await ctx.get(Things, {}),
					NotesKind,
					{ workspace: before, name: "Plan", input: {}, by: by() },
					ctx,
				),
			context,
		);
		// The session moves back between the two reads: Plan's home is no longer on its path.
		let moved = false;
		const run = runTool("things", { kind: "p4__notes__notes" }, async (Type) => {
			if (Type.name !== Locate.name || moved) return undefined;
			moved = true;
			await store.moveWorkspace({ parent: before, workspace: h.workspace, to: parent }, context);
			return undefined;
		});
		await assert.rejects(run, new RegExp(`a place on ${h.workspace}'s path moved while it was read: try again`));
		assert.equal(moved, true);
	});

	it("names the namespace whose tools act on each row from the conversation's own: none for a kind without", async () => {
		const rows = parsed(await script("return await tools.p4__things__workspace__things({});")) as {
			name: string;
			kind: string;
			toolsIn?: string;
		}[];
		const of = (kind: string) => rows.filter((row) => row.kind === kind).map((row) => row.toolsIn ?? null);
		assert.deepEqual(
			[
				of("p4__sessions__defaults"),
				of("p4__environments__this_device"),
				of("p4__sessions__agent"),
				of("p4__notes__notes").every((tools) => tools === "p4__notes__notes"),
			],
			[["p4__sessions__defaults"], [null], [null], true],
		);
	});

	it("lists the places on the session's path where the agents have no role, inert: Pi, named, nothing else", async () => {
		const places = parsed(await script("return await tools.p4__things__workspace__workspaces({});")) as {
			workspace: string;
			inert?: true;
		}[];
		assert.deepEqual(
			places.filter((row) => row.inert === true),
			[{ workspace: pi, name: "Pi", inert: true, path: [{ workspace: pi, name: "Pi" }] }],
		);
		const sessions = parsed(
			await script('return await tools.p4__things__workspace__workspaces({ kind: "p4__sessions__session" });'),
		) as { inert?: true }[];
		assert.equal(
			sessions.some((row) => row.inert === true),
			false,
		);
	});

	it("names every kind the agents read in agent form: the namespace `api()` takes", async () => {
		const things = parsed(await script("return await tools.p4__things__workspace__things({});")) as {
			kind: string;
			toolsIn?: string;
		}[];
		const places = parsed(await script("return await tools.p4__things__workspace__workspaces({});")) as {
			kind?: string;
		}[];
		const where = h.sections().get("where")!;
		const makeable = where.slice(where.indexOf("Here you may make: ") + 19, where.lastIndexOf(".")).split(", ");
		const unreachable = await script(
			'return await tools.p4__notes__notes__read({ notebook: "00000000-0000-0000-0000-000000000000" });',
		);
		const refused = /is no (\S+) you can reach/.exec(unreachable.text)?.[1];
		const names = [
			...things.flatMap(({ kind, toolsIn }) => (toolsIn === undefined ? [kind] : [kind, toolsIn])),
			...places.flatMap(({ kind }) => (kind === undefined ? [] : [kind])),
			...makeable,
			refused,
		];
		assert.deepEqual(
			names.filter((name) => name === undefined || kindOfAgent(name) === undefined),
			[],
		);
		// Each namespace named as acting is one `api()` shows tools of.
		const namespaces = [...new Set([...things.flatMap(({ toolsIn }) => toolsIn ?? []), ...makeable])];
		const { text } = await script(`return await api(${namespaces.map((name) => JSON.stringify(name)).join(", ")});`);
		assert.deepEqual(
			namespaces.filter((name) => !text.includes(`tools.${name}__`)),
			[],
		);
	});

	it("holds the session's Workspace for the where section in the holding's one wire hold", async () => {
		await script("return 0;");
		const held = t.host
			.references(Workspace)
			.value.filter(
				({ params, principal }) =>
					(principal as P4Principal | undefined)?.kind === "worker" && params.workspace === h.workspace,
			);
		assert.equal(held.length, 1);
	});

	it("lists the session among the workspaces the agents have a role in", async () => {
		const { text } = await script("return await tools.p4__things__workspace__workspaces({});");
		assert.match(
			text,
			new RegExp(`"workspace":"${h.workspace}","name":"Agent","kind":"p4__sessions__session","role":"editor"`),
		);
	});

	it("says where the session is, following a move of it and a rename of its parent", async () => {
		await script("return 1;");
		assert.equal(
			h.sections().get("where"),
			`<where>\nYou are in session "Agent" (${h.workspace}), right below Pi. Here you may make: p4__notes__notes.\n</where>`,
		);
		const family = await t.host.root(
			async (ctx) =>
				(
					await makeWorkspace(
						await ctx.get(Things, {}),
						Plain,
						{ workspace: pi, name: "Family", input: {}, by: by() },
						ctx,
					)
				).workspace,
			context,
		);
		await store.moveWorkspace({ parent: pi, workspace: h.workspace, to: family }, context);
		await store.renameWorkspace({ workspace: family, name: "Home" }, context);
		await script("return 2;");
		assert.equal(
			h.sections().get("where"),
			`<where>\nYou are in session "Agent" (${h.workspace}), in workspace "Home" (${family}). Here you may make: ` +
				"p4__notes__notes.\n</where>",
		);
	});
});
