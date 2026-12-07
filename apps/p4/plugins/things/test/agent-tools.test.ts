// The things plugin's extension for the agents (`agent-tools.ts`). The override marks from a things list's order (the
// nearest not hidden in effect over the one before it, a hidden row never in effect, none in a place with none shown);
// `workspaces`' order by path, a parent before its children though their ids sort otherwise; the `where` line (a plain
// parent, a project's word, right below Pi). Through a real session's worker on a faux model: `things` lists what is in
// the session and comes down to it with what the agents may do and where each lives, named; `kind` takes a row's kind
// and refuses a name of none with its fix; a place without a role is refused alike whether it exists or not;
// `workspaces` lists the session; the `where` section follows a move of the session and a rename of its parent.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	Locate,
	NotesKind,
	type P4Principal,
	Plain,
	type Presence,
	type Reference,
	RolePlaces,
	type ThingId,
	type ThingListRow,
	ThingsList,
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
import { fauxAssistantMessage, fauxText, fauxToolCall } from "@earendil-works/p4/v1/worker";
import { byPath, marked, whereText } from "../agent-tools.ts";
import { ThingsStore } from "../contract.server.ts";
import type { RolePlaceRow } from "../lists.ts";
import type { PathRow } from "../locate.ts";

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
	it("mark the nearest shown override thing in effect over the one before it; the others not, hidden ones never", () => {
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

	it("refuses a kind that names none with its fix, and a place without a role alike whether it exists or not", async () => {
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
				const seen = { most: mine(watch.value), before: mine(watch.value) };
				watch.start(async (call) => {
					if (call.kind === "value") seen.most = Math.max(seen.most, mine(call.value));
				});
				return { seen, watch, now: () => mine(refs.value) };
			}),
		);
		await script(
			"await tools.p4__things__workspace__things({}); return await tools.p4__things__workspace__workspaces({});",
		);
		for (const { watch } of holds) await watch.stop();
		// The list and the places: one hold each while the call ran, none before or after it. The session's path: the
		// `where` section's one hold for the worker's life, shared by the call (no second one).
		assert.deepEqual(
			holds.map(({ seen, now }) => [seen.before, seen.most, now()]),
			[
				[0, 1, 0],
				[1, 1, 1],
				[0, 1, 0],
			],
		);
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
