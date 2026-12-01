// `makes` (`makes.ts`, target §8; decisions 114, 168, 170), the rule alone over hand-made rows and a catalog of the
// test kinds: the Make ticks' names and what each covers (`@make:*` every pair, `@make:<kind>` every member of the
// kind, `@make:<kind>/<member>` that one); a party's withheld ticks take what they cover from it (a withheld member
// under a wildcard drops only it), a tick withheld from the named party by every route; the ceiling (the kind's and
// member's `makers`, an agent only kinds that give agents a tick, a leaf holds no workspaces, `madeIn`, only installed
// members); `familyMembers` `"all"` or the list; `mayMake`; the owner's offer kept per catalog; catalogs and offers
// compared field by field.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { obj, type TableItem } from "@earendil-works/p4/v1";
import { THINGS_PLUGIN, WORKSPACE_KIND } from "../contract.ts";
import { defineThingFamily, type FamilyMemberEntry, familyMemberParts } from "../family.ts";
import type { KindInfo } from "../kind.ts";
import {
	catalogOf,
	isMakeTick,
	MAKE_ANY,
	type MakeRows,
	makesOf,
	makeTick,
	makeTickTarget,
	mayMake,
	sameCatalog,
	sameMakes,
} from "../makes.ts";
import { Pi, Plain, WorkspaceKind } from "../workspace.ts";
import { Board, Login, TestArea, TestLeaf, TestSession, Tools } from "./kinds.ts";

/** A family with one member people make and one anyone makes (a machine's shape). */
const Machine = defineThingFamily("test.machine", {
	version: 1,
	makers: "anyone",
	ticks: { use: { label: { namespace: "test", key: "use", params: [] }, for: "agents" } },
	familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
});
const Device = Machine.familyMember("test.device", { version: 1, makers: "anyone", config: obj({}), input: obj({}) });
const Ssh = Machine.familyMember("test.ssh", { version: 1, makers: "people", config: obj({}), input: obj({}) });

const item = <T>(value: T, plugin = "test"): TableItem<T> => ({ plugin, value });

/** The kinds' table: the board (anyone), the login (people), the tools (plugin), the machine family, workspaces. */
const KINDS = new Map<string, TableItem<KindInfo>>([
	[Board.name, item(Board.info)],
	[Login.name, item(Login.info)],
	[Tools.name, item(Tools.info)],
	[Machine.name, item(Machine.info)],
	[WORKSPACE_KIND, item(WorkspaceKind.info, THINGS_PLUGIN)],
]);

/** The installed family members: both machines, and the workspace members but `test.area` unless asked. */
function members(...more: { readonly name: string; readonly family: string; readonly data: unknown }[]) {
	const entry = (member: { readonly name: string; readonly family: string; readonly data: unknown }) =>
		[
			member.name,
			item<FamilyMemberEntry>({ family: member.family, familyMember: member.name, data: member.data, part: {} }),
		] as const;
	return new Map([
		[Machine.name, new Map([Device, Ssh].map(entry))],
		[WORKSPACE_KIND, new Map([Pi, Plain, TestLeaf, TestSession, ...more].map(entry))],
	]);
}

const CATALOG = catalogOf(KINDS, members());

/** Rows of Make ticks: `given` and `withheld` by party. */
function rows(given: Record<string, string[]>, withheld: Record<string, string[]> = {}): MakeRows {
	const of = (by: Record<string, string[]>) =>
		new Map(Object.entries(by).map(([party, ticks]) => [party, new Set(ticks)]));
	return { given: of(given), withheld: of(withheld) };
}

/** What a person counted as Everyone and themselves may make in a plain workspace with these rows. */
const asPerson = (r: MakeRows, here = Plain.name) =>
	makesOf(r, ["person/ada", "everyone"], "person/ada", "person", here, CATALOG);

describe("Make ticks' names", () => {
	it("are reserved and built by the helpers: every kind, a kind, one family member", () => {
		assert.equal(MAKE_ANY, "@make:*");
		assert.equal(makeTick(Board), "@make:test.board");
		assert.equal(makeTick(Machine, Ssh), "@make:test.machine/test.ssh");
		assert.ok(isMakeTick(makeTick(Board)) && !isMakeTick("make") && !isMakeTick("link"));
		assert.deepEqual(makeTickTarget(MAKE_ANY), { kind: "any" });
		assert.deepEqual(makeTickTarget(makeTick(Machine, Ssh)), {
			kind: "kind",
			name: Machine.name,
			familyMember: Ssh.name,
		});
	});
});

describe("what a caller may make", () => {
	it("follows exact, kind and wildcard Make ticks", () => {
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Board)] })), [{ kind: Board.name, familyMembers: "all" }]);
		assert.deepEqual(asPerson(rows({ "person/ada": [makeTick(Machine, Ssh)] })), [
			{ kind: Machine.name, familyMembers: [Ssh.name] },
		]);
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Machine)] })), [
			{ kind: Machine.name, familyMembers: "all" },
		]);
		assert.deepEqual(asPerson(rows({ everyone: [MAKE_ANY] })), [
			{ kind: Board.name, familyMembers: "all" },
			{ kind: Login.name, familyMembers: "all" },
			{ kind: Machine.name, familyMembers: "all" },
			// `things.pi` is made by its plugin only; a plain workspace holds the rest.
			{ kind: WORKSPACE_KIND, familyMembers: [TestLeaf.name, TestSession.name, Plain.name] },
		]);
		assert.deepEqual(asPerson(rows({ "person/kim": [MAKE_ANY] })), []);
	});

	it("takes what a party's withheld ticks cover from it: a member under a wildcard drops only it", () => {
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Machine)] }, { everyone: [makeTick(Machine, Ssh)] })), [
			{ kind: Machine.name, familyMembers: [Device.name] },
		]);
		// A withheld kind under the wildcard drops the kind; a withheld wildcard under a kind drops it too.
		assert.ok(!mayMake(asPerson(rows({ everyone: [MAKE_ANY] }, { everyone: [makeTick(Board)] })), Board));
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Board)] }, { everyone: [MAKE_ANY] })), []);
		// Another party's route still offers it: withheld rows count per party.
		assert.deepEqual(
			asPerson(
				rows({ everyone: [makeTick(Board)], "person/ada": [makeTick(Board)] }, { everyone: [makeTick(Board)] }),
			),
			[{ kind: Board.name, familyMembers: "all" }],
		);
		// Withheld from the named party: by every route (item 106).
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Board)] }, { "person/ada": [MAKE_ANY] })), []);
	});

	it("is capped by the kind's and each member's makers, and for an agent by the kinds that give agents a tick", () => {
		const agent = (r: MakeRows) => makesOf(r, ["agent/s", "agents"], "agent/s", "agent", Plain.name, CATALOG);
		// The login and `test.ssh` are people's; the tools only their plugin's.
		assert.deepEqual(agent(rows({ agents: [MAKE_ANY] })), [
			{ kind: Board.name, familyMembers: "all" },
			{ kind: Machine.name, familyMembers: [Device.name] },
			{ kind: WORKSPACE_KIND, familyMembers: [TestLeaf.name, TestSession.name] },
		]);
		// A kind with no tick for agents (decision 168): a person's offer has it, an agent's never.
		const Notebook = defineThingFamily("test.peoples", {
			version: 1,
			makers: "anyone",
			ticks: { read: { label: { namespace: "test", key: "read", params: [] }, for: "people" } },
			familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
		});
		const Only = Notebook.familyMember("test.only", {
			version: 1,
			makers: "anyone",
			config: obj({}),
			input: obj({}),
		});
		const kinds = new Map([...KINDS, [Notebook.name, item(Notebook.info)]]);
		const table = members();
		const withNotebook = new Map([
			...table,
			[
				Notebook.name,
				new Map([
					[
						Only.name,
						item<FamilyMemberEntry>({
							family: Notebook.name,
							familyMember: Only.name,
							data: Only.data,
							part: {},
						}),
					],
				]),
			],
		]);
		const catalog = catalogOf(kinds, withNotebook);
		const r = rows({ agents: [makeTick(Notebook)], everyone: [makeTick(Notebook)] });
		assert.deepEqual(makesOf(r, ["agent/s", "agents"], "agent/s", "agent", Plain.name, catalog), []);
		assert.deepEqual(makesOf(r, ["everyone"], undefined, "person", Plain.name, catalog), [
			{ kind: Notebook.name, familyMembers: "all" },
		]);
		// A family only people make caps a member anyone makes: an agent never gets it.
		const Crew = defineThingFamily("test.crew", {
			version: 1,
			makers: "people",
			ticks: { use: { label: { namespace: "test", key: "use", params: [] } } },
			familyMembers: familyMemberParts<{ server: object; worker: object; page: object }>(),
		});
		const Hand = Crew.familyMember("test.hand", { version: 1, makers: "anyone", config: obj({}), input: obj({}) });
		const entry = item<FamilyMemberEntry>({ family: Crew.name, familyMember: Hand.name, data: Hand.data, part: {} });
		const withCrew = catalogOf(
			new Map([...KINDS, [Crew.name, item(Crew.info)]]),
			new Map([...table, [Crew.name, new Map([[Hand.name, entry]])]]),
		);
		const crew = rows({ agents: [makeTick(Crew)], everyone: [makeTick(Crew)] });
		assert.deepEqual(makesOf(crew, ["agent/s", "agents"], "agent/s", "agent", Plain.name, withCrew), []);
		assert.deepEqual(makesOf(crew, ["everyone"], undefined, "person", Plain.name, withCrew), [
			{ kind: Crew.name, familyMembers: "all" },
		]);
	});

	it("offers no workspace member in a leaf, honours `madeIn`, and offers only installed members", () => {
		const all = rows({ everyone: [MAKE_ANY] });
		assert.ok(!mayMake(asPerson(all, TestLeaf.name), WorkspaceKind));
		assert.ok(mayMake(asPerson(all, TestLeaf.name), Board));
		const withArea = catalogOf(KINDS, members(TestArea));
		const inPlain = makesOf(all, ["everyone"], undefined, "person", Plain.name, withArea);
		const inPi = makesOf(all, ["everyone"], undefined, "person", Pi.name, withArea);
		assert.ok(mayMake(inPlain, WorkspaceKind, TestArea) && !mayMake(inPi, WorkspaceKind, TestArea));
		// Not installed: never offered, whatever the ticks name.
		assert.ok(!mayMake(asPerson(rows({ everyone: [makeTick(WorkspaceKind, TestArea)] })), WorkspaceKind));
		// A workspace whose family member is not installed may be a leaf: it holds no workspaces.
		assert.ok(!mayMake(asPerson(all, "test.gone"), WorkspaceKind));
	});

	it("answers `mayMake` for a kind, and for a family member", () => {
		const makes = asPerson(rows({ everyone: [makeTick(Machine, Device)] }));
		assert.ok(mayMake(makes, Machine) && mayMake(makes, Machine, Device) && !mayMake(makes, Machine, Ssh));
		assert.ok(!mayMake(makes, Board) && mayMake([{ kind: Board.name, familyMembers: "all" }], Board));
		// A member names its own family: another kind's member is no member of this one (types).
		// @ts-expect-error `test.device`'s member for the board
		assert.equal(makeTick(Board, Device), "@make:test.board/test.device");
	});

	it("gives an owner every pair the ceiling admits for people, one value per catalog and workspace member", () => {
		const owner = CATALOG.ownerMakes(Plain.name);
		assert.equal(CATALOG.ownerMakes(Plain.name), owner);
		assert.deepEqual(owner, asPerson(rows({ everyone: [MAKE_ANY] })));
	});
});

describe("comparing", () => {
	it("catalogs and offers field by field", () => {
		assert.ok(sameCatalog(CATALOG, catalogOf(KINDS, members())));
		assert.ok(!sameCatalog(CATALOG, catalogOf(KINDS, members(TestArea))));
		const one = asPerson(rows({ everyone: [makeTick(Machine, Ssh)] }));
		assert.ok(sameMakes(one, asPerson(rows({ everyone: [makeTick(Machine, Ssh)] }))));
		assert.ok(!sameMakes(one, asPerson(rows({ everyone: [makeTick(Machine)] }))));
	});
});
