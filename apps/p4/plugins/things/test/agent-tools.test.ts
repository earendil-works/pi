// The things plugin's extension for the agents (`agent-tools.ts`). The override marks from a things list's order (the
// nearest not hidden in effect over the one before it, a hidden row never in effect, none in a place with none shown);
// `workspaces`' order by path, a parent before its children though their ids sort otherwise; the `where` line (a plain
// parent, a project's word, right below Pi), on a cold worker the line shown last (none at first) until the session's
// path has come. Through a real session's worker on a faux model: `things` lists what is in the session and comes down to it with what the agents may
// do and where each lives, named; `kind` takes a row's kind or an interface's (every machine) and refuses a name of
// none with its fix; a place without a role is refused alike whether it exists or not, and so is one whose path denies
// after the list; a move between the list and the path fails the call with "try again", never a home without its name;
// on a cold worker each call takes each list once (the session's path shared with `where`) and follows nothing after
// it. `workspaces` lists the session, filters by a workspace kind and refuses another kind with its fix, and without a
// `kind` reads only the places; the `where` section follows a move of the session and a rename of its parent, and on a
// cold worker keeps the line the model read last until the session's path has come.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	agentTool,
	type Context,
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	createHost,
	type Host,
	type KindName,
	Locate,
	NotesKind,
	type P4Principal,
	Plain,
	type Presence,
	type Reference,
	RolePlaces,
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
	fauxAssistantMessage,
	fauxText,
	fauxToolCall,
	HarnessPlugins,
	withChordHost,
} from "@earendil-works/p4/v1/worker";
import { FIRST_DEFAULTS } from "../../sessions/contract.ts";
import { byPath, marked, whereText } from "../agent-tools.ts";
import { ThingsStore } from "../contract.server.ts";
import type { RolePlaceRow } from "../lists.ts";
import type { PathRow } from "../locate.ts";
import { thingsPlugin } from "../plugin.ts";
import thingsWorker from "../worker.ts";
import { workerBase } from "./worker-base.ts";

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

/** The override marks `marked` gives `rows` (the defaults kind overriding), as `thing:inEffect>overrides`. */
const marks = (rows: readonly ThingListRow[]) =>
	marked(
		rows,
		(r) => r.kind === "p4.sessions.defaults",
		(workspace) => ({ workspace, name: workspace }),
		id("s1"),
	).map((r) => `${r.thing}:${r.inEffect ?? "-"}>${r.overrides ?? ""}${r.hidden ? " hidden" : ""}`);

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
		const [here] = marked(
			[row("n", "p4.notes.notes", null)],
			() => false,
			(workspace) => ({ workspace, name: "Fix deploy" }),
			id("s1"),
		);
		assert.deepEqual(here, {
			thing: "n",
			name: "n",
			kind: "p4__notes__notes",
			from: "here",
			home: { workspace: "s1", name: "Fix deploy" },
			may: ["read"],
		});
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
	it("names the session and its parent by their kinds' words, a plain one a workspace, or right below Pi", () => {
		const where = (path: PathRow[]) => whereText({ kind: "ready", placement: "workspace", path, row: path.at(-1)! });
		assert.deepEqual(
			[
				where([pi, step("w1", "p4.coding.project", "webshop"), session]),
				where([pi, step("f1", "p4.things.plain", "Family"), session]),
				where([pi, session]),
				whereText({ kind: "denied" }),
			],
			[
				'You are in session "Fix deploy" (s1), in project "webshop" (w1).',
				'You are in session "Fix deploy" (s1), in workspace "Family" (f1).',
				'You are in session "Fix deploy" (s1), right below Pi.',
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

	it("keeps the line shown last until the session's path has come (a cold worker's first request): no null patch", async () => {
		// No server: the session's `Locate` never comes.
		const errors: unknown[] = [];
		host = createHost<P4Principal>({ readyTimeout: 2000, onError: (error) => errors.push(error) });
		const loaded = await host.load([...workerBase(() => host!), { name: "p4.things", facet: thingsWorker }], context);
		assert.deepEqual(loaded.failed, []);
		const extension = (await host.registry(HarnessPlugins, context)).value.get(thingsPlugin.id("agent"))!.value;
		const where = extension.sections!.find(({ key }) => key === "where")!;
		const line = 'You are in session "Fix deploy" (s1), right below Pi.';
		// Only the shown sections of Durable's prompt input are read while the path hasn't come.
		const render = (shown: Record<string, string>) => where.render({ shown } as never, context);
		assert.deepEqual(
			[await render({ where: `<where>\n${line}\n</where>` }), await render({}), errors],
			[line, undefined, []],
		);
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
		h = await testHarness(t, { plugins: [] }, context);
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
		// The stand-in host answers only `root`, all `chord` reads of it.
		return tool.execute(args as never, {} as never, withChordHost(host as unknown as Host<P4Principal>, context));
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

	it("says in its description what a row's home, may and marks mean (schemas carry no field text)", async () => {
		const { description } = await extensionTool("things");
		assert.deepEqual(
			["`home`", "`may`", "`inEffect`", "`overrides`", "`hidden`"].filter((field) => !description.includes(field)),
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

	it("lists the session among the workspaces the agents have a role in", async () => {
		const { text } = await script("return await tools.p4__things__workspace__workspaces({});");
		assert.match(text, new RegExp(`"workspace":"${h.workspace}","kind":"p4__sessions__session","name":"Agent"`));
	});

	it("says where the session is, following a move of it and a rename of its parent", async () => {
		await script("return 1;");
		assert.equal(
			h.sections().get("where"),
			`<where>\nYou are in session "Agent" (${h.workspace}), right below Pi.\n</where>`,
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
			`<where>\nYou are in session "Agent" (${h.workspace}), in workspace "Home" (${family}).\n</where>`,
		);
	});
});
