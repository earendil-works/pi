// The computed lists on the server (`list-objects.ts`, `list-rows.ts`, the World's sources in `world-rows.ts`; target
// §14): a person present in a workspace holds its things (let in only; kept nearest last; where each comes from under
// the hidden-names rule; hidden ones for a Hide holder only), its management listing (bare rows for Hide, Link and
// Manage ticks holders, `onlyHere` for a Link holder), what they may link there (Link above and here, searched by word
// starts) and its people (a guest's own row and the owners'; hidden ones for a Manage people holder; every owner from
// Pi, never hidden; an agent named only for a caller present in its session); a caller not present is denied; a grant
// or a rename changes a held list live, in its commit; a commit recomputes only the lists of the workspaces it reaches;
// a fixed thing's rows are marked `fixed`, a plain thing's not.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Contract,
	type Ctx,
	BACKGROUND_CONTEXT as context,
	LinkableList,
	ManagedThingsList,
	type P4Principal,
	type PartyKey,
	PeopleList,
	type PersonId,
	type Reference,
	type ThingId,
	ThingsList,
	until,
	WhoMay,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { within } from "../../../test/until.ts";
import { ThingsStore, WorkspaceKinds } from "../contract.server.ts";
import { managedByKey, NO_KIND, type Party, partyKey, type Source, sessionOf, sourceKey } from "../contract.ts";
import { compareNames } from "../fold.ts";
import { hereOf, peopleList, peopleOf } from "../list-rows.ts";
import { type ThingListRow, ThingRowOrder } from "../lists.ts";
import { NOT_ASKED } from "../locate.ts";
import { locatedOf } from "../located.ts";
import { thingsPlugin } from "../plugin.ts";
import { NO_PARENT } from "../tables.ts";
import type { World as Engine } from "../world.ts";
import { Board, FIXED_FACET, TestCrew, TestRoom } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test") };

/** A person's row as a probe writes it straight into the table (its name and owner flag set per row). */
const PROBE_BY = { kind: "plugin", plugin: ids.plugin("test") } as const;
const PROBE_PERSON = {
	person: ids.person(""),
	name: "",
	owner: 0,
	madeBy: PROBE_BY,
	madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test") }),
} as const;

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace(
		{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by: BY },
		context,
	);

const board = (workspace: WorkspaceId, name: string) =>
	store.make({ kind: Board.name, workspace, name, input: {}, by: BY }, context);

/** A person put into `workspace` (when given): their principal and party. */
async function person(name: string, workspace?: WorkspaceId) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (workspace !== undefined) await store.putParty({ workspace, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", person: id, name };
	return { principal, party, id, caller: { kind: "person", person: id } as const };
}

/** Gives `party` the workspace ticks `ticks` at `workspace` itself. */
const give = (workspace: WorkspaceId, party: Party, ticks: readonly string[]) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives: true })) },
		context,
	);

/** A list object as a page holds it (every list object has `ThingsList`'s shape), and its rows now. */
type Held<R> = { readonly ref: Reference<typeof ThingsList>; rows(): readonly R[] };

/**
 * Runs `fn` as `principal` holding list object `List` with `params`, its list followed; its rows as a page orders a
 * whole list (hidden last, unnamed agents after the named rows, then by folded name: `compareNames`).
 */
function holding<R>(
	principal: P4Principal,
	List: Contract,
	params: Record<string, unknown>,
	fn: (held: Held<R>, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = (await ctx.get(List as typeof ThingsList, params as never, {
				readyTimeout: 500,
			})) as unknown as Reference<typeof ThingsList>;
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the whole list", ctx));
			await fn({ ref, rows: () => [...(ref.list.value.rows as unknown as readonly R[])].sort(pageOrder) }, ctx);
		},
		context,
		{ principal },
	);
}

/** A whole list's order on the page: hidden rows last, unnamed agents after the named rows, then by folded name. */
function pageOrder(a: unknown, b: unknown): number {
	const x = a as Parameters<typeof compareNames>[0] & { readonly hidden?: boolean; readonly unnamed?: boolean };
	const y = b as typeof x;
	if ((x.hidden ?? false) !== (y.hidden ?? false)) return x.hidden === true ? 1 : -1;
	if ((x.unnamed ?? false) !== (y.unnamed ?? false)) return x.unnamed === true ? 1 : -1;
	return compareNames(x, y);
}

/** The names of `rows`, in their order. */
const names = (rows: readonly { readonly name: string }[]) => rows.map(({ name }) => name);

describe("a workspace's things", () => {
	it("lists what the caller is let in on, each from where it is linked (an id on their own path)", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", deploy);
		await board(pi, "zebra");
		await board(team, "Apple");
		await board(deploy, "Ärger");
		await holding<{ name: string; from: unknown; letIn: boolean }>(
			ann.principal,
			ThingsList,
			{ workspace: deploy, kind: NO_KIND, from: "" },
			async (held) => {
				assert.deepEqual(names(held.rows()), ["Apple", "Ärger", "zebra"]);
				// Linked in Team and Pi: workspaces on Ann's own path (inert for her), named by id; Deploy's own: null.
				assert.deepEqual(
					held.rows().map(({ from }) => from),
					[team, null, pi],
				);
				assert.ok(held.rows().every(({ letIn }) => letIn));
			},
		);
		// Filtered by where they come from: linked here, or from above.
		for (const [from, shown] of [
			["here", ["Ärger"]],
			["above", ["Apple", "zebra"]],
		] as const) {
			await holding<{ name: string }>(
				ann.principal,
				ThingsList,
				{ workspace: deploy, kind: NO_KIND, from },
				async (held) => {
					assert.deepEqual(names(held.rows()), shown, from);
				},
			);
		}
	});

	it("denies a caller not present in the workspace", async () => {
		const team = await plain(pi, "Team");
		const bob = await person("Bob");
		await assert.rejects(
			holding(bob.principal, ThingsList, { workspace: team, kind: NO_KIND, from: "" }, async () => {}),
			/denied|not/i,
		);
	});
});

describe("hidden things, the management listing, what may be linked", () => {
	it("shows a thing hidden here to a Hide holder only, last, as they would be let in on it if shown", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await give(team, ann.party, ["hide"]);
		const shown = await board(pi, "shown");
		const hidden = await board(pi, "hidden");
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: hidden }, shown: false }, context);
		const rows = async (who: P4Principal) => {
			let seen: readonly { thing: ThingId; hidden: boolean }[] = [];
			await holding<{ thing: ThingId; hidden: boolean }>(
				who,
				ThingsList,
				{ workspace: team, kind: NO_KIND, from: "" },
				async (held) => {
					seen = held.rows();
				},
			);
			return seen.map(({ thing, hidden }) => [thing, hidden]);
		};
		assert.deepEqual(await rows(ann.principal), [
			[shown, false],
			[hidden, true],
		]);
		assert.deepEqual(await rows(bob.principal), [[shown, false]]);
	});

	it("gives a Link holder bare rows of what they aren't let in on, and onlyHere for a thing linked only here", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await give(team, ann.party, ["link"]);
		const open = await board(team, "open");
		const closed = await board(team, "closed");
		// Nobody but the owner is let in on `closed`: Everyone's default Read withheld at its link.
		await store.setTicks(
			{
				source: BY,
				ticks: [{ workspace: team, thing: closed, party: { kind: "everyone" }, tick: "read", gives: false }],
			},
			context,
		);
		const managed = async (who: P4Principal) => {
			let seen: readonly { thing: ThingId; letIn: boolean; onlyHere: boolean }[] = [];
			await holding<{ thing: ThingId; letIn: boolean; onlyHere: boolean }>(
				who,
				ManagedThingsList,
				{ workspace: team, kind: NO_KIND, from: "" },
				async (held) => {
					seen = held.rows();
				},
			);
			return seen.map(({ thing, letIn, onlyHere }) => [thing, letIn, onlyHere]);
		};
		assert.deepEqual(await managed(ann.principal), [
			[closed, false, true],
			[open, true, true],
		]);
		assert.deepEqual(await managed(bob.principal), [[open, true, false]]);
	});

	it("offers to link what comes down from where the caller has Link, whole and live", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		await give(team, ann.party, ["link"]);
		await give(deploy, ann.party, ["link"]);
		await board(team, "Leo's Wish list");
		await board(team, "Shopping");
		await board(pi, "From Pi");
		await board(deploy, "Linked here");
		// Present in Pi and let in on its board there, but with no Link in Pi: not hers to link.
		await store.putParty({ workspace: pi, party: ann.party, source: BY }, context);
		await holding<{ name: string }>(
			ann.principal,
			LinkableList,
			{ workspace: deploy, kind: NO_KIND },
			async (held, ctx) => {
				// Not Pi's (no Link there), not Deploy's own (linked here already).
				assert.deepEqual(names(held.rows()), ["Leo's Wish list", "Shopping"]);
				// Live: a thing made above comes in, its row told in its commit.
				await board(team, "Wild lilies");
				await until(held.ref.list, (list) => list.rows.length === 3, within("the new board", ctx));
				assert.deepEqual(names(held.rows()), ["Leo's Wish list", "Shopping", "Wild lilies"]);
			},
		);
	});
});

describe("a workspace's things, nearest last", () => {
	/** The idList of `held`'s rows in the order the World keeps them (not the page's by name). */
	const kept = (held: Held<{ thing: ThingId }>) => held.ref.list.value.rows.map(({ thing }) => thing);

	it("lists the farthest above first, then down the path, the things linked here last, ties by key", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", pi);
		const far = await board(pi, "zebra");
		const near = await board(team, "Apple");
		const nearToo = await board(team, "Banana");
		const here = await board(deploy, "Here");
		await holding<{ thing: ThingId }>(
			ann.principal,
			ThingsList,
			{ workspace: deploy, kind: NO_KIND, from: "" },
			async (held) => {
				assert.deepEqual(kept(held), [far, ...[near, nearToo].sort(), here]);
			},
		);
	});

	// Opus S1 = Astra 3, round 2: the rows' order was a comparator beside a member declaring key order.
	it("keeps its rows in its member's declared order, each row's level its workspace's depth (Pi 0)", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", pi);
		const far = await board(pi, "zzz");
		const near = await board(team, "mmm");
		const here = await board(deploy, "aaa");
		await holding<ThingListRow>(
			ann.principal,
			ThingsList,
			{ workspace: deploy, kind: NO_KIND, from: "" },
			async (held) => {
				const rows = held.ref.list.value.rows as readonly ThingListRow[];
				assert.deepEqual(
					rows.map(({ thing, level }) => [thing, level]),
					[
						[far, 0],
						[near, 1],
						[here, 2],
					],
				);
				assert.deepEqual(
					[...rows].sort((a, b) => ThingRowOrder.compare(a, b)),
					rows,
				);
			},
		);
	});

	// api-guide's should and nit, round 2: nearest last everywhere a thing list has an origin.
	it("orders the management listing and the linkable list nearest last too", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", pi);
		for (const at of [pi, team, deploy]) await give(at, ann.party, ["link"]);
		// Four things a level, so their idList' order is nearly never the levels' (the order by key alone fails here).
		const four = async (at: WorkspaceId) => {
			const idList: string[] = [];
			for (const name of ["a", "b", "c", "d"]) idList.push(await board(at, name));
			return idList.sort();
		};
		const far = await four(pi);
		const near = await four(team);
		const here = await four(deploy);
		await holding<{ thing: ThingId }>(
			ann.principal,
			ManagedThingsList,
			{ workspace: deploy, kind: NO_KIND, from: "" },
			async (held) => assert.deepEqual(kept(held), [...far, ...near, ...here]),
		);
		await holding<{ thing: ThingId }>(
			ann.principal,
			LinkableList,
			{ workspace: deploy, kind: NO_KIND },
			async (held) => assert.deepEqual(kept(held), [...far, ...near]),
		);
	});

	it("moves a thing to the end, live, when it is linked here, nearer than where it came from", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", pi);
		const far = await board(pi, "Far");
		const near = await board(team, "Near");
		await holding<{ thing: ThingId }>(
			ann.principal,
			ThingsList,
			{ workspace: deploy, kind: NO_KIND, from: "" },
			async (held, ctx) => {
				assert.deepEqual(kept(held), [far, near]);
				await store.link({ workspace: deploy, thing: far }, context);
				await until(held.ref.list, (list) => list.rows.at(-1)?.thing === far, within("linked here", ctx));
				assert.deepEqual(kept(held), [near, far]);
			},
		);
	});

	it("shows no thing the reader isn't let in on", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const open = await board(team, "Open");
		const closed = await board(team, "Closed");
		await store.setTicks(
			{
				source: BY,
				ticks: [{ workspace: team, thing: closed, party: { kind: "everyone" }, tick: "read", gives: false }],
			},
			context,
		);
		await holding<{ thing: ThingId }>(
			ann.principal,
			ThingsList,
			{ workspace: team, kind: NO_KIND, from: "" },
			async (held) => assert.deepEqual(kept(held), [open]),
		);
	});
});

describe("a workspace's people", () => {
	it("lists the parties present, a guest their own row only, hidden ones for a Manage people holder", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await give(deploy, ann.party, ["managePeople"]);
		await store.setSwitch({ workspace: deploy, item: { kind: "party", party: bob.party }, shown: false }, context);
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy }, outside: true },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.id, source: BY }, context);
		await store.putParty({ workspace: deploy, party: { kind: "group", group: guests }, source: BY }, context);
		const people = async (who: P4Principal) => {
			let seen: readonly { name: string; hidden: boolean; owner: boolean }[] = [];
			await holding<{ name: string; hidden: boolean; owner: boolean }>(
				who,
				PeopleList,
				{ workspace: deploy },
				async (held) => {
					seen = held.rows();
				},
			);
			return seen.map(({ name, hidden, owner }) => `${name}${hidden ? " (hidden)" : ""}${owner ? " (owner)" : ""}`);
		};
		// The store's owner (the machine's user), renamed apart from Ann: listed for everyone, a guest included.
		await store.renamePerson({ person: (await store.machineOwner({}, context)).person, name: "Olga" }, context);
		assert.deepEqual(await people(ann.principal), ["Ann", "Guests", "Olga (owner)", "Bob (hidden)"]);
		assert.deepEqual(await people(kim.principal), ["Kim", "Olga (owner)"], "a guest: their own row and the owners'");
		// Without Manage people there, no hidden rows.
		const lea = await person("Lea", deploy);
		assert.deepEqual(await people(lea.principal), ["Ann", "Guests", "Lea", "Olga (owner)"]);
	});

	it("names a session's agent only for a caller present in that session", async () => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Fix the login");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await store.putParty({ workspace: session, party: ann.party, source: BY }, context);
		await store.setSwitch({ workspace: session, item: { kind: "party", party: bob.party }, shown: false }, context);
		await store.putParty(
			{ workspace: team, party: { kind: "agent", session: sessionOf(session) }, source: BY },
			context,
		);
		const labels = async (who: P4Principal) => {
			let seen: readonly { partyKey: PartyKey; name: string }[] = [];
			await holding<{ partyKey: PartyKey; name: string }>(who, PeopleList, { workspace: team }, async (held) => {
				seen = held.rows();
			});
			return seen.filter(({ partyKey }) => partyKey.startsWith("agent/")).map(({ name }) => name);
		};
		assert.deepEqual(await labels(ann.principal), ["Fix the login"]);
		assert.deepEqual(await labels(bob.principal), [""]);
	});
});

describe("the owners' rows", () => {
	/** `who`'s people list at `workspace`, each row as `name (from) [hidden] [owner]`, `from` the list's own name. */
	const listed = async (who: P4Principal, workspace: WorkspaceId, places: Record<string, string>) => {
		let seen: readonly { name: string; from: string | null; hidden: boolean; owner: boolean }[] = [];
		await holding<(typeof seen)[number]>(who, PeopleList, { workspace }, async (held) => {
			seen = held.rows();
		});
		return seen.map(
			({ name, from, hidden, owner }) =>
				`${name} (${from === null ? "here" : places[from]})${hidden ? " hidden" : ""}${owner ? " owner" : ""}`,
		);
	};

	it("lists every owner from Pi, never hidden, also one put in lower or switched off there", async () => {
		const owner = await store.machineOwner({}, context);
		await store.renamePerson({ person: owner.person, name: "Olga" }, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Olga" };
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const places = { [pi]: "Pi", [team]: "Team" };
		assert.deepEqual(
			await listed(asOwner, pi, places),
			["Olga (here) owner"],
			"the owner's own row in Pi, from here",
		);
		assert.deepEqual(
			await listed(ann.principal, deploy, places),
			["Ann (Team)", "Olga (Pi) owner"],
			"the owner's row at Deploy, from Pi",
		);
		assert.deepEqual(await listed(asOwner, deploy, places), ["Ann (Team)", "Olga (Pi) owner"], "the owner's own");
		// Put in at Team and switched off at Deploy by a Manage people holder there: still one row, from Pi, shown.
		const olga: Party = { kind: "person", person: owner.person };
		await store.putParty({ workspace: team, party: olga, source: BY }, context);
		await give(deploy, ann.party, ["managePeople"]);
		await store.setSwitch({ workspace: deploy, item: { kind: "party", party: olga }, shown: false }, context);
		assert.deepEqual(
			await listed(ann.principal, deploy, places),
			["Ann (Team)", "Olga (Pi) owner"],
			"an owner put in at Team and switched off at Deploy: one row, from Pi, shown",
		);
		assert.deepEqual(await listed(ann.principal, team, places), ["Ann (here)", "Olga (Pi) owner"]);
	});

	it("reads no person beyond the present ones and the owners (by their index)", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const others = new Set<string>();
		for (let i = 0; i < 30; i++) others.add((await person(`P${i}`)).id);
		const get = engine.c.persons.get.bind(engine.c.persons);
		let read = 0;
		t.mock.method(engine.c.persons, "get", (key: { readonly person: PersonId }) => {
			if (others.has(key.person)) read++;
			return get(key);
		});
		// Astra, ERNDL-1524 round 1: a scan of every person (`rows()`) passed a count of `get` alone.
		const scans = t.mock.method(engine.c.persons, "rows");
		await holding<{ name: string }>(ann.principal, PeopleList, { workspace: team }, async (held) => {
			assert.equal(held.rows().length, 2);
		});
		assert.deepEqual([read, scans.mock.callCount()], [0, 0], "no other person read, no scan of the persons");
	});

	// Astra, ERNDL-1524 round 1: the owner flag and the name were two reads of the same person.
	it("reads each person's row once for their row: the owner flag and the name", async (t: TestContext) => {
		const { world, put, tables, write } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("w"), ids.workspace("pi"));
			for (const id of ["olga", "ada"]) {
				tx.put(tables.persons, { ...PROBE_PERSON, person: ids.person(id), name: id, owner: id === "olga" ? 1 : 0 });
				put.member(tx, ids.workspace("w"), { kind: "person", person: ids.person(id) });
			}
		});
		const r = world.listReads();
		const people = peopleOf(r, hereOf(r, ids.workspace("w"), { kind: "person", person: ids.person("ada") })!);
		const get = t.mock.method(world.c.persons, "get");
		assert.deepEqual(
			[
				people.rowOf(partyKey({ kind: "person", person: ids.person("olga") }))?.owner,
				people.rowOf(partyKey({ kind: "person", person: ids.person("ada") }))?.owner,
				get.mock.callCount(),
			],
			[true, false, 2],
			"one read per person row",
		);
	});

	// Astra, ERNDL-1524 round 1: a guest's list of two rows read every member present.
	it("reads no member present to list a guest's own row and the owners", async (t: TestContext) => {
		const { world, put, tables, write } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("w"), ids.workspace("pi"));
			tx.put(tables.groups, {
				group: ids.group("guests"),
				name: "Guests",
				managedBy: { kind: "workspace", workspace: ids.workspace("w") },
				managedByKey: managedByKey({ kind: "workspace", workspace: ids.workspace("w") }),
				outside: true,
			});
			tx.put(tables.groupMembers, {
				group: ids.group("guests"),
				person: ids.person("kim"),
				source: PROBE_BY,
				sourceKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test") }),
			});
			put.member(tx, ids.workspace("w"), { kind: "group", group: ids.group("guests") });
			tx.put(tables.persons, { ...PROBE_PERSON, person: ids.person("kim"), name: "Kim" });
			tx.put(tables.persons, { ...PROBE_PERSON, person: ids.person("olga"), name: "Olga", owner: 1 });
			for (let i = 0; i < 32; i++) {
				tx.put(tables.persons, { ...PROBE_PERSON, person: ids.person(`m${i}`), name: `M${i}` });
				put.member(tx, ids.workspace("w"), { kind: "person", person: ids.person(`m${i}`) });
			}
		});
		const get = t.mock.method(world.c.persons, "get");
		const rows = peopleList(world.listReads(), ids.workspace("w"), {
			kind: "person",
			person: ids.person("kim"),
		}).rows;
		const members = get.mock.calls.filter((call) => call.arguments[0].person.startsWith("m")).length;
		assert.deepEqual([names(rows).sort(), members], [["Kim", "Olga"], 0], "a guest's list reads no member");
	});

	it("patches an owner made, turned or gone into every people list as a fresh World lists", async (t: TestContext) => {
		const { world, fresh, write, tables, put, count } = await probe(t);
		const by = { kind: "plugin", plugin: ids.plugin("test") } as const;
		const olga = {
			person: ids.person("olga"),
			name: "Olga",
			owner: 0,
			madeBy: by,
			madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test") }),
		} as const;
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			put.line(tx, ids.workspace("deploy"), ids.workspace("team"));
			put.member(tx, ids.workspace("team"), ada);
			tx.put(tables.persons, { ...olga, person: ids.person("ada"), name: "Ada" });
			tx.put(tables.persons, olga);
		});
		const lists = async (w: Engine) => {
			const told: Record<string, readonly { readonly partyKey: PartyKey; readonly owner: boolean }[]> = {};
			const held: { detach(): void }[] = [];
			for (const workspace of ["team", "deploy"]) {
				const attached = await w.attachList(
					{ list: "people", workspace: ids.workspace(workspace), asker: ada },
					{
						advance: (call) => {
							if (call.kind === "value") told[workspace] = call.value as (typeof told)[string];
						},
						end: () => {},
					},
				);
				told[workspace] = attached!.value as (typeof told)[string];
				held.push(attached!);
			}
			const owners = () =>
				["team", "deploy"].map((at) =>
					told[at]!.filter(({ owner }) => owner)
						.map(({ partyKey }) => partyKey)
						.join(","),
				);
			return {
				owners,
				detach: () => {
					for (const one of held) one.detach();
				},
			};
		};
		const open = await lists(world);
		const both = async () => {
			const clean = fresh();
			const again = await lists(clean);
			const pair = [open.owners(), again.owners()];
			again.detach();
			clean.close();
			return pair;
		};
		const snaps = [await both()];
		const asked = count(thingsPlugin.id("world-lists"));
		await write((tx) => tx.update(tables.persons, { person: ids.person("olga") }, { owner: 1 }));
		snaps.push(await both());
		await write((tx) => tx.delete(tables.persons, { person: ids.person("olga") }));
		snaps.push(await both());
		await write((tx) => tx.put(tables.persons, { ...olga, person: ids.person("otto"), name: "Otto", owner: 1 }));
		snaps.push(await both());
		open.detach();
		const none = ["", ""];
		const otto = [
			partyKey({ kind: "person", person: ids.person("otto") }),
			partyKey({ kind: "person", person: ids.person("otto") }),
		];
		assert.deepEqual(
			snaps,
			[
				[none, none],
				[
					[
						partyKey({ kind: "person", person: ids.person("olga") }),
						partyKey({ kind: "person", person: ids.person("olga") }),
					],
					[
						partyKey({ kind: "person", person: ids.person("olga") }),
						partyKey({ kind: "person", person: ids.person("olga") }),
					],
				],
				[none, none],
				[otto, otto],
			],
			"each list patched to the owners a fresh World lists",
		);
		// Ada's lists are patched, never asked whole: the persons changed are no asker's and decide no access there.
		assert.equal(count(thingsPlugin.id("world-lists")) - asked, 0);
	});
});

describe("a computed list's upkeep", () => {
	it("follows a grant and a rename live: the row leaves with the caller's last tick, and moves with its new name", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const first = await board(team, "b first");
		await board(team, "c second");
		await holding<{ name: string }>(
			ann.principal,
			ThingsList,
			{ workspace: team, kind: NO_KIND, from: "" },
			async (held) => {
				await store.rename({ thing: first, name: "z last" }, context);
				// Told in the rename's commit: the list holds it once the write answered.
				assert.deepEqual(names(held.rows()), ["c second", "z last"]);
				await store.setTicks(
					{
						source: BY,
						ticks: [{ workspace: team, thing: first, party: { kind: "everyone" }, tick: "read", gives: false }],
					},
					context,
				);
				assert.deepEqual(names(held.rows()), ["c second"]);
			},
		);
	});

	it("a commit recomputes only the lists of the workspaces it reaches; an unrelated one none", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await holding(ann.principal, ThingsList, { workspace: team, kind: NO_KIND, from: "" }, async (held) => {
			const before = w.count(thingsPlugin.id("world-lists"));
			await board(other, "elsewhere");
			const unrelated = w.count(thingsPlugin.id("world-lists")) - before;
			await board(team, "here");
			await until(held.ref.list, (list) => list.rows.length === 1, within("the board", context));
			assert.deepEqual([unrelated, w.count(thingsPlugin.id("world-lists")) - before], [0, 1]);
		});
	});

	it("re-rows only the renamed thing: no other thing of the list is read", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const boards: ThingId[] = [];
		for (let i = 0; i < 32; i++) boards.push(await board(team, `b${String(i).padStart(2, "0")}`));
		await holding<{ name: string }>(
			ann.principal,
			ThingsList,
			{ workspace: team, kind: NO_KIND, from: "" },
			async (held) => {
				const others = new Set(boards.slice(1));
				const get = engine.c.things.get.bind(engine.c.things);
				let read = 0;
				t.mock.method(engine.c.things, "get", (key: { readonly thing: ThingId }) => {
					if (others.has(key.thing)) read++;
					return get(key);
				});
				const lists = w.count(thingsPlugin.id("world-lists"));
				await store.rename({ thing: boards[0]!, name: "zz" }, context);
				assert.equal(names(held.rows()).at(-1), "zz");
				// Astra, round 5: the source was computed whole, reading the 31 other boards.
				assert.deepEqual([read, w.count(thingsPlugin.id("world-lists")) - lists], [0, 0]);
			},
		);
	});

	it("names a session's agent as the caller comes to be present in that session, wherever the list is", async () => {
		const team = await plain(pi, "Team");
		const area = await plain(pi, "Area");
		const lab = await plain(area, "Lab");
		const ann = await person("Ann", team);
		await give(team, ann.party, ["manageTicks"]);
		const agent: Party = { kind: "agent", session: sessionOf(lab) };
		await store.putParty({ workspace: team, party: agent, source: BY }, context);
		const key = partyKey(agent);
		await holding<{ partyKey: PartyKey; name: string }>(
			ann.principal,
			PeopleList,
			{ workspace: team },
			async (people) => {
				await w.host.root(
					async (ctx) => {
						const table = await ctx.get(
							WhoMay,
							{ workspace: team, thing: team, screen: "screen", persons: true, groups: true, agents: true },
							{ readyTimeout: 500 },
						);
						(await table.lines.watch(ctx)).start(async () => {});
						await until(table.lines, (list) => list !== undefined, within("the table", ctx));
						const labels = () => [
							people.rows().find((row) => row.partyKey === key)?.name,
							table.lines.value.rows.find((line) => line.partyKey === key)?.label,
						];
						assert.deepEqual(labels(), ["", ""]);
						// Astra, round 5: a presence change in the session (beside Team) never reached Team's lists.
						await store.putParty({ workspace: lab, party: ann.party, source: BY }, context);
						assert.deepEqual(labels(), ["Lab", "Lab"]);
						await store.removeParty({ workspace: lab, party: ann.party }, context);
						assert.deepEqual(labels(), ["", ""]);
						// Above the session: put into Area, Ann is present in Lab below it.
						await store.putParty({ workspace: area, party: ann.party, source: BY }, context);
						assert.deepEqual(labels(), ["Lab", "Lab"]);
						await store.removeParty({ workspace: area, party: ann.party }, context);
						assert.deepEqual(labels(), ["", ""]);
					},
					context,
					{ principal: ann.principal },
				);
			},
		);
	});
});

describe("a computed source's routes", () => {
	// Astra, round 6, item 6: one rename patched every Locate of a thing at the workspace (24 patches, 23 things read).
	it("patches only the Locate of the renamed thing among the Locates at its workspace", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const boards: ThingId[] = [];
		for (let i = 0; i < 24; i++) boards.push(await board(team, `b${i}`));
		const told: ThingId[] = [];
		const held = [];
		for (const thing of boards) {
			const source = {
				kind: "locate",
				workspace: team,
				asker: ann.caller,
				thing,
				person: NOT_ASKED.person,
				group: NOT_ASKED.group,
				under: NOT_ASKED.under,
			} as const;
			held.push(await engine.attachValue(source, { advance: () => void told.push(thing), end: () => {} }));
		}
		const others = new Set(boards.slice(1));
		const get = engine.c.things.get.bind(engine.c.things);
		let read = 0;
		t.mock.method(engine.c.things, "get", (key: { readonly thing: ThingId }) => {
			if (others.has(key.thing)) read++;
			return get(key);
		});
		const patches = w.count(thingsPlugin.id("world-patches"));
		await store.rename({ thing: boards[0]!, name: "After" }, context);
		assert.deepEqual([w.count(thingsPlugin.id("world-patches")) - patches, read, told], [1, 0, [boards[0]]]);
		for (const attached of held) attached?.detach();
	});

	// Astra, round 6, item 10: a list let go of inside its own call was filed again after it, and told again.
	it("files no more a list its holder let go of inside the call that told it", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(team, "Lab");
		const ann = await person("Ann", team);
		await store.putParty({ workspace: team, party: { kind: "agent", session: sessionOf(lab) }, source: BY }, context);
		// Another list kept open, so the workspace stays watched.
		const kept = await engine.attachList(
			{ list: "things", workspace: team, asker: ann.caller, kind: NO_KIND, from: "" },
			{ advance: () => {}, end: () => {} },
		);
		let calls = 0;
		const observer = (() => {
			let attached: { detach(): void } | undefined;
			const observer = {
				advance: () => {
					calls++;
					attached?.detach();
				},
				end: () => {},
			};
			return {
				observer,
				attach: async () => {
					attached = await engine.attachList({ list: "people", workspace: team, asker: ann.caller }, observer);
				},
			};
		})();
		await observer.attach();
		await store.rename({ thing: lab, name: "First" }, context);
		const patches = w.count(thingsPlugin.id("world-patches"));
		await store.rename({ thing: lab, name: "Second" }, context);
		assert.deepEqual([calls, w.count(thingsPlugin.id("world-patches")) - patches], [1, 0]);
		// Let go of inside a whole computation's call (a put-in at the workspace asks it whole): the same.
		await observer.attach();
		await store.putParty({ workspace: team, party: (await person("Bob")).party, source: BY }, context);
		const asked = w.count(thingsPlugin.id("world-patches"));
		await store.rename({ thing: lab, name: "Third" }, context);
		assert.deepEqual([calls, w.count(thingsPlugin.id("world-patches")) - asked], [2, 0]);
		kept?.detach();
	});
});

describe("an agent's label (the hidden-names rule), re-rowed on presence", () => {
	// Astra, round 6, item 1: a session cut and restored: its agent's row never came back in a list beside it.
	it("brings a session's agent row back into a people list when the session comes back after a cut", async (t: TestContext) => {
		const { world, fresh, write, put, tables } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("p0"), ids.workspace("pi"));
			put.line(tx, ids.workspace("p2"), ids.workspace("pi"));
			put.line(tx, ids.workspace("s"), ids.workspace("p2"));
			put.member(tx, ids.workspace("p0"), { kind: "agent", session: ids.session("s") });
		});
		const source = { list: "people", workspace: ids.workspace("p0"), asker: { kind: "server" } } as const;
		const shows = async (w: Engine) => {
			let rows: readonly { readonly partyKey: PartyKey }[] = [];
			const held = await w.attachList(source, {
				advance: (call) => {
					if (call.kind === "value") rows = call.value as typeof rows;
				},
				end: () => {},
			});
			rows = held!.value as typeof rows;
			return {
				has: () => rows.some((row) => row.partyKey === partyKey({ kind: "agent", session: ids.session("s") })),
				detach: () => held!.detach(),
			};
		};
		const held = await shows(world);
		const both = async () => {
			const clean = fresh();
			const again = await shows(clean);
			const pair = [held.has(), again.has()];
			again.detach();
			clean.close();
			return pair;
		};
		const snaps = [await both()];
		const line = await tables.workspaces.get({ workspace: ids.workspace("s") }, context);
		await write((tx) => tx.delete(tables.workspaces, { workspace: ids.workspace("s") }));
		snaps.push(await both());
		await write((tx) => tx.put(tables.workspaces, line!));
		snaps.push(await both());
		held.detach();
		assert.deepEqual(snaps, [
			[true, true],
			[false, false],
			[true, true],
		]);
	});

	// Astra, round 6, item 4: a board made at Lab asked 24 agents' presence in the sessions below it.
	it("re-rows no agent for a commit that changes no presence: a board made above their sessions", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const ann = await person("Ann", team);
		await give(team, ann.party, ["managePeople"]);
		const sessions = new Set<string>();
		for (let i = 0; i < 24; i++) {
			const session = await plain(lab, `S${i}`);
			sessions.add(session);
			await store.putParty(
				{ workspace: team, party: { kind: "agent", session: sessionOf(session) }, source: BY },
				context,
			);
		}
		await holding(ann.principal, PeopleList, { workspace: team }, async () => {
			const presentAt = engine.rules.presentAt.bind(engine.rules);
			let asked = 0;
			t.mock.method(engine.rules, "presentAt", (workspace: WorkspaceId, who: Parameters<typeof presentAt>[1]) => {
				if (sessions.has(workspace)) asked++;
				return presentAt(workspace, who);
			});
			const patches = w.count(thingsPlugin.id("world-patches"));
			await board(lab, "note");
			assert.deepEqual([asked, w.count(thingsPlugin.id("world-patches")) - patches], [0, 0]);
		});
	});

	// Astra, round 6's control: a session moved under another parent, then renamed (no API moves a workspace yet).
	it("names a moved session's agent as its reader's presence at the new place says", async (t: TestContext) => {
		const { world, write, put, tables } = await probe(t);
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("p0"), ids.workspace("pi"));
			put.line(tx, ids.workspace("one"), ids.workspace("pi"));
			put.line(tx, ids.workspace("two"), ids.workspace("pi"));
			put.line(tx, ids.workspace("s"), ids.workspace("one"));
			put.member(tx, ids.workspace("p0"), { kind: "agent", session: ids.session("s") });
			put.member(tx, ids.workspace("p0"), ada);
			put.member(tx, ids.workspace("two"), ada);
		});
		let rows: readonly { readonly partyKey: PartyKey; readonly name: string }[] = [];
		const held = await world.attachList(
			{ list: "people", workspace: ids.workspace("p0"), asker: ada },
			{
				advance: (call) => {
					if (call.kind === "value") rows = call.value as typeof rows;
				},
				end: () => {},
			},
		);
		rows = held!.value as typeof rows;
		const label = () =>
			rows.find((row) => row.partyKey === partyKey({ kind: "agent", session: ids.session("s") }))?.name;
		const labels = [label()];
		await write((tx) => put.line(tx, ids.workspace("s"), ids.workspace("two")));
		labels.push(label());
		await write((tx) =>
			tx.update(tables.workspaces, { workspace: ids.workspace("s") }, { name: "After", sort: "after" }),
		);
		labels.push(label());
		held!.detach();
		assert.deepEqual(labels, ["", "s", "After"]);
	});
});

describe("a hidden thing's row", () => {
	it("carries the answer the thing would give here if shown, with what is withheld here", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await give(team, ann.party, ["hide"]);
		const sample = await board(pi, "sample");
		await store.setTicks(
			{ source: BY, ticks: [{ workspace: team, thing: sample, party: ann.party, tick: "read", gives: false }] },
			context,
		);
		await holding<{ thing: ThingId; hidden: boolean; letIn: boolean }>(
			ann.principal,
			ManagedThingsList,
			{ workspace: team, kind: NO_KIND, from: "" },
			async (held) => {
				const shape = () => {
					const row = held.rows().find(({ thing }) => thing === sample)!;
					return [row.hidden, row.letIn];
				};
				// Locate finds it by the same rule: its management row as the listing has it.
				const located = () => {
					const source = {
						workspace: team,
						asker: ann.caller,
						thing: sample,
						person: NOT_ASKED.person,
						group: NOT_ASKED.group,
						under: NOT_ASKED.under,
					};
					const answer = locatedOf(engine.listReads(), source);
					return answer.kind === "ready" && answer.placement !== "people" && answer.placement !== "workspace"
						? [answer.placement === "hidden", answer.row.letIn]
						: undefined;
				};
				const states = [shape()];
				for (const shown of [false, true]) {
					await store.setSwitch({ workspace: team, item: { kind: "thing", thing: sample }, shown }, context);
					states.push(shape());
					assert.deepEqual(located(), shape());
				}
				// Astra, round 5: hiding it let Ann in (the Read withheld here from her was not applied).
				assert.deepEqual(states, [
					[false, false],
					[true, false],
					[false, false],
				]);
			},
		);
	});
});

describe("a fixed thing's rows", () => {
	it("the link picker contains only things that can be linked; a fixed thing inherited from above is not one", async () => {
		await w.close(context);
		({ w, engine } = await worldWithEngine(context, [FIXED_FACET]));
		store = await w.host.get(ThingsStore, {}, context);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestCrew.name), context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const anna = await person("Anna");
		// A crew Anna made (its fixed board), a workspace below it, a plain board in the crew: Link above and below.
		const crew = await store.makeWorkspace(
			{ kind: TestCrew.name, name: "Crew", workspace: pi, input: {}, by: anna.caller },
			context,
		);
		const below = await store.makeWorkspace(
			{
				kind: ids.kind("@earendil-works/p4-things.plain"),
				name: "Below",
				workspace: crew,
				input: {},
				by: anna.caller,
			},
			context,
		);
		await board(crew, "Movable");
		await holding<{ name: string; fixed: boolean }>(
			anna.principal,
			LinkableList,
			{ workspace: below, kind: NO_KIND },
			async (held) => {
				assert.deepEqual(
					held.rows().map(({ name, fixed }) => [name, fixed]),
					[["Movable", false]],
				);
			},
		);
	});

	it("are marked `fixed` in the things list and the management listing; a plain thing's are not", async () => {
		await w.close(context);
		({ w, engine } = await worldWithEngine(context, [FIXED_FACET]));
		store = await w.host.get(ThingsStore, {}, context);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestCrew.name), context);
		pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
		const ada = await person("Ada");
		// A session's shape (its agent-shaped fixed thing) and a crew (a fixed thing in a workspace that holds others).
		for (const kind of [TestRoom.name, TestCrew.name]) {
			const made = await store.makeWorkspace({ kind, name: "W", workspace: pi, input: {}, by: ada.caller }, context);
			await board(made, "Plain");
			for (const List of [ThingsList, ManagedThingsList]) {
				await holding<{ name: string; fixed: boolean }>(
					ada.principal,
					List,
					{ workspace: made, kind: NO_KIND, from: "here" },
					async (held) => {
						const marks = held.rows().map(({ name, fixed }) => `${name} ${fixed}`);
						assert.deepEqual(marks, [kind === TestRoom.name ? "Agent true" : "Board true", "Plain false"], kind);
					},
				);
			}
		}
	});
});
