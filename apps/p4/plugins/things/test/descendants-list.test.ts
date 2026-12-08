// The descendants list on the server (`DescendantsList`, `list-objects.ts` over the World's view of it, `world.ts`'s
// `attachDescendants`; target §14): the workspaces of the kinds asked at any depth below a workspace, where the caller
// is present, live (made, renamed, made private, archived, put in), each with its ids from Pi; whole (more than a page,
// nothing after); one World view shared by equal sources, another for other kinds; a view let go of by a `detach`
// called alone, as Chord's ordered source calls it; a person's, present in its workspace.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	DescendantsList,
	type P4Principal,
	Plain,
	type Reference,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { collected, within } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import type { Party, Source } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { refused } from "./kind-server.ts";
import { TestLeaf } from "./kinds.ts";
import { type World, world, worldWithEngine } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	w = await world(context);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const workspace = (parent: WorkspaceId, name: string, kind = "pi.things.plain") =>
	store.makeWorkspace({ kind: ids.kind(kind), workspace: parent, name, input: {}, by: BY }, context);

/** A person put into `where` (when given): their principal and party. */
async function person(name: string, where?: string) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (where !== undefined)
		await store.setRole({ workspace: ids.workspace(where), party, role: "editor", source: BY, by: BY }, context);
	const principal: P4Principal = { kind: "person", person: id, name };
	return { principal, party };
}

/** The list as a page holds it, and its rows now. */
type Held = { readonly ref: Reference<typeof DescendantsList>; rows(): readonly { readonly name: string }[] };

/** Runs `fn` as `principal` holding `DescendantsList` with `params`, its list followed. */
function holding(
	principal: P4Principal,
	params: { readonly workspace: WorkspaceId; readonly kinds: string },
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(DescendantsList, params, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the first value", ctx));
			await fn({ ref, rows: () => ref.list.value.rows }, ctx);
		},
		context,
		{ principal },
	);
}

/** The names of `rows`, as a page sorts them (the list comes by key). */
const names = (rows: readonly { readonly name: string }[]) =>
	rows.map(({ name }) => name).sort((a, b) => a.localeCompare(b));

/** Waits until `held`'s names are `expected`. */
const shows = (held: Held, expected: readonly string[], ctx: Ctx<P4Principal>) =>
	until(
		held.ref.list,
		(list) => list !== undefined && names(list.rows).join() === expected.join(),
		within(expected.join() || "none", ctx),
	);

describe("the descendants list", () => {
	it("lists the workspaces of the kinds asked at any depth, where the caller is present, live, with their paths", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const mid = await workspace(team, "Mid");
		const deep = await workspace(mid, "Deep");
		const apps: WorkspaceId[] = [];
		for (const name of ["Zeta", "alpha"]) apps.push(await workspace(team, name, TestLeaf.name));
		const nested = await workspace(deep, "Nested", TestLeaf.name);
		await holding(ann.principal, { workspace: team, kinds: TestLeaf.name }, async (held, ctx) => {
			assert.deepEqual(names(held.rows()), ["alpha", "Nested", "Zeta"]);
			const row = held.ref.list.value.rows.find(({ workspace }) => workspace === nested)!;
			assert.deepEqual(row.path, [pi, team, mid, deep, nested]);
			await store.renameWorkspace({ workspace: apps[1]!, name: "Beta" }, context);
			await shows(held, ["Beta", "Nested", "Zeta"], ctx);
			await store.setPrivate({ workspace: nested, private: true }, context);
			await shows(held, ["Beta", "Zeta"], ctx);
			await store.setRole({ workspace: nested, party: ann.party, role: "editor", source: BY, by: BY }, context);
			await shows(held, ["Beta", "Nested", "Zeta"], ctx);
			await store.setArchived({ parent: team, workspace: apps[0]!, archived: true }, context);
			await shows(held, ["Beta", "Nested"], ctx);
			await workspace(deep, "Gamma", TestLeaf.name);
			await shows(held, ["Beta", "Gamma", "Nested"], ctx);
		});
	});

	// The World against the reference (step 2's review round): a view built for the list read its viewer's paths to
	// presence, so a workspace they were only on the path to (inert) came in.
	it("leaves out a workspace the caller is only on the way to: a row on a thing there makes no presence", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		const deep = await workspace(team, "Deep");
		await store.setPrivate({ workspace: deep, private: true }, context);
		const plan = await store.make(
			{ kind: ids.kind("test.board"), workspace: deep, name: "Plan", input: {}, by: BY },
			context,
		);
		await store.setRole(
			{ workspace: deep, thing: plan, party: ann.party, role: "viewer", source: BY, by: BY },
			context,
		);
		await holding(ann.principal, { workspace: team, kinds: Plain.name }, async (held) => {
			assert.deepEqual(names(held.rows()), []);
		});
	});

	// Opus M1 and Astra must 1, round 1: kind names hold `/` (a scoped package's), so the list joins them with `,`.
	it("lists the workspaces of a scoped package's kind, alone and beside another kind (names joined by `,`)", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		await workspace(team, "Scoped");
		await workspace(team, "Leaf", TestLeaf.name);
		await holding(ann.principal, { workspace: team, kinds: Plain.name }, async (held) => {
			assert.deepEqual(names(held.rows()), ["Scoped"], "a scoped kind's workspace is listed");
		});
		const both = [Plain.name, TestLeaf.name].sort().join(",");
		await holding(ann.principal, { workspace: team, kinds: both }, async (held) => {
			assert.deepEqual(names(held.rows()).sort(), ["Leaf", "Scoped"]);
		});
	});

	it("is whole: every row in its first value, nothing after", async () => {
		const team = await workspace(pi, "Team");
		const ann = await person("Ann", team);
		for (let i = 0; i < 60; i++) await workspace(team, `w${String(i).padStart(2, "0")}`, TestLeaf.name);
		await holding(ann.principal, { workspace: team, kinds: TestLeaf.name }, async (held) => {
			assert.equal(held.rows().length, 60);
			assert.equal(held.ref.list.value.moreAfter, false);
		});
	});

	it("shares one World view among equal sources, another for other kinds", async () => {
		const { w: other, engine } = await worldWithEngine(context);
		try {
			const things = await other.host.get(ThingsStore, {}, context);
			const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const ann = await things.createPerson({ name: "Ann", madeBy: BY }, context);
			await things.setRole(
				{ workspace: root, party: { kind: "person", person: ann }, role: "editor", source: BY, by: BY },
				context,
			);
			const observer = { advance() {}, end() {}, fail() {} };
			const leaves = { workspace: root, viewer: { kind: "person", person: ann } as const, kinds: [TestLeaf.name] };
			const holds = [];
			for (const source of [leaves, leaves, { ...leaves, kinds: [ids.kind("pi.things.plain")] }]) {
				holds.push((await engine.attachDescendants(source, observer))!);
			}
			const [first, equal, plain] = holds.map(({ view }) => view);
			assert.equal(equal, first);
			assert.notEqual(plain, first);
			for (const hold of holds) hold.detach();
		} finally {
			await other.close(context);
		}
	});

	// Found by the app switcher (ERNDL-1409): Chord's ordered source keeps an attachment's `detach` and calls it alone.
	it("is let go of by a `detach` called with no `this`, its observer collected", async () => {
		const { w: other, engine } = await worldWithEngine(context);
		try {
			const things = await other.host.get(ThingsStore, {}, context);
			const root = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const ann = await things.createPerson({ name: "Ann", madeBy: BY }, context);
			await things.setRole(
				{ workspace: root, party: { kind: "person", person: ann }, role: "editor", source: BY, by: BY },
				context,
			);
			const weak = await (async () => {
				const observer = { advance() {}, end() {}, fail() {} };
				const hold = await engine.attachDescendants(
					{ workspace: root, viewer: { kind: "person", person: ann }, kinds: [TestLeaf.name] },
					observer,
				);
				const { detach } = hold!;
				detach();
				return new WeakRef(observer);
			})();
			assert.ok(await collected([weak]));
		} finally {
			await other.close(context);
		}
	});

	it("is a person's or an agent's, present in its workspace", async () => {
		const team = await workspace(pi, "Team");
		const dana = await person("Dana");
		await refused(
			holding(dana.principal, { workspace: team, kinds: "" }, async () => {}),
			"forbidden",
		);
		const agent = { kind: "worker", session: ids.session("s1") } as const;
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session: ids.session("s1") }, role: "editor", source: BY, by: BY },
			context,
		);
		// A session's agents with a role there hold it as a person does (lists admit agents by their rung).
		await holding(agent, { workspace: team, kinds: "" }, async (held) => assert.deepEqual(names(held.rows()), []));
	});
});
