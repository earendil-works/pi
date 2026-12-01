// `thingServer` and the make path (`thing-server.ts`, `make.ts`, `things-object.ts`; target §4, §8): the kind's data
// and hooks registered by its plugin (a second plugin serving the kind fails to load); its object's members a tick
// gives are built only for a granted caller (a write-only caller opens no read); `implement` gets the thing, the
// workspace, the caller and Chord's granted set; a `making` that throws makes nothing; a commit refused after `making`
// runs the kind's `deleted` for that id (a removed thing's parts each looked up as they are called: a family reloaded
// while its member's runs is called on its new code); the input is checked against the registered kind's schema (a
// trust boundary); `makeThing` through `Things` makes a thing of a kind, and a plain workspace by server code (its
// line, its family member's default ticks at itself; a leaf parent refused); `Things.answerOf` answers now; `People`
// re-exposes persons' names. A family's `implement` (target §7) gets its thing's family member, its server part bound
// to the thing, for members of two plugins; its config is read only by a holder whose ticks build it (a Work-only
// agent's reference has no config and opens no read); a `defineThing` kind's has no member, config `{}` and no
// `writeConfig`.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import {
	constant,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	method,
	NotesKind,
	obj,
	type Reference,
	str,
	until,
} from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import { People, ThingHooks, ThingKinds, Things, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
import { defineThingFamily, familyMemberParts } from "../family.ts";
import type { WorkspaceMaking } from "../hooks.ts";
import { defineThing } from "../kind.ts";
import { thingFamilyMemberServer, thingServer } from "../thing-server.ts";
import { makeThing } from "../things-object.ts";
import { Plain, WorkspaceKind } from "../workspace.ts";
import { DEVICES, Device, REMOTE } from "./devices.ts";
import { BOARD_PLUGIN, Board, FAIL, HOOKS, TestLeaf } from "./kinds.ts";
import { type World, world } from "./world.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A kind whose Read gives a state member, recording who it was built for and what `implement` got. */
const Diary = defineThing("test.diary", {
	version: 1,
	makers: "anyone",
	state: { pages: str() },
	methods: { doWrite: method() },
	ticks: {
		read: { label: label("read"), gives: ["pages"] },
		write: { label: label("write"), gives: ["doWrite"] },
	},
	defaultTicks: { everyone: ["read", "write"] },
	input: obj({ title: str({ min: 1 }) }),
});

/** What the diary's object was built with, and whose `pages` builder ran. */
const BUILT: string[] = [];
const READS: string[] = [];

const diaryFacet = defineFacet((host) =>
	thingServer(host, Diary, {
		implement: ({ thing, workspace, caller, granted }) => {
			const who = caller.kind === "person" ? caller.person : caller.kind;
			BUILT.push(
				`${who} ${thing === "" ? "" : "thing"} ${workspace === "" ? "" : "here"} ${[...granted].sort().join(",")}`,
			);
			return {
				pages: () => {
					READS.push(who);
					return constant("");
				},
				doWrite: async () => null,
			};
		},
		making: async ({ thing, input }) => void HOOKS.push(`making ${thing} ${input.title}`),
		deleted: async (thing) => void HOOKS.push(`deleted ${thing}`),
	}),
);

let w: World;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	w = await world(context, [{ name: "test-diary", facet: diaryFacet }]);
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
	HOOKS.length = 0;
	BUILT.length = 0;
	READS.length = 0;
	FAIL.making = false;
});

afterEach(() => w.close(context));

describe("a kind's registration", () => {
	it("registers the kind's data and hooks by its plugin; a second plugin serving the kind fails to load", async () => {
		const kinds = (await w.host.registry(ThingKinds, context)).value;
		assert.deepEqual([kinds.get(Diary.name)?.plugin, kinds.get(Board.name)?.plugin], ["test-diary", BOARD_PLUGIN]);
		assert.equal((await w.host.registry(ThingHooks, context)).value.get(Diary.name)?.value.kind, Diary.name);
		// A kind's object is served by one plugin: a second plugin serving it fails to load, loudly.
		await assert.rejects(
			world(context, [
				{ name: "test-diary", facet: diaryFacet },
				{ name: "test-other", facet: diaryFacet },
			]),
			(error: Error) =>
				String(error.cause).includes(
					`plugin "test-other": ${Diary.name}.kind is served twice (plugin "test-diary")`,
				),
		);
	});
});

describe("a kind's object", () => {
	it("builds a member a tick gives only for a granted caller: a write-only caller opens no read", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "person", person: ada }, source: BY }, context);
		const thing = await store.make(
			{ kind: Diary.name, name: "d", workspace: pi, input: { title: "t" }, by: BY },
			context,
		);
		await store.setTicks(
			{
				source: BY,
				ticks: [{ workspace: pi, thing, party: { kind: "person", person: ada }, tick: "read", gives: false }],
			},
			context,
		);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Diary.contract, { workspace: pi, thing });
				assert.equal(ref.pages, undefined);
				assert.ok(ref.doWrite !== undefined);
			},
			context,
			{ principal: { kind: "person", id: ada, name: "Ada" } },
		);
		assert.deepEqual(BUILT, [`${ada} thing here doWrite,write`]);
		assert.deepEqual(READS, []);
	});
});

describe("the make path", () => {
	it("checks the input against the registered kind's schema before `making` (a trust boundary)", async () => {
		await assert.rejects(
			store.make({ kind: Diary.name, name: "d", workspace: pi, input: { title: "" }, by: BY }, context),
			/input of test.diary/,
		);
		await assert.rejects(
			store.make({ kind: Diary.name, name: "d", workspace: pi, input: { title: "t", extra: 1 }, by: BY }, context),
			/input of test.diary/,
		);
		assert.deepEqual(HOOKS, []);
	});

	it("makes nothing when `making` throws; a commit refused after `making` runs `deleted` for its id", async () => {
		FAIL.making = true;
		await assert.rejects(
			store.make({ kind: Board.name, name: "b", workspace: pi, input: {}, by: BY }, context),
			/could not be made/,
		);
		assert.deepEqual(
			w.rows("things").filter(({ kind }) => kind === Board.name),
			[],
		);
		// Its `deleted` runs after the refusal, in its job.
		await eventually(
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
		FAIL.making = false;
		HOOKS.length = 0;
		await assert.rejects(
			store.make({ kind: Board.name, name: "b", workspace: "nowhere", input: {}, by: BY }, context),
			/no workspace/,
		);
		const thing = HOOKS[0]!.slice("making ".length);
		await eventually(
			() => HOOKS,
			(hooks) => hooks.join() === [`making ${thing}`, `deleted ${thing}`].join(),
		);
		await eventually(
			() => w.runs("things.retire"),
			(count) => count === 0,
		);
	});

	it("`makeThing` makes a thing of a kind, typed by its input, and a plain workspace by server code", async () => {
		const things = await w.host.get(Things, {}, context);
		const { thing } = await makeThing(
			things,
			Diary,
			{ workspace: pi, name: "Journal", input: { title: "first" }, by: BY },
			context,
		);
		assert.deepEqual(HOOKS, [`making ${thing} first`]);
		const made = await makeThing(
			things,
			WorkspaceKind,
			{ familyMember: Plain, workspace: pi, name: "Team", input: {}, by: BY },
			context,
		);
		const [line] = (await store.workspaces.one.page({ workspace: made.thing }, 1, context)).items;
		assert.deepEqual([line?.familyMember, line?.parent, line?.path], ["things.plain", pi, [pi, made.thing]]);
		const leaf = await makeThing(
			things,
			WorkspaceKind,
			{ familyMember: TestLeaf, workspace: made.thing, name: "s1", input: {}, by: BY },
			context,
		);
		await assert.rejects(
			makeThing(
				things,
				WorkspaceKind,
				{ familyMember: Plain, workspace: leaf.thing, name: "x", input: {}, by: BY },
				context,
			),
			/holds no workspaces/,
		);
		things.release();
	});

	it("`makeThing` types the input by the kind, a family's by the family member named (Astra)", () => {
		// Type tests only: never called.
		const typed = (things: Reference<typeof Things>) => {
			const by = BY;
			// @ts-expect-error the notebook's text must be a string, also for trusted plugins
			makeThing(things, NotesKind, { workspace: pi, name: "Shopping", by, input: { text: 42 } }, context);
			// @ts-expect-error an input field the kind lacks
			makeThing(things, NotesKind, { workspace: pi, name: "Shopping", by, input: { title: "x" } }, context);
			makeThing(things, NotesKind, { workspace: pi, name: "Shopping", by, input: { text: "milk" } }, context);
			const Project = WorkspaceKind.familyMember("test.project", {
				version: 1,
				leaf: false,
				makers: "people",
				input: obj({ title: str() }),
			});
			makeThing(
				things,
				WorkspaceKind,
				{ familyMember: Project, workspace: pi, name: "P", by, input: { title: "t" } },
				context,
			);
			// @ts-expect-error the family member's input, not another's
			makeThing(things, WorkspaceKind, { familyMember: Project, workspace: pi, name: "P", by, input: {} }, context);
			// @ts-expect-error a family's thing names its family member
			makeThing(things, WorkspaceKind, { workspace: pi, name: "P", by, input: {} }, context);
			makeThing(
				things,
				// @ts-expect-error an ordinary kind has no family members
				NotesKind,
				{ familyMember: Project, workspace: pi, name: "P", by, input: { title: "t" } },
				context,
			);
		};
		// Never called: the types are the test.
		void typed;
	});

	it("answers a caller's answer now through `Things.answerOf`, and persons' names through `People`", async () => {
		const ada = await store.createPerson({ name: "Ada", madeBy: BY }, context);
		await store.putParty({ workspace: pi, party: { kind: "person", person: ada }, source: BY }, context);
		const thing = await store.make({ kind: Board.name, name: "Plan", workspace: pi, input: {}, by: BY }, context);
		const things = await w.host.get(Things, {}, context);
		assert.deepEqual(await things.answerOf({ workspace: pi, thing, caller: `person:${ada}` }, context), {
			kind: Board.name,
			version: 1,
			ticks: ["read"],
			depth: 0,
			name: "Plan",
			familyMember: Board.name,
			memberVersion: 1,
			memberFingerprint: "",
		});
		assert.equal(await things.answerOf({ workspace: pi, thing, caller: "person:nobody" }, context), null);
		things.release();
		const people = await w.host.get(People, {}, context);
		assert.deepEqual((await people.persons.ofIds.page({ persons: [ada] }, 10, context)).items, [
			{ person: ada, name: "Ada" },
		]);
		people.release();
	});
});

/** A family whose kind and member hooks record what ran (`SEEN`), each told to throw by `THROW`. */
const Family = defineThingFamily("test.family", {
	version: 1,
	ticks: { use: { label: label("use") } },
	familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
});

const Member = Family.familyMember("test.family-member", {
	version: 1,
	makers: "plugin",
	config: obj({}),
	input: obj({}),
});

const SEEN: string[] = [];
const THROW = { kind: false, member: false };

const familyFacet = defineFacet((host) => {
	thingServer(host, Family, {
		implement: () => ({}),
		making: async () => {
			SEEN.push("kind.making");
			if (THROW.kind) throw new Error("the kind could not prepare");
			return { view: "test.family.kind-view" };
		},
		deleted: async () => void SEEN.push("kind.deleted"),
	});
	thingFamilyMemberServer(host, Member, {
		making: async () => {
			SEEN.push("member.making");
			if (THROW.member) throw new Error("the member could not prepare");
			return { view: "test.family.member-view" };
		},
		deleted: async () => void SEEN.push("member.deleted"),
	});
});

describe("a refused make undoes only the parts whose `making` started", () => {
	let f: World;
	let s: Reference<typeof ThingsStore>;
	let root: string;
	beforeEach(async () => {
		f = await world(context, [{ name: "test-family", facet: familyFacet }]);
		s = await f.host.get(ThingsStore, {}, context);
		root = (await s.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		SEEN.length = 0;
		THROW.kind = false;
		THROW.member = false;
	});
	afterEach(() => f.close(context));
	const makeOne = (workspace: string) =>
		s.make({ kind: Family.name, familyMember: Member.name, workspace, name: "f", input: {}, by: BY }, context);
	const settled = () =>
		eventually(
			() => f.runs("things.retire"),
			(count) => count === 0,
		);

	it("a throw in the first `making` (the kind's): only the kind's `deleted` runs", async () => {
		THROW.kind = true;
		await assert.rejects(makeOne(root), /the kind could not prepare/);
		await settled();
		assert.deepEqual(SEEN, ["kind.making", "kind.deleted"]);
	});

	it("a throw in the second `making` (the member's): both `deleted`, the member's first", async () => {
		THROW.member = true;
		await assert.rejects(makeOne(root), /the member could not prepare/);
		await settled();
		assert.deepEqual(SEEN, ["kind.making", "member.making", "member.deleted", "kind.deleted"]);
	});

	it("a commit refused after both `making`s: both `deleted`, the member's first", async () => {
		await assert.rejects(makeOne("nowhere"), /no workspace/);
		await settled();
		assert.deepEqual(SEEN, ["kind.making", "member.making", "member.deleted", "kind.deleted"]);
	});

	it("`making`'s answered view is the thing's Opens with, the member's over the kind's (target §4)", async () => {
		const thing = await makeOne(root);
		assert.equal((await s.things.one.page({ thing }, 1, context)).items[0]?.view, "test.family.member-view");
	});
});

describe("a removed thing's delete looks each part's hook up as it calls it", () => {
	it("a family reloaded while its member's `deleted` runs is called on its new code", async () => {
		const entered = Promise.withResolvers<void>();
		const release = Promise.withResolvers<void>();
		const seen: string[] = [];
		const kind = (code: string) =>
			defineFacet((host) =>
				thingServer(host, Family, {
					implement: () => ({}),
					deleted: async () => void seen.push(`kind.deleted ${code}`),
				}),
			);
		const member = defineFacet((host) =>
			thingFamilyMemberServer(host, Member, {
				deleted: async () => {
					seen.push("member.deleted");
					entered.resolve();
					await release.promise;
				},
			}),
		);
		const f = await world(context, [
			{ name: "test-family-kind", facet: kind("old") },
			{ name: "test-family-member", facet: member },
		]);
		try {
			const s = await f.host.get(ThingsStore, {}, context);
			const root = (await s.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
			const thing = await s.make(
				{ kind: Family.name, familyMember: Member.name, workspace: root, name: "f", input: {}, by: BY },
				context,
			);
			await s.unlink({ workspace: root, thing }, context);
			await entered.promise;
			// The new code registers as its contributor object activates, after the reload: the member's hook still runs.
			const hooks = await f.host.registry(ThingHooks, context);
			const old = hooks.value.get(Family.name)?.value;
			await f.reload("test-family-kind", context, kind("new"));
			await until(hooks, (now) => ![undefined, old].includes(now.get(Family.name)?.value), context);
			release.resolve();
			await eventually(
				() => f.runs("things.retire"),
				(count) => count === 0,
			);
			assert.deepEqual(seen, ["member.deleted", "kind.deleted new"]);
		} finally {
			// A failed case leaves no hook hanging over the close.
			release.resolve();
			await f.close(context);
		}
	});
});

describe("a workspace family member's `making`", () => {
	it("gets the new workspace as `workspace` and its parent as `parent` (target §8)", async (t) => {
		const made: WorkspaceMaking<unknown>[] = [];
		const Proj = WorkspaceKind.familyMember("test.proj", {
			version: 1,
			leaf: false,
			makers: "people",
			input: obj({}),
		});
		const facet = defineFacet((host) =>
			thingFamilyMemberServer(host, Proj, { making: async (one) => void made.push(one) }),
		);
		const at = await world(context, [{ name: "test-proj", facet }]);
		t.after(() => at.close(context));
		const things = await at.host.get(ThingsStore, {}, context);
		const root = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const id = await things.make(
			{ kind: WorkspaceKind.name, familyMember: Proj.name, workspace: root, name: "P", input: {}, by: BY },
			context,
		);
		assert.deepEqual(
			made.map(({ thing, workspace, parent }) => [thing, workspace, parent]),
			[[id, id, root]],
		);
	});
});

describe("a family's `implement`", () => {
	/** A world with the device family; a remote and a local device made in Pi. */
	async function devices() {
		await w.close(context);
		w = await world(context, [DEVICES, REMOTE]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const device = (familyMember: string, input: unknown) =>
			store.make({ kind: Device.name, familyMember, name: familyMember, workspace: pi, input, by: BY }, context);
		return { box: await device("test.remote", { config: { host: "box" } }), here: await device("test.local", {}) };
	}

	it("gets each thing's family member bound to it, for members of two plugins", async () => {
		const { box, here } = await devices();
		const used = await w.host.root(async (ctx) => {
			const remote = await ctx.get(Device.contract, { workspace: pi, thing: box });
			const local = await ctx.get(Device.contract, { workspace: pi, thing: here });
			return [await remote.doUse!(ctx), await local.doUse!(ctx)];
		}, context);
		assert.deepEqual(used, [`remote box ${box}`, `local ${here}`]);
	});

	it("opens no config read for a holder whose ticks don't build it: a Work-only agent's reference has no config (the tutorial's shape, Opus M3, Astra P135)", async () => {
		const { box } = await devices();
		await store.putParty({ workspace: pi, party: { kind: "agent", session: "s1" }, source: BY }, context);
		const before = w.count("chord.query.runs");
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
				assert.deepEqual([ref.config, ref.setConfig, ref.doUse], [undefined, undefined, undefined]);
				assert.ok(ref.granted.has("work"));
			},
			context,
			{ principal: { kind: "worker", session: "s1" } },
		);
		assert.equal(w.count("chord.query.runs") - before, 0);
		// The server holds Edit: its reference builds `config`, which opens the thing's config read.
		await w.host.root(async (ctx) => {
			const ref = await ctx.get(Device.contract, { workspace: pi, thing: box });
			assert.deepEqual(await until(ref.config!, () => true, ctx), { host: "box" });
		}, context);
		assert.ok(w.count("chord.query.runs") - before > 0);
	});

	it("gives a `defineThing` kind no member, the config `{}`, and no config to write", async () => {
		const args: unknown[] = [];
		const Seen = defineThing("test.seen", { version: 1, ticks: { see: { label: label("see") } } });
		const facet = defineFacet((host) =>
			thingServer(host, Seen, {
				implement: ({ familyMember, config, writeConfig }) => {
					args.push(familyMember, config.value, writeConfig);
					return {};
				},
			}),
		);
		await w.close(context);
		w = await world(context, [{ name: "test-seen", facet }]);
		store = await w.host.get(ThingsStore, {}, context);
		pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
		const thing = await store.make({ kind: Seen.name, name: "s", workspace: pi, input: {}, by: BY }, context);
		await w.host.root(async (ctx) => void (await ctx.get(Seen.contract, { workspace: pi, thing })), context);
		assert.deepEqual(args.slice(0, 2), [undefined, {}]);
		await assert.rejects((args[2] as (config: unknown, ctx: unknown) => Promise<null>)({}, context), /has no config/);
	});
});
