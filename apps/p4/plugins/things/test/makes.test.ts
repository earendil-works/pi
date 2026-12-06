// `makes` (`makes.ts`, target §8; decisions 114, 168, 170), the rule alone over hand-made rows and a catalog of the
// test kinds: the Make ticks' names and what each covers (`@make:*` every kind, `@make:<kind>` that kind,
// `@make:<interface>` every kind implementing it); a party's withheld ticks take what they cover from it (an exact kind
// withheld under its interface drops only it), a tick withheld from the named party by every route; the ceiling (the
// kind's `makers`, an agent only kinds that give agents a tick, a leaf holds no workspaces, `madeIn`, only registered
// workspace kinds); `makes` a sorted list of kind names; `mayMake`; the owner's offer kept per catalog; catalogs and
// offers compared field by field.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type KindName, oneOf, type PartyKey, plugin, type TableItem } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { AGENTS, EVERYONE, partyKey } from "../contract.ts";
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
	ownerMakesOf,
	sameCatalog,
	sameMakes,
} from "../makes.ts";
import type { Counted } from "../rules.ts";
import { Pi, Plain, type WorkspaceKindInfo } from "../workspace.ts";
import { Board, Login, TestArea, TestLeaf, TestSession, Tools } from "./kinds.ts";

const testNames = plugin("test");

const label = (key: string) => ({ namespace: "test", key, params: [] });

/** A machine interface (Use for agents), and two kinds implementing it: one anyone makes, one only people make. */
const Machine = testNames.interface("machine", {
	version: 1,
	state: { status: oneOf("ready", "unavailable") },
	ticks: { use: { label: label("use"), for: "agents" } },
});
const Device = testNames.thing("device", { implements: Machine, version: 1, makers: "anyone", ticks: {} });
const Ssh = testNames.thing("ssh", { implements: Machine, version: 1, makers: "people", ticks: {} });

const item = <T>(value: T, plugin = "test"): TableItem<T> => ({ plugin, value });

/**
 * The kinds' table: the board (anyone), the login (people), the tools (plugin), the machines, the workspace contract.
 */
const KINDS = new Map<KindName, TableItem<KindInfo>>([
	[Board.name, item(Board.info)],
	[Login.name, item(Login.info)],
	[Tools.name, item(Tools.info)],
	[Device.name, item(Device.info)],
	[Ssh.name, item(Ssh.info)],
]);

/** The registered workspace kinds: Pi, plain, the leaf, the session, and `test.area` only when asked. */
function workspaceKinds(...more: { readonly name: KindName; readonly info: WorkspaceKindInfo }[]) {
	return new Map([Pi, Plain, TestLeaf, TestSession, ...more].map((kind) => [kind.name, item(kind.info)] as const));
}

const CATALOG = catalogOf(KINDS, workspaceKinds(), new Map());

/** Rows of Make ticks: `given` and `withheld` by party key. */
function rows(given: Record<string, string[]>, withheld: Record<string, string[]> = {}): MakeRows {
	// The record's keys are party keys (`everyone`, `person/ada`): `Object.entries` gives them back as text.
	const of = (by: Record<string, string[]>) =>
		new Map(Object.entries(by).map(([party, ticks]) => [party as PartyKey, new Set(ticks)]));
	return { given: of(given), withheld: of(withheld) };
}

/** Whom a person, an agent or nobody named counts as: these parties, their named one. */
const counted = (parties: PartyKey[], named?: PartyKey): Counted => ({
	parties,
	plain: parties,
	named,
	guests: [],
	agent: named?.startsWith("agent/") === true,
});

/** What a person counted as Everyone and themselves may make in a plain workspace with these rows. */
const asPerson = (r: MakeRows, here = Plain.name) =>
	makesOf(
		r,
		counted(
			[partyKey({ kind: "person", person: ids.person("ada") }), EVERYONE],
			partyKey({ kind: "person", person: ids.person("ada") }),
		),
		"person",
		here,
		CATALOG,
		[],
	);

describe("Make ticks' names", () => {
	it("are reserved and built by the helpers: every kind, a kind, a workspace kind, an interface", () => {
		assert.equal(MAKE_ANY, "@make:*");
		assert.equal(makeTick(Board), "@make:test.board");
		assert.equal(makeTick(TestLeaf), "@make:test.leaf");
		assert.equal(makeTick(Machine), "@make:test.machine");
		assert.ok(isMakeTick(makeTick(Board)) && !isMakeTick("make") && !isMakeTick("link"));
		assert.deepEqual(makeTickTarget(MAKE_ANY), { kind: "any" });
		assert.deepEqual(makeTickTarget(makeTick(Machine)), { kind: "name", name: Machine.name });
	});
});

describe("what a caller may make", () => {
	it("follows exact, interface and wildcard Make ticks", () => {
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Board)] })), [Board.name]);
		assert.deepEqual(asPerson(rows({ [partyKey({ kind: "person", person: ids.person("ada") })]: [makeTick(Ssh)] })), [
			Ssh.name,
		]);
		// An interface's tick covers every kind implementing it.
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Machine)] })), [Device.name, Ssh.name]);
		assert.deepEqual(asPerson(rows({ everyone: [MAKE_ANY] })), [
			// Sorted by name: the things plugin's `@…` first. Its Pi is made by its plugin only; the workspace contract's
			// own entry is no kind anyone makes.
			Plain.name,
			Board.name,
			Device.name,
			TestLeaf.name,
			Login.name,
			TestSession.name,
			Ssh.name,
		]);
		assert.deepEqual(asPerson(rows({ [partyKey({ kind: "person", person: ids.person("kim") })]: [MAKE_ANY] })), []);
	});

	it("takes what a party's withheld ticks cover from it: an exact kind withheld under its interface drops only it", () => {
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Machine)] }, { everyone: [makeTick(Ssh)] })), [Device.name]);
		// A withheld interface under the wildcard drops its kinds.
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Device)] }, { everyone: [makeTick(Machine)] })), []);
		assert.ok(!mayMake(asPerson(rows({ everyone: [MAKE_ANY] }, { everyone: [makeTick(Board)] })), Board));
		assert.deepEqual(asPerson(rows({ everyone: [makeTick(Board)] }, { everyone: [MAKE_ANY] })), []);
		// Another party's route still offers it: withheld rows count per party.
		assert.deepEqual(
			asPerson(
				rows(
					{
						everyone: [makeTick(Board)],
						[partyKey({ kind: "person", person: ids.person("ada") })]: [makeTick(Board)],
					},
					{ everyone: [makeTick(Board)] },
				),
			),
			[Board.name],
		);
		// Withheld from the named party: by every route (item 106).
		assert.deepEqual(
			asPerson(
				rows(
					{ everyone: [makeTick(Board)] },
					{ [partyKey({ kind: "person", person: ids.person("ada") })]: [MAKE_ANY] },
				),
			),
			[],
		);
	});

	it("is capped by each kind's makers, and for an agent by the kinds that give agents a tick", () => {
		const agent = (r: MakeRows) =>
			makesOf(
				r,
				counted(
					[partyKey({ kind: "agent", session: ids.session("s") }), AGENTS],
					partyKey({ kind: "agent", session: ids.session("s") }),
				),
				"agent",
				Plain.name,
				CATALOG,
				[],
			);
		// The login and `test.ssh` are people's; the tools only their plugin's.
		assert.deepEqual(agent(rows({ agents: [MAKE_ANY] })), [Board.name, Device.name, TestLeaf.name, TestSession.name]);
		// A kind with no tick for agents (decision 168): a person's offer has it, an agent's never.
		const Notebook = testNames.thing("peoples", {
			version: 1,
			makers: "anyone",
			ticks: { read: { label: label("read"), for: "people" } },
		});
		const catalog = catalogOf(new Map([...KINDS, [Notebook.name, item(Notebook.info)]]), workspaceKinds(), new Map());
		const r = rows({ agents: [makeTick(Notebook)], everyone: [makeTick(Notebook)] });
		assert.deepEqual(
			makesOf(
				r,
				counted(
					[partyKey({ kind: "agent", session: ids.session("s") }), AGENTS],
					partyKey({ kind: "agent", session: ids.session("s") }),
				),
				"agent",
				Plain.name,
				catalog,
				[],
			),
			[],
		);
		assert.deepEqual(makesOf(r, counted([EVERYONE]), "person", Plain.name, catalog, []), [Notebook.name]);
		// An interface's tick caps each kind of it by its own makers: an agent gets the device, never the ssh host.
		assert.deepEqual(agent(rows({ agents: [makeTick(Machine)] })), [Device.name]);
	});

	it("offers no workspace kind in a leaf, honours `madeIn`, and offers only registered workspace kinds", () => {
		const all = rows({ everyone: [MAKE_ANY] });
		assert.ok(!mayMake(asPerson(all, TestLeaf.name), Plain));
		assert.ok(mayMake(asPerson(all, TestLeaf.name), Board));
		const withArea = catalogOf(KINDS, workspaceKinds(TestArea), new Map());
		const inPlain = makesOf(all, counted([EVERYONE]), "person", Plain.name, withArea, []);
		const inPi = makesOf(all, counted([EVERYONE]), "person", Pi.name, withArea, []);
		assert.ok(mayMake(inPlain, TestArea) && !mayMake(inPi, TestArea));
		// Not registered: never offered, whatever the ticks name.
		assert.ok(!mayMake(asPerson(rows({ everyone: [makeTick(TestArea)] })), TestArea));
		// A workspace whose kind is not registered may be a leaf: it holds no workspaces.
		assert.ok(!mayMake(asPerson(all, ids.kind("test.gone")), Plain));
	});

	it("answers `mayMake` for a kind", () => {
		const makes = asPerson(rows({ everyone: [makeTick(Device)] }));
		assert.ok(mayMake(makes, Device) && !mayMake(makes, Ssh) && !mayMake(makes, Board));
	});

	it("gives an owner every kind the ceiling admits for people, one value per catalog and workspace kind", () => {
		const owner = CATALOG.ownerMakes(Plain.name);
		assert.equal(CATALOG.ownerMakes(Plain.name), owner);
		assert.deepEqual(owner, asPerson(rows({ everyone: [MAKE_ANY] })));
	});
});

describe("the meaning rules in what a caller may make (ERNDL-1247)", () => {
	it("a ✕ on the Agents row vetoes a Make tick for every agent route, a named agent's row too", () => {
		const r = rows(
			{
				[partyKey({ kind: "agent", session: ids.session("s") })]: [makeTick(Board)],
				agents: [MAKE_ANY],
				[partyKey({ kind: "person", person: ids.person("ada") })]: [makeTick(Board)],
			},
			{ agents: [makeTick(Board)] },
		);
		const made = makesOf(
			r,
			counted(
				[partyKey({ kind: "agent", session: ids.session("s") }), AGENTS],
				partyKey({ kind: "agent", session: ids.session("s") }),
			),
			"agent",
			Plain.name,
			CATALOG,
			[],
		);
		assert.ok(!mayMake(made, Board));
		assert.ok(mayMake(made, TestLeaf));
		// A person is untouched by it.
		const ada = makesOf(
			r,
			counted(
				[partyKey({ kind: "person", person: ids.person("ada") }), EVERYONE],
				partyKey({ kind: "person", person: ids.person("ada") }),
			),
			"person",
			Plain.name,
			CATALOG,
			[],
		);
		assert.ok(mayMake(ada, Board));
	});

	it("an owner's withheld Make rows take those kinds from an owner's makes", () => {
		assert.ok(mayMake(ownerMakesOf(CATALOG, Plain.name, undefined), Board));
		const made = ownerMakesOf(CATALOG, Plain.name, new Set([makeTick(Board)]));
		assert.ok(!mayMake(made, Board) && mayMake(made, Login));
	});

	it("a Guests group's Make follows what Everyone may make, kind by kind: a wildcard, an interface, exceptions", () => {
		const guest: Counted = {
			parties: [partyKey({ kind: "group", group: ids.group("guests") })],
			plain: [],
			named: partyKey({ kind: "person", person: ids.person("bo") }),
			guests: [partyKey({ kind: "group", group: ids.group("guests") })],
			agent: false,
		};
		const made = (r: MakeRows, guests: string[]) => makesOf(r, guest, "person", Plain.name, CATALOG, guests);
		const any = rows({ everyone: [MAKE_ANY] });
		assert.ok(mayMake(asPerson(any), Board));
		assert.deepEqual(made(any, [makeTick(Board)]), [Board.name]);
		// An interface default, Everyone's wildcard: every kind of it Everyone may make.
		assert.deepEqual(made(any, [makeTick(Machine)]), [Device.name, Ssh.name].sort());
		// Everyone may make everything but the board: the guests' board default gives nothing.
		const butBoard = rows({ everyone: [MAKE_ANY] }, { everyone: [makeTick(Board)] });
		assert.deepEqual(made(butBoard, [makeTick(Board)]), []);
		// The guests' route is never more than Everyone's.
		for (const r of [any, butBoard, rows({ everyone: [makeTick(Login)] })]) {
			const everyone = makesOf(
				r,
				{ ...guest, parties: [EVERYONE], plain: [EVERYONE], guests: [] },
				"person",
				Plain.name,
				CATALOG,
				[],
			);
			for (const kind of made(r, [MAKE_ANY])) assert.ok(everyone.includes(kind), kind);
		}
	});

	it("a Guests group makes what its workspace kind's guests defaults name where Everyone may", () => {
		const guest: Counted = {
			parties: [partyKey({ kind: "group", group: ids.group("guests") })],
			plain: [],
			named: partyKey({ kind: "person", person: ids.person("bo") }),
			guests: [partyKey({ kind: "group", group: ids.group("guests") })],
			agent: false,
		};
		const everyone = rows({ everyone: [MAKE_ANY, makeTick(Board)] });
		assert.ok(mayMake(makesOf(everyone, guest, "person", Plain.name, CATALOG, [makeTick(Board)]), Board));
		// Everyone may not make a board here: neither may the guests, whatever their defaults name.
		const none = rows({ everyone: [makeTick(Login)] });
		assert.ok(!mayMake(makesOf(none, guest, "person", Plain.name, CATALOG, [makeTick(Board)]), Board));
		// Not counted through a Guests group: the defaults give nothing.
		const notGuest: Counted = { ...guest, plain: guest.parties, guests: [] };
		assert.ok(!mayMake(makesOf(everyone, notGuest, "person", Plain.name, CATALOG, [makeTick(Board)]), Board));
	});

	it("splits a guest's parties once: plain groups add no reads of the Guests groups, per kind (Astra)", () => {
		/** How often a Make answer reads the Guests groups' list, for 4 Guests groups and `plain` other groups. */
		const reads = (plain: number) => {
			const guestKeys = Array.from({ length: 4 }, (_, i) =>
				partyKey({ kind: "group", group: ids.group(`guests${i}`) }),
			);
			const plainKeys = Array.from({ length: plain }, (_, i) =>
				partyKey({ kind: "group", group: ids.group(`plain${i}`) }),
			);
			let read = 0;
			const guests = new Proxy(guestKeys, {
				get: (list, key, receiver) => {
					if (typeof key === "string" && /^\d+$/.test(key)) read++;
					return Reflect.get(list, key, receiver);
				},
			});
			const parties = [...guestKeys, ...plainKeys, partyKey({ kind: "person", person: ids.person("bo") })];
			const who: Counted = {
				parties,
				plain: [...plainKeys, partyKey({ kind: "person", person: ids.person("bo") })],
				named: partyKey({ kind: "person", person: ids.person("bo") }),
				guests,
				agent: false,
			};
			makesOf(rows({ everyone: [MAKE_ANY] }), who, "person", Plain.name, CATALOG, [makeTick(Board)]);
			return read;
		};
		assert.equal(reads(13), reads(1), "12 more plain groups read the Guests groups no more often");
	});

	it("a Guests group's own Make rows add to its defaults or withhold one, capped by what Everyone may make", () => {
		const guest: Counted = {
			parties: [partyKey({ kind: "group", group: ids.group("guests") })],
			plain: [],
			named: partyKey({ kind: "person", person: ids.person("bo") }),
			guests: [partyKey({ kind: "group", group: ids.group("guests") })],
			agent: false,
		};
		const made = (r: MakeRows, guests: string[]) => makesOf(r, guest, "person", Plain.name, CATALOG, guests);
		// Given on the Guests row, Everyone may make it: made.
		assert.deepEqual(
			made(
				rows({
					everyone: [MAKE_ANY],
					[partyKey({ kind: "group", group: ids.group("guests") })]: [makeTick(Login)],
				}),
				[],
			),
			[Login.name],
		);
		// Given on the Guests row, Everyone may not: capped.
		assert.deepEqual(
			made(
				rows({
					everyone: [makeTick(Board)],
					[partyKey({ kind: "group", group: ids.group("guests") })]: [makeTick(Login)],
				}),
				[],
			),
			[],
			"the Guests row's Make is capped by what Everyone may make",
		);
		// A default withheld on the Guests row: gone, though Everyone may make it.
		const withheld = rows(
			{ everyone: [MAKE_ANY] },
			{ [partyKey({ kind: "group", group: ids.group("guests") })]: [makeTick(Board)] },
		);
		assert.deepEqual(made(withheld, [makeTick(Board)]), []);
	});
});

describe("comparing", () => {
	it("catalogs and offers field by field", () => {
		assert.ok(sameCatalog(CATALOG, catalogOf(KINDS, workspaceKinds(), new Map())));
		assert.ok(!sameCatalog(CATALOG, catalogOf(KINDS, workspaceKinds(TestArea), new Map())));
		const one = asPerson(rows({ everyone: [makeTick(Ssh)] }));
		assert.ok(sameMakes(one, asPerson(rows({ everyone: [makeTick(Ssh)] }))));
		assert.ok(!sameMakes(one, asPerson(rows({ everyone: [makeTick(Machine)] }))));
	});
});
