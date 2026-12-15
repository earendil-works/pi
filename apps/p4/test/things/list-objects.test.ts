// The computed lists on the server (`list-objects.ts`, `list-rows.ts`, the World's sources in `world-rows.ts`; target
// §14): a person present in a workspace holds its things (let in only; kept nearest last; where each comes from under
// the hidden-names rule; hidden ones for a Hide holder only), its management listing (the things list's rows and a bare
// row, `letIn: false`, for each thing they aren't let in on but may Move, Hide or Share there; none otherwise: every
// row opens for its reader) and its people (`ShareList`: every party with a role there, the owners from Pi through
// their Admin row there, a party's own None row taking it out; an agent named only for a caller present in its
// session); a caller not present is denied; a role or a rename changes a held list live, in its commit; a commit
// recomputes only the lists of the workspaces it reaches; a fixed thing's rows are marked `fixed`, a plain thing's not.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Contract,
	type Ctx,
	callerKeyOf,
	compareNames,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type LinkRow,
	Locate,
	type LocateAnswer,
	ManagedThingsList,
	NO_KIND,
	NOT_ASKED,
	type P4Principal,
	type Party,
	type PartyKey,
	type PersonId,
	PI_WORKSPACE,
	type Reference,
	type Role,
	type Rung,
	type Source,
	sessionOf,
	type ThingId,
	type ThingListRow,
	ThingsList,
	until,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids, within } from "@earendil-works/p4/v1/testing";
import { SERVER } from "../../src/things/callers.ts";
import { GroupAccess, ThingsStore, WorkspaceKinds } from "../../src/things/contract.server.ts";
import { NO_GROUP, partyKey, sourceKey } from "../../src/things/contract.ts";
import { hereOf, shareList, shareRow } from "../../src/things/list-rows.ts";
import {
	InviteAgents,
	InviteLink,
	InvitePreview,
	type LinkPerson,
	PartyInherited,
	type PersonRoleRow,
	PersonRoles,
	type PreviewedThing,
	type PrivateLeaving,
	PrivatePreview,
	ShareList,
	ThingRowOrder,
} from "../../src/things/lists.ts";
import { locatedThing } from "../../src/things/locate.ts";
import { locatedOf } from "../../src/things/located.ts";
import type { InviteId } from "../../src/things/people.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { holdSweeps } from "./held-sweeps.ts";
import { Board, FIXED_FACET, Kit, Sealed, TestArea, TestCrew, TestRoom, Tools } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

/** A person's row as a probe writes it straight into the table (its name and owner flag set per row). */
const PROBE_BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
const PROBE_PERSON = {
	person: ids.person(""),
	name: "",
	owner: 0,
	madeBy: PROBE_BY,
	madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
} as const;

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: WorkspaceId;

/** A fresh World with `more` plugins, `pi` its root. */
async function openWorld(more: Parameters<typeof worldWithEngine>[1] = []) {
	({ w, engine } = await worldWithEngine(context, more));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
}

beforeEach(() => openWorld());

afterEach(() => w.close(context));

const plain = (parent: WorkspaceId, name: string) =>
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

const board = (workspace: WorkspaceId, name: string, kind = Board.name) =>
	store.make({ kind, workspace, name, input: {}, by: BY }, context);

/** Gives `party` role `role` at `workspace`, or on `thing` there. */
const role = (workspace: WorkspaceId, party: Party, given: Role, thing?: ThingId) =>
	store.setRole(
		{ workspace, ...(thing === undefined ? {} : { thing }), party, role: given, source: BY, by: BY },
		context,
	);

/** A person with role `given` (Editor by default) at `workspace` (when given): their principal and party. */
async function person(name: string, workspace?: WorkspaceId, given: Role = "editor") {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	if (workspace !== undefined) await role(workspace, party, given);
	const principal: P4Principal = { kind: "person", person: id, name };
	return { principal, party, id, caller: { kind: "person", person: id } as const };
}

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

/** An observer of a list held straight from the World that reads only its first value. */
const QUIET = { advance() {}, end() {} };

/** The names of `rows`, in their order. */
const names = (rows: readonly { readonly name: string }[]) => rows.map(({ name }) => name);

describe("a workspace's things", () => {
	it("lists what the caller is let in on, each from where it lives (an id on their own path)", async () => {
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
				// Living in Team and Pi: workspaces on Ann's own path (inert for her), named by id; Deploy's own: null.
				assert.deepEqual(
					held.rows().map(({ from }) => from),
					[team, null, pi],
				);
				assert.ok(held.rows().every(({ letIn }) => letIn));
			},
		);
		// Filtered by where they come from: living here, or from above.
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

	it("lists Pi's things for `\"\"` (`PI_WORKSPACE`) as for Pi's id, live; one only present below is denied", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", pi);
		const bob = await person("Bob", team);
		await board(pi, "zebra");
		await board(team, "Apple");
		await holding<{ name: string; from: unknown }>(
			ann.principal,
			ThingsList,
			{ workspace: PI_WORKSPACE, kind: NO_KIND, from: "" },
			async (held, ctx) => {
				assert.deepEqual(names(held.rows()), ["zebra"]);
				assert.deepEqual(
					held.rows().map(({ from }) => from),
					[null],
					"living at Pi: its own",
				);
				// Filed at Pi's id: a thing made at Pi comes in.
				await board(pi, "Apricot");
				await until(held.ref.list, (list) => list.rows.length === 2, within("the new row", ctx));
				assert.deepEqual(names(held.rows()), ["Apricot", "zebra"]);
			},
		);
		// Inert at Pi (present in Team only): denied, as by Pi's id.
		for (const workspace of [PI_WORKSPACE, pi])
			await assert.rejects(
				holding(bob.principal, ThingsList, { workspace, kind: NO_KIND, from: "" }, async () => {}),
				/denied|not/i,
				workspace,
			);
	});
});

describe("hidden things and the management listing", () => {
	it("shows a thing hidden here to a Hide holder only, last, as they would be let in on it if shown", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		// A Participant has no Hide (people hide at Editor).
		const bob = await person("Bob", team, "participant");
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

	/** `who`'s management listing at `workspace` as `[thing, letIn]`, and their things list's things. */
	const listings = async (who: P4Principal, workspace: WorkspaceId) => {
		const seen = { managed: [] as (readonly [ThingId, boolean])[], things: [] as ThingId[] };
		await holding<ThingListRow>(who, ManagedThingsList, { workspace, kind: NO_KIND, from: "" }, async (held) => {
			seen.managed = held.rows().map(({ thing, letIn }) => [thing, letIn] as const);
		});
		await holding<ThingListRow>(who, ThingsList, { workspace, kind: NO_KIND, from: "" }, async (held) => {
			seen.things = held.rows().map(({ thing }) => thing);
		});
		return seen;
	};

	// Every listed thing opens (things-decisions 228): a row only for a thing its reader opens: let in, or managed
	// there (Move, Hide, Share).
	it("lists a thing let in; a bare row for a Move holder of one living here; neither: no row", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const dan = await person("Dan", team, "participant");
		const open = await board(team, "open");
		const closed = await board(team, "closed");
		// Neither is let in on `closed` (their own None row on it); Ann (Editor) may move it, Dan (Participant) not.
		for (const { party } of [ann, dan]) await role(team, party, "none", closed);
		assert.deepEqual(await listings(ann.principal, team), {
			managed: [
				[closed, false],
				[open, true],
			],
			things: [open],
		});
		assert.deepEqual(await listings(dan.principal, team), { managed: [[open, true]], things: [open] });
	});

	it("gives a Hide holder a bare row of a thing from above, an override kind's too", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const dan = await person("Dan", team, "participant");
		// Kinds no person is let in on (ticks for agents only); the kit an override kind, which Hide hides with its kind
		// from above (things-decisions 235). A thing from above lets an Editor below in at Participant (rule (c)), so a
		// person-facing kind would let both in.
		const tools = await board(pi, "tools", Tools.name);
		const kit = await board(pi, "kit", Kit.name);
		const both = { managed: [[kit, false] as const, [tools, false] as const], things: [] };
		assert.deepEqual(await listings(ann.principal, team), both);
		// Hidden here: still Ann's to show again (her bare row, hidden), nobody else's.
		await store.setSwitch({ workspace: team, item: { kind: "thing", thing: tools }, shown: false }, context);
		assert.deepEqual(await listings(ann.principal, team), both);
		assert.deepEqual(await listings(dan.principal, team), { managed: [], things: [] });
		// The kit's Share holder (the owner: Admin where it lives) has its bare row, below too.
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		assert.deepEqual((await listings(asOwner, team)).managed, [
			[kit, false],
			[tools, false],
		]);
	});

	// Astra, step 2 round 1: a bare Share row is the row `Workspace.share` accepts: Share in the workspace, and Admin on
	// the thing as seen from there; Admin on the thing alone offers no action.
	it("gives a bare row of a thing to one who may share it there: Share in the workspace and Admin on it", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "participant");
		const cara = await person("Cara", team, "admin");
		const bob = await person("Bob", team, "participant");
		const kit = await board(pi, "kit", Kit.name);
		for (const who of [ann, cara]) await role(pi, who.party, "admin", kit);
		assert.deepEqual(
			await listings(cara.principal, team),
			{ managed: [[kit, false]], things: [] },
			"a Share holder's bare row",
		);
		assert.deepEqual(await listings(ann.principal, team), { managed: [], things: [] }, "Admin on it alone");
		assert.deepEqual(await listings(bob.principal, team), { managed: [], things: [] });
	});

	it("lists a kind with no tick at all to nobody, the owner included", async () => {
		const team = await plain(pi, "Team");
		const vault = await board(team, "vault", Sealed.name);
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		for (const at of [pi, team]) assert.deepEqual(await listings(asOwner, at), { managed: [], things: [] }, vault);
	});
});

describe("a workspace's things, nearest last", () => {
	/** The idList of `held`'s rows in the order the World keeps them (not the page's by name). */
	const kept = (held: Held<{ thing: ThingId }>) => held.ref.list.value.rows.map(({ thing }) => thing);

	it("lists the farthest above first, then down the path, the things living here last, ties by key", async () => {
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
	it("orders the management listing nearest last too", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", pi);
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
			async (held) => assert.deepEqual(kept(held), [...far, ...near, ...here], "each thing once, nearest last"),
		);
	});

	it("moves a thing to the end, live, when it is moved here, nearer than where it came from", async () => {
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
				await store.move({ workspace: deploy, from: pi, thing: far }, context);
				await until(held.ref.list, (list) => list.rows.at(-1)?.thing === far, within("moved here", ctx));
				assert.deepEqual(kept(held), [near, far]);
			},
		);
	});

	it("shows no thing the reader isn't let in on", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const open = await board(team, "Open");
		const closed = await board(team, "Closed");
		await role(team, ann.party, "none", closed);
		await holding<{ thing: ThingId }>(
			ann.principal,
			ThingsList,
			{ workspace: team, kind: NO_KIND, from: "" },
			async (held) => assert.deepEqual(kept(held), [open]),
		);
	});
});

describe("a workspace's people (the share list)", () => {
	/** `who`'s share list at `workspace` (or on `thing` there), each row as `name (from) role [owner]`. */
	const people = async (who: P4Principal, workspace: WorkspaceId, places: Record<string, string>, thing = "") => {
		let seen: readonly { name: string; from: string | null; role: string; owner: boolean }[] = [];
		await holding<(typeof seen)[number]>(who, ShareList, { workspace, thing }, async (held) => {
			seen = held.rows();
		});
		return seen.map(
			({ name, from, role, owner }) =>
				`${name} (${from === null ? "here" : places[from]}) ${role}${owner ? " owner" : ""}`,
		);
	};

	it("lists every party with a role there, for anyone present; a party's own None row takes it out", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await role(deploy, bob.party, "none");
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy } },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.id, source: BY }, context);
		await role(deploy, { kind: "group", group: guests }, "viewer");
		// The store's owner (the machine's user), renamed apart from Ann: listed for everyone, through their Pi row.
		await store.renamePerson({ person: (await store.machineOwner({}, context)).person, name: "Olga" }, context);
		const places = { [pi]: "Pi", [team]: "Team" };
		const listed = ["Ann (Team) editor", "Guests (here) viewer", "Olga (Pi) admin owner"];
		assert.deepEqual(await people(ann.principal, deploy, places), listed);
		// A Viewer through a group sees the same list (anyone with a role sees the people list).
		assert.deepEqual(await people(kim.principal, deploy, places), listed);
		const lea = await person("Lea", deploy, "participant");
		assert.deepEqual(await people(lea.principal, deploy, places), [
			"Ann (Team) editor",
			"Guests (here) viewer",
			"Lea (here) participant",
			"Olga (Pi) admin owner",
		]);
		// Bob is not present at Deploy: denied.
		await assert.rejects(people(bob.principal, deploy, places), /denied|not/i);
	});

	it("lists the parties with a row on a thing beside the workspace's, each from where its row sits", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const kim = await person("Kim");
		const plan = await board(team, "Plan");
		await role(team, kim.party, "viewer", plan);
		await store.renamePerson({ person: (await store.machineOwner({}, context)).person, name: "Olga" }, context);
		const places = { [pi]: "Pi", [team]: "Team" };
		assert.deepEqual(await people(ann.principal, team, places, plan), [
			"Ann (Team) editor",
			"Kim (here) viewer",
			"Olga (Pi) admin owner",
		]);
		// Kim, let in on the plan only, is no party of Team itself.
		assert.deepEqual(await people(ann.principal, team, places), ["Ann (here) editor", "Olga (Pi) admin owner"]);
	});

	// ERNDL-1503 step 3: Share's "Why?" says a row came through an invite link and names the link's maker.
	it("says a row an invite link wrote came through the link, naming its maker", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const link = await store.createInvite({ workspace: team, role: "participant", by: ann.party }, context);
		const kim = await store.createPerson({ name: "Kim", madeBy: BY }, context);
		assert.equal((await store.redeemInvite({ link: link.link, person: kim }, context)).kind, "joined");
		await holding<{ partyKey: string; by: unknown }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const by = (party: Party) => held.rows().find((row) => row.partyKey === partyKey(party))?.by;
				const kims = by({ kind: "person", person: kim });
				assert.deepEqual(
					kims,
					{ kind: "link", maker: { kind: "person", person: ann.id, name: "Ann" } },
					"a row an invite link wrote names the link and its maker",
				);
				assert.deepEqual(
					by(ann.party),
					{ kind: "plugin", plugin: "test.maker" },
					"a row set otherwise names its setter",
				);
			},
		);
	});

	it("names a session's agent only for a caller present in that session", async () => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Fix the login");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await role(session, ann.party, "editor");
		await role(session, bob.party, "none");
		await role(team, { kind: "agent", session: sessionOf(session) }, "editor");
		const labels = async (who: P4Principal) => {
			let seen: readonly { partyKey: PartyKey; name: string }[] = [];
			await holding<{ partyKey: PartyKey; name: string }>(
				who,
				ShareList,
				{ workspace: team, thing: "" },
				async (held) => {
					seen = held.rows();
				},
			);
			return seen.filter(({ partyKey }) => partyKey.startsWith("agent/")).map(({ name }) => name);
		};
		assert.deepEqual(await labels(ann.principal), ["Fix the login"]);
		assert.deepEqual(await labels(bob.principal), [""]);
	});
});

describe("the owners' rows", () => {
	/** `who`'s share list at `workspace`, each row as `name (from) role [owner]`, `from` the list's own name. */
	const listed = async (who: P4Principal, workspace: WorkspaceId, places: Record<string, string>) => {
		let seen: readonly { name: string; from: string | null; role: string; owner: boolean }[] = [];
		await holding<(typeof seen)[number]>(who, ShareList, { workspace, thing: "" }, async (held) => {
			seen = held.rows();
		});
		return seen.map(
			({ name, from, role, owner }) =>
				`${name} (${from === null ? "here" : places[from]}) ${role}${owner ? " owner" : ""}`,
		);
	};

	it("lists every owner from Pi by their Admin row there, also one given a lower role or None below", async () => {
		const owner = await store.machineOwner({}, context);
		await store.renamePerson({ person: owner.person, name: "Olga" }, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Olga" };
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const places = { [pi]: "Pi", [team]: "Team" };
		assert.deepEqual(
			await listed(asOwner, pi, places),
			["Olga (here) admin owner"],
			"the owner's own row in Pi, from here",
		);
		assert.deepEqual(
			await listed(ann.principal, deploy, places),
			["Ann (Team) editor", "Olga (Pi) admin owner"],
			"the owner's row at Deploy, from Pi",
		);
		assert.deepEqual(
			await listed(asOwner, deploy, places),
			["Ann (Team) editor", "Olga (Pi) admin owner"],
			"the owner's own",
		);
		// An Editor row at Team and a None row at Deploy: an Admin row from above passes both (who wins, row 9).
		const olga: Party = { kind: "person", person: owner.person };
		await role(team, olga, "editor");
		await role(deploy, olga, "none");
		assert.deepEqual(
			await listed(ann.principal, deploy, places),
			["Ann (Team) editor", "Olga (Pi) admin owner"],
			"an owner given Editor at Team and None at Deploy: one row, from Pi, Admin",
		);
		assert.deepEqual(await listed(ann.principal, team, places), ["Ann (here) editor", "Olga (Pi) admin owner"]);
	});

	it("lists a person made an owner, marked, from Pi, in every people list live, and drops them taken off", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const kim = await person("Kim");
		const places = { [pi]: "Pi", [team]: "Team" };
		await store.renamePerson({ person: (await store.machineOwner({}, context)).person, name: "Olga" }, context);
		await holding<{ name: string; from: string | null; role: string; owner: boolean }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (held, ctx) => {
				const shown = () =>
					held
						.rows()
						.map(
							({ name, from, role, owner }) =>
								`${name} (${from === null ? "here" : places[from]}) ${role}${owner ? " owner" : ""}`,
						);
				await store.setOwner({ person: kim.id, owner: true }, context);
				await until(held.ref.list, () => shown().includes("Kim (Pi) admin owner"), within("Kim an owner", ctx));
				await store.setOwner({ person: kim.id, owner: false }, context);
				await until(
					held.ref.list,
					() => !shown().some((row) => row.startsWith("Kim")),
					within("Kim taken off", ctx),
				);
				assert.deepEqual(shown(), ["Ann (here) editor", "Olga (Pi) admin owner"]);
			},
		);
	});

	it("shows an owner by their Pi row whatever nearer Admin row they have: a maker's, a group's", async () => {
		// Astra, ERNDL-1787 round 1: the share list credited ownership to the owner's nearer Admin row (Team's maker).
		const ann = await person("Ann");
		const team = await store.makeWorkspace(
			{ kind: TestArea.name, workspace: pi, name: "Team", input: {}, by: { kind: "person", person: ann.id } },
			context,
		);
		const deploy = await plain(team, "Deploy");
		const bea = await person("Bea");
		const admins = await store.makeGroup({ name: "Admins", managedBy: { kind: "people" } }, context);
		await store.addToGroup({ group: admins, person: bea.id, source: BY }, context);
		await role(deploy, { kind: "group", group: admins }, "admin");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		type Row = { party: Party; from: string | null; by: unknown; owner: boolean };
		const shown = async (workspace: WorkspaceId, who: PersonId) => {
			let found: Row | undefined;
			await holding<Row>(asOwner, ShareList, { workspace, thing: "" }, async (held) => {
				found = held.rows().find((row) => row.party.kind === "person" && row.party.person === who);
			});
			return found === undefined ? undefined : [found.owner, found.from, found.by];
		};
		const BY_OWNER = { kind: "system", as: "owner" };
		assert.deepEqual(await shown(team, ann.id), [false, null, { kind: "system", as: "maker" }]);
		await store.setOwner({ person: ann.id, owner: true }, context);
		await store.setOwner({ person: bea.id, owner: true }, context);
		assert.deepEqual(await shown(team, ann.id), [true, pi, BY_OWNER], "Ann, Team's maker, an owner from Pi");
		assert.deepEqual(await shown(deploy, bea.id), [true, pi, BY_OWNER], "Bea, Admin at Deploy by a group, from Pi");
		await store.setOwner({ person: ann.id, owner: false }, context);
		assert.deepEqual(
			await shown(team, ann.id),
			[false, null, { kind: "system", as: "maker" }],
			"taken off: her maker row again",
		);
	});

	it("reads no person beyond those with a row on the path (the owner by their Pi row)", async (t: TestContext) => {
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
		await holding<{ name: string }>(ann.principal, ShareList, { workspace: team, thing: "" }, async (held) => {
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
				put.role(tx, ids.workspace("w"), { kind: "person", person: ids.person(id) }, "editor");
			}
		});
		const r = world.listReads();
		const here = hereOf(r, ids.workspace("w"), { kind: "person", person: ids.person("ada") })!;
		const get = t.mock.method(world.c.persons, "get");
		assert.deepEqual(
			[
				shareRow(r, here, partyKey({ kind: "person", person: ids.person("olga") }), undefined)?.owner,
				shareRow(r, here, partyKey({ kind: "person", person: ids.person("ada") }), undefined)?.owner,
				get.mock.callCount(),
			],
			[true, false, 2],
			"one read per person row",
		);
	});

	it("patches an owner flag turned on or off, or its person gone, into every share list as a fresh World lists", async (t: TestContext) => {
		const { world, fresh, write, tables, put, count } = await probe(t);
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		const olga = {
			person: ids.person("olga"),
			name: "Olga",
			owner: 0,
			madeBy: by,
			madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
		} as const;
		const ada = { kind: "person", person: ids.person("ada") } as const;
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("team"), ids.workspace("pi"));
			put.line(tx, ids.workspace("deploy"), ids.workspace("team"));
			put.role(tx, ids.workspace("team"), ada, "editor");
			put.role(tx, ids.workspace("team"), { kind: "person", person: olga.person }, "editor");
			tx.put(tables.persons, { ...olga, person: ids.person("ada"), name: "Ada" });
			tx.put(tables.persons, olga);
		});
		const lists = async (w: Engine) => {
			const told: Record<string, readonly { readonly partyKey: PartyKey; readonly owner: boolean }[]> = {};
			const held: { detach(): void }[] = [];
			for (const workspace of ["team", "deploy"]) {
				const attached = await w.attachList(
					{ list: "share", workspace: ids.workspace(workspace), asker: ada, thing: "" },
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
		for (const owner of [1, 0, 1]) {
			await write((tx) => tx.update(tables.persons, { person: ids.person("olga") }, { owner }));
			snaps.push(await both());
		}
		await write((tx) => tx.delete(tables.persons, { person: ids.person("olga") }));
		snaps.push(await both());
		open.detach();
		const none = ["", ""];
		const olgaKey = partyKey({ kind: "person", person: ids.person("olga") });
		const both2 = [olgaKey, olgaKey];
		assert.deepEqual(
			snaps,
			[
				[none, none],
				[both2, both2],
				[none, none],
				[both2, both2],
				[none, none],
			],
			"each list patched to the owners a fresh World lists",
		);
		// Ada's lists are patched, never asked whole: the persons changed are no asker's and decide no access there.
		assert.equal(count(thingsPlugin.id("world-lists")) - asked, 0);
	});
});

describe("a computed list's upkeep", () => {
	it("follows a role and a rename live: the row leaves with the caller's None row on it, and moves with its new name", async () => {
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
				await role(team, ann.party, "none", first);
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

	// Astra 12, step 2 round 1: a rename patched the row of the renamed party, not the rows naming them as who set them.
	it("names a party's inherited rung: its own without its own row here (Use inherited, `PartyInherited`)", async () => {
		const team = await plain(pi, "Team");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		const kim = await person("Kim", pi, "editor");
		await role(team, kim.party, "viewer");
		const inherited = await w.host.root(
			async (ctx) =>
				(await ctx.get(PartyInherited, { workspace: team, thing: ids.thing(""), party: partyKey(kim.party) }))
					.inherited.value,
			context,
			{ principal: asOwner },
		);
		assert.deepEqual(inherited, { role: "editor", from: pi });
	});

	// The World against the reference (step 2's review round): a person's groups changing patched only their own lists.
	it("follows a person's groups in others' share lists: one who comes to be present through a group comes in", async () => {
		const team = await plain(pi, "Team");
		await store.setPrivate({ workspace: team, private: true }, context);
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		// Kim's own row is on Team's path (at Pi) but stops at Team (Private); the crew's row is at Team.
		const kim = await person("Kim", pi, "viewer");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await role(team, { kind: "group", group: crew }, "participant");
		await holding<{ name: string; role: string }>(
			asOwner,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const kims = () =>
					held
						.rows()
						.filter(({ name }) => name === "Kim")
						.map(({ role }) => role);
				assert.deepEqual(kims(), []);
				await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
				assert.deepEqual(kims(), ["participant"]);
			},
		);
	});

	it("lists no party without a row of its own on the path: a member present through a group is the group's row", async () => {
		const team = await plain(pi, "Team");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		const kim = await person("Kim");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "people" } }, context);
		await role(team, { kind: "group", group: crew }, "viewer");
		await holding<{ name: string }>(asOwner, ShareList, { workspace: team, thing: "" }, async (held) => {
			await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
			assert.ok(!held.rows().some(({ name }) => name === "Kim"));
		});
	});

	it("patches a renamed setter into the rows they set, by key: Share's set by follows their name", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const bob = await person("Bob", team, "viewer");
		await store.setRole(
			{ workspace: team, party: bob.party, role: "participant", source: BY, by: ann.party },
			context,
		);
		await holding<{ name: string; by: { name?: string } }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const setter = () => held.rows().find(({ name }) => name === "Bob")?.by.name;
				assert.equal(setter(), "Ann");
				const lists = w.count(thingsPlugin.id("world-lists"));
				await store.renamePerson({ person: ann.id, name: "Ann II" }, context);
				assert.deepEqual([setter(), w.count(thingsPlugin.id("world-lists")) - lists], ["Ann II", 0]);
			},
		);
	});

	it("re-rows a row a session's agents set as its reader comes to be present in that session (the hidden-names rule)", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const ann = await person("Ann", team, "admin");
		const bob = await person("Bob", team, "viewer");
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		await store.setRole({ workspace: team, party: bob.party, role: "participant", source: BY, by: agents }, context);
		await holding<{ name: string; by: { name?: string } }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const setter = () => held.rows().find(({ name }) => name === "Bob")?.by.name;
				assert.equal(setter(), "");
				await role(lab, ann.party, "editor");
				assert.equal(setter(), "Lab");
			},
		);
	});

	// Astra, step 2's recheck: the row's setter was filed by its label, so one removed and back was named no more.
	it("names a row's setter again when its session comes back from an archive", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const ann = await person("Ann", team, "admin");
		const bob = await person("Bob", team, "viewer");
		await role(lab, ann.party, "editor");
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		await store.setRole({ workspace: team, party: bob.party, role: "participant", source: BY, by: agents }, context);
		await holding<{ name: string; by: { kind: string; name?: string } }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const setter = () => held.rows().find(({ name }) => name === "Bob")?.by;
				assert.equal(setter()?.name, "Lab");
				await store.setArchived({ parent: pi, workspace: lab, archived: true }, context);
				assert.equal(setter()?.kind, "removed");
				await store.setArchived({ parent: pi, workspace: lab, archived: false }, context);
				assert.equal(setter()?.name, "Lab");
			},
		);
	});

	// Astra, step 2's recheck: a links list is asked again whole, but nothing asked it when its maker's label changed.
	it("names an agent who made a link as its reader comes to be present in that session", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const ann = await person("Ann", team, "admin");
		const agents: Party = { kind: "agent", session: sessionOf(lab) };
		await role(team, agents, "admin");
		await store.createInvite({ workspace: team, role: "viewer", by: agents }, context);
		let seen: readonly LinkRow[] = [];
		const held = (await engine.attachList({ list: "links", workspace: team, asker: ann.caller }, {
			advance: (change: { readonly kind: string; readonly value?: unknown }) => {
				if (change.kind === "value") seen = change.value as readonly LinkRow[];
			},
			end: () => {},
		} as never))!;
		seen = held.value as readonly LinkRow[];
		const maker = () => {
			const by = seen[0]?.by;
			return by?.kind === "agent" ? by.name : undefined;
		};
		try {
			assert.equal(maker(), "");
			await role(lab, ann.party, "viewer");
			assert.equal(maker(), "Lab");
			await store.unsetRole({ workspace: lab, party: ann.party }, context);
			assert.equal(maker(), "");
		} finally {
			held.detach();
		}
	});

	// Astra, step 2's final recheck: the list named only the persons whose role rows the link wrote.
	it("names among a link's people one who only joined its group, as a revoke with removePeople takes it", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const bob = await person("Bob", team, "editor");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		const link = await store.createInvite(
			{ workspace: team, role: "viewer", group: crew, uses: "unlimited", by: ann.party },
			context,
		);
		let seen: readonly LinkPerson[] = [];
		const source = {
			list: "linkPeople",
			workspace: team,
			asker: ann.caller,
			invite: link.invite as InviteId,
		} as const;
		const held = (await engine.attachList(source, {
			advance: (change: { readonly kind: string; readonly value?: unknown }) => {
				if (change.kind === "value") seen = change.value as readonly LinkPerson[];
			},
			end: () => {},
		} as never))!;
		seen = held.value as readonly LinkPerson[];
		const people = () => seen.map(({ name }) => name);
		const memberships = () => w.rows("group-members").filter((m) => m.person === bob.id && m.group === crew).length;
		try {
			assert.deepEqual(people(), []);
			// Bob keeps his Editor row (the link's Viewer is lower) and joins Crew through the link.
			assert.equal((await store.redeemInvite({ link: link.link, person: bob.id }, context)).kind, "joined");
			assert.deepEqual(people(), ["Bob"], "the membership it added names him");
			// The membership the link added (its source is the link) taken back by hand: nothing left to take.
			const through: Source = { kind: "invite", invite: link.invite as InviteId };
			await store.removeFromGroup({ group: crew, person: bob.id, source: through }, context);
			assert.deepEqual(people(), [], "his membership alone gone");
			await store.redeemInvite({ link: link.link, person: bob.id }, context);
			assert.deepEqual(people(), ["Bob"]);
			await store.revokeInvite({ workspace: team, invite: link.invite, removePeople: true }, context);
			assert.equal(memberships(), 0, "what the list named is what the revoke took");
		} finally {
			held.detach();
		}
	});

	// Astra, step 2's final recheck: a row reading the same was not filed by the setter it names now.
	it("files a row by its new setter while it reads the same, so that setter's label patches it later", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const bob = await person("Bob", pi, "viewer");
		const g1 = await store.makeWorkspaceGroup({ workspace: team, name: "G1" }, context);
		const g2 = await store.makeWorkspaceGroup({ workspace: team, name: "G2" }, context);
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		// G1's row set by a thing (shown removed), G2's by Lab's agents (removed while Lab is archived).
		const maker: Source = { kind: "thing", thing: await board(team, "Maker") };
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		await store.setRole(
			{ workspace: team, party: { kind: "group", group: g1 }, role: "editor", source: BY, by: maker },
			context,
		);
		await store.setRole(
			{ workspace: team, party: { kind: "group", group: g2 }, role: "editor", source: BY, by: agents },
			context,
		);
		await store.addToGroup({ group: g1, person: bob.id, source: BY }, context);
		await store.setArchived({ parent: pi, workspace: lab, archived: true }, context);
		await holding<{ name: string; by: { kind: string; name?: string }; role: string }>(
			asOwner,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const row = (name: string) => held.rows().find((r) => r.name === name);
				const bobs = () => [row("Bob")?.role, row("Bob")?.by.kind];
				assert.deepEqual(bobs(), ["editor", "removed"]);
				// Bob's row comes through G2 now: it reads the same, its setter is Lab's agents.
				await store.addToGroup({ group: g2, person: bob.id, source: BY }, context);
				await store.removeFromGroup({ group: g1, person: bob.id, source: BY }, context);
				assert.deepEqual(bobs(), ["editor", "removed"]);
				await store.setArchived({ parent: pi, workspace: lab, archived: false }, context);
				assert.equal(row("G2")?.by.name, "Lab");
				assert.equal(row("Bob")?.by.name, "Lab");
			},
		);
	});

	// The same as asked whole: a role row changing asks the list again, and Bob's row reads the same.
	it("files a row by its new setter when the list is asked whole and the row reads the same", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const bob = await person("Bob");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		const maker: Source = { kind: "thing", thing: await board(team, "Maker") };
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		await store.setRole({ workspace: team, party: bob.party, role: "editor", source: BY, by: maker }, context);
		await store.setArchived({ parent: pi, workspace: lab, archived: true }, context);
		await holding<{ name: string; by: { kind: string; name?: string }; role: string }>(
			asOwner,
			ShareList,
			{ workspace: team, thing: "" },
			async (held) => {
				const bobs = () => held.rows().find((r) => r.name === "Bob")?.by;
				assert.equal(bobs()?.kind, "removed");
				await store.setRole({ workspace: team, party: bob.party, role: "editor", source: BY, by: agents }, context);
				assert.equal(bobs()?.kind, "removed");
				await store.setArchived({ parent: pi, workspace: lab, archived: false }, context);
				assert.equal(bobs()?.name, "Lab");
			},
		);
	});

	/** Holds `Locate` of person `person` at `workspace` for the machine's owner: who set the row it answers now. */
	async function locating(workspace: WorkspaceId, person: PersonId) {
		const owner = await store.machineOwner({}, context);
		let value: unknown;
		const held = (await engine.attachValue(
			{
				kind: "locate",
				workspace,
				asker: { kind: "person", person: owner.person },
				person,
				group: NOT_ASKED.group,
				thing: NOT_ASKED.thing,
				under: NOT_ASKED.under,
			},
			{
				advance: (change: { readonly kind: string; readonly value?: unknown }) => {
					if (change.kind === "value") value = change.value;
				},
				end: () => {},
			} as never,
		))!;
		value = held.value;
		// Who set the row: a person's or agent's name, else its kind ("removed").
		const setter = () => {
			const answer = value as LocateAnswer;
			if (answer.kind !== "ready" || answer.placement !== "people") return undefined;
			const { by } = answer.row;
			return by.kind === "person" || by.kind === "agent" ? by.name : by.kind;
		};
		return { setter, detach: held.detach };
	}

	// A Locate value asked again reading the same, as Share's list above.
	it("files a Locate of a person by its new setter when it is asked again and reads the same", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const bob = await person("Bob");
		const maker: Source = { kind: "thing", thing: await board(team, "Maker") };
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		await store.setRole({ workspace: team, party: bob.party, role: "editor", source: BY, by: maker }, context);
		await store.setArchived({ parent: pi, workspace: lab, archived: true }, context);
		const located = await locating(team, bob.id);
		try {
			assert.equal(located.setter(), "removed");
			await store.setRole({ workspace: team, party: bob.party, role: "editor", source: BY, by: agents }, context);
			assert.equal(located.setter(), "removed");
			await store.setArchived({ parent: pi, workspace: lab, archived: false }, context);
			assert.equal(located.setter(), "Lab");
		} finally {
			located.detach();
		}
	});

	it("names who set the group's row a Locate of a person finds them through", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const bob = await person("Bob");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		const agents: Source = { kind: "agent", session: sessionOf(lab) };
		const group: Party = { kind: "group", group: crew };
		await store.setRole({ workspace: team, party: group, role: "editor", source: BY, by: agents }, context);
		await store.addToGroup({ group: crew, person: bob.id, source: BY }, context);
		await store.setArchived({ parent: pi, workspace: lab, archived: true }, context);
		const located = await locating(team, bob.id);
		try {
			assert.equal(located.setter(), "removed");
			await store.setArchived({ parent: pi, workspace: lab, archived: false }, context);
			assert.equal(located.setter(), "Lab");
		} finally {
			located.detach();
		}
	});

	// Astra, step 2's final recheck: a patch asking about a party with no row there kept an entry for it.
	it("keeps who set a share row only for the rows there are, not for every party a patch asks about", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const computed = shareList(engine.listReads(), team, ann.caller, "");
		const absent = [...Array(20).keys()].map((i) => partyKey({ kind: "person", person: ids.person(`absent-${i}`) }));
		const set = Map.prototype.set;
		const maps = new Set<Map<unknown, unknown>>();
		const spy = t.mock.method(
			Map.prototype,
			"set",
			function (this: Map<unknown, unknown>, key: unknown, value: unknown) {
				if (typeof key === "string" && absent.includes(key as PartyKey)) maps.add(this);
				return set.call(this, key, value);
			},
		);
		try {
			for (const key of absent) assert.equal(computed.rowOf(key), undefined);
		} finally {
			spy.mock.restore();
		}
		assert.equal(
			[...maps].reduce((n, map) => n + absent.filter((key) => map.has(key)).length, 0),
			0,
		);
	});

	it("patches a renamed person into the share list showing them, by key: the list is never asked whole", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		const key = partyKey(bob.party);
		await holding<{ partyKey: PartyKey; name: string }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (people) => {
				const lists = w.count(thingsPlugin.id("world-lists"));
				const patches = w.count(thingsPlugin.id("world-patches"));
				await store.renamePerson({ person: bob.id, name: "Robert" }, context);
				// A name decides nobody's access: only Bob's row is told, in the rename's commit.
				assert.deepEqual(
					[
						people.rows().find((row) => row.partyKey === key)?.name,
						w.count(thingsPlugin.id("world-lists")) - lists,
						w.count(thingsPlugin.id("world-patches")) - patches,
					],
					["Robert", 0, 1],
				);
			},
		);
	});

	it("patches a renamed group into the share list showing it, by key: no list asked whole, no group view asked", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kids = await store.makeWorkspaceGroup({ workspace: team, name: "Kids" }, context);
		const party: Party = { kind: "group", group: kids };
		await role(team, party, "viewer");
		const key = partyKey(party);
		await holding<{ partyKey: PartyKey; name: string }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (people) => {
				// Ann's view of Kids (its manager): a rename asks it nothing.
				const view = await w.host.get(GroupAccess, { group: kids, callerKey: callerKeyOf(ann.caller) }, context);
				assert.equal(view.access.value, "change");
				const lists = w.count(thingsPlugin.id("world-lists"));
				const patches = w.count(thingsPlugin.id("world-patches"));
				const groups = w.count(thingsPlugin.id("world-group-asks"));
				await store.renameGroup({ group: kids, name: "Children" }, context);
				// A group's name decides nobody's access: only its row is told, in the rename's commit.
				assert.deepEqual(
					[
						people.rows().find((row) => row.partyKey === key)?.name,
						w.count(thingsPlugin.id("world-lists")) - lists,
						w.count(thingsPlugin.id("world-patches")) - patches,
						w.count(thingsPlugin.id("world-group-asks")) - groups,
					],
					["Children", 0, 1, 0],
					"a group's rename patches its row alone",
				);
				view.release();
			},
		);
	});

	it("names a session's agent as the caller comes to be present in that session, wherever the list is", async () => {
		const team = await plain(pi, "Team");
		const area = await plain(pi, "Area");
		const lab = await plain(area, "Lab");
		const ann = await person("Ann", team);
		const agent: Party = { kind: "agent", session: sessionOf(lab) };
		// A row for Lab's agents outside Lab makes Lab Private in the same commit.
		await role(team, agent, "editor");
		const key = partyKey(agent);
		await holding<{ partyKey: PartyKey; name: string }>(
			ann.principal,
			ShareList,
			{ workspace: team, thing: "" },
			async (people) => {
				const label = () => people.rows().find((row) => row.partyKey === key)?.name;
				assert.equal(label(), "");
				// Astra, round 5: a presence change in the session (beside Team) never reached Team's lists.
				await role(lab, ann.party, "editor");
				assert.equal(label(), "Lab");
				await store.unsetRole({ workspace: lab, party: ann.party }, context);
				assert.equal(label(), "");
				// Above the session: an Editor of Area is stopped by Lab's Private; an Admin there passes it.
				await role(area, ann.party, "editor");
				assert.equal(label(), "");
				await role(area, ann.party, "admin");
				assert.equal(label(), "Lab");
				await store.unsetRole({ workspace: area, party: ann.party }, context);
				assert.equal(label(), "");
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
		// An Admin: present in Lab, Private by its agents' row at Team, so its agent is named for her.
		const ann = await person("Ann", team, "admin");
		await role(team, { kind: "agent", session: sessionOf(lab) }, "editor");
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
					attached = await engine.attachList(
						{ list: "share", workspace: team, asker: ann.caller, thing: "" },
						observer,
					);
				},
			};
		})();
		await observer.attach();
		await store.renameWorkspace({ workspace: lab, name: "First" }, context);
		const patches = w.count(thingsPlugin.id("world-patches"));
		await store.renameWorkspace({ workspace: lab, name: "Second" }, context);
		assert.deepEqual([calls, w.count(thingsPlugin.id("world-patches")) - patches], [1, 0]);
		// Let go of inside a whole computation's call (a role row at the workspace asks it whole): the same.
		await observer.attach();
		await role(team, (await person("Bob")).party, "editor");
		const asked = w.count(thingsPlugin.id("world-patches"));
		await store.renameWorkspace({ workspace: lab, name: "Third" }, context);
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
			put.role(tx, ids.workspace("p0"), { kind: "agent", session: ids.session("s") }, "editor");
		});
		const source = { list: "share", workspace: ids.workspace("p0"), asker: { kind: "server" }, thing: "" } as const;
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
		const sessions = new Set<string>();
		for (let i = 0; i < 24; i++) {
			const session = await plain(lab, `S${i}`);
			sessions.add(session);
			await role(team, { kind: "agent", session: sessionOf(session) }, "editor");
		}
		await holding(ann.principal, ShareList, { workspace: team, thing: "" }, async () => {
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
			put.role(tx, ids.workspace("p0"), { kind: "agent", session: ids.session("s") }, "editor");
			put.role(tx, ids.workspace("p0"), ada, "editor");
			put.role(tx, ids.workspace("two"), ada, "editor");
		});
		let rows: readonly { readonly partyKey: PartyKey; readonly name: string }[] = [];
		const held = await world.attachList(
			{ list: "share", workspace: ids.workspace("p0"), asker: ada, thing: "" },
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
	it("is a Hide holder's bare row while she isn't let in on it, shown or hidden; Locate answers the same", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		// Not let in on it: a kind with ticks for agents only.
		const sample = await board(pi, "sample", Tools.name);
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
					const answer = locatedOf(engine.listReads(), source).value;
					const row = locatedThing(answer);
					return row === undefined ? undefined : [row.hidden, row.letIn];
				};
				const states = [shape()];
				for (const shown of [false, true]) {
					await store.setSwitch({ workspace: team, item: { kind: "thing", thing: sample }, shown }, context);
					states.push(shape());
					assert.deepEqual(located(), shape());
				}
				// Astra, round 5: hiding it let Ann in.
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
	it("are marked `fixed` in the things list and the management listing; a plain thing's are not", async () => {
		await w.close(context);
		await openWorld([FIXED_FACET]);
		await until(await w.host.registry(WorkspaceKinds, context), (kinds) => kinds.has(TestCrew.name), context);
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

describe("a thing shared by a row on it alone", () => {
	// Astra, step 2 round 1, must 2: a guest whose only grant is a row on the thing was denied by Locate.
	it("is located at its home, its path inert, and nowhere else; denied once the row goes", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const notes = await board(team, "Notes");
		const guest = await person("Guest");
		await role(team, guest.party, "viewer", notes);
		const located = (workspace: WorkspaceId) =>
			locatedOf(engine.listReads(), { ...NOT_ASKED, workspace, thing: notes, asker: guest.caller }).value;
		const answer = located(team);
		assert.ok(answer.kind === "ready");
		assert.deepEqual(
			[
				answer.placement,
				"thing" in answer.row && answer.row.thing,
				answer.path.map(({ workspace, present }) => [workspace, present]),
			],
			[
				"here",
				notes,
				[
					[pi, false],
					[team, false],
				],
			],
		);
		// Below its home (where the thing comes down) and above it: nothing opens through it.
		assert.equal(located(deploy).kind, "denied");
		assert.equal(located(pi).kind, "denied");
		await store.unsetRole({ workspace: team, thing: notes, party: guest.party }, context);
		assert.equal(located(team).kind, "denied");
	});
});

describe("Share on a thing whose ticks are its agents' only", () => {
	// Astra, step 2 round 1, must 4: the owner's Share list of an agents-only Kit was empty.
	it("shows its people to one who may share it, and to nobody else", async () => {
		const kit = await board(pi, "Kit", Kit.name);
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: "Owner" };
		const bea = await person("Bea", pi);
		const shown = async (who: P4Principal) => {
			let rows: readonly { readonly name: string; readonly owner: boolean }[] = [];
			await holding<{ name: string; owner: boolean }>(
				who,
				ShareList,
				{ workspace: pi, thing: kit },
				async (held) => {
					rows = held.rows();
				},
			);
			return rows.map(({ name, owner }) => `${name}${owner ? " owner" : ""}`);
		};
		const name = (await store.persons.one.page({ person: owner.person }, 1, context)).items[0]!.name;
		assert.deepEqual(
			await shown(asOwner),
			["Bea", `${name} owner`].sort(),
			"every party with a role, the owner's locked row",
		);
		assert.deepEqual(await shown(bea.principal), [], "an Editor: no Share there");
	});
});

describe("a workspace's links to a thing", () => {
	// Astra, step 2 round 1, must 5: a link whose thing moved and whose new place was archived crashed the list.
	it("leaves out a link whose thing is no longer available there, and lists it again once it is back", async () => {
		const home = await plain(pi, "Home");
		const away = await plain(pi, "Away");
		const plan = await board(home, "Plan");
		const owner = await store.machineOwner({}, context);
		const by = { kind: "person", person: owner.person } as const;
		await store.createInvite({ workspace: home, target: plan, role: "viewer", by }, context);
		const listed = async () => {
			const held = (await engine.attachList({ list: "links", workspace: home, asker: by }, QUIET))!;
			const rows = held.value as readonly LinkRow[];
			held.detach();
			return rows.map(({ target }) => target?.name);
		};
		assert.deepEqual(await listed(), ["Plan"]);
		await store.move({ workspace: away, from: home, thing: plan }, context);
		assert.deepEqual(await listed(), [], "moved away");
		await store.setArchived({ parent: pi, workspace: away, archived: true }, context);
		assert.deepEqual(await listed(), [], "its place archived");
		await store.setArchived({ parent: pi, workspace: away, archived: false }, context);
		await store.move({ workspace: home, from: away, thing: plan }, context);
		assert.deepEqual(await listed(), ["Plan"], "back");
	});
});

// ERNDL-1607: a link's people are those it wrote rows for and those it made, each saying whether a revoke with
// removePeople removes them from the Pi; a role given elsewhere asks the list again.
describe("a link's people", () => {
	it("lists the people it brought and made, whether a revoke removes them, live as roles elsewhere change", async () => {
		const family = await plain(pi, "Family");
		const other = await plain(pi, "Other");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		const by = { kind: "person", person: owner.person } as const;
		const { link, invite } = await store.createInvite(
			{ workspace: family, role: "viewer", uses: "unlimited", by },
			context,
		);
		const newcomer = async (name: string) => {
			const redeemed = await store.redeemInvite({ link, name }, context);
			assert.ok(redeemed.kind === "made");
			return redeemed.person;
		};
		const mia = await newcomer("Mia");
		const bo = await newcomer("Bo");
		const ann = await person("Ann", other);
		assert.equal((await store.redeemInvite({ link, person: ann.id }, context)).kind, "joined");
		// Mario's case: the row the link wrote for Bo is gone (removed in Share): he is still the link's.
		await store.unsetRole({ workspace: family, party: { kind: "person", person: bo } }, context);
		await holdingRows<LinkPerson>(
			asOwner,
			InviteLink,
			{ workspace: family, invite },
			"people",
			async (rows, list, ctx) => {
				const people = () => Object.fromEntries(rows().map(({ name, goes }) => [name, goes]));
				assert.deepEqual(
					people(),
					{ Mia: true, Bo: true, Ann: false },
					"its rows' people and those it made, each with goes",
				);
				await role(other, { kind: "person", person: mia }, "viewer");
				await until(list, () => people().Mia === false, within("Mia kept by a role elsewhere", ctx));
			},
		);
	});
});

// ERNDL-1503 step 3, review round 1 (Astra 2, 5, 6, should 1; Opus S9): what Share reads of the World, by its rules.
describe("Share's answers from the World", () => {
	const ThingsAll = { kind: NO_KIND, from: "" } as const;
	/** `who`'s row of `party` in the share list of `workspace` (on `thing` there). */
	const shareRowOf = async (who: P4Principal, workspace: WorkspaceId, party: Party, thing = "") => {
		let found: Record<string, unknown> | undefined;
		await holding<Record<string, unknown>>(who, ShareList, { workspace, thing }, async (held) => {
			found = held.rows().find((row) => row.partyKey === partyKey(party));
		});
		return found;
	};

	it("marks a thing's row `shares` where the reader may share it: Admin here and on the thing", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const bob = await person("Bob", team, "editor");
		const above = await board(pi, "From Pi");
		const other = await board(pi, "Other");
		await role(pi, ann.party, "admin", above);
		const shares = async (who: P4Principal) => {
			let seen: Record<string, boolean> = {};
			await holding<{ name: string; shares: boolean }>(
				who,
				ThingsList,
				{ workspace: team, ...ThingsAll },
				async (held) => {
					seen = Object.fromEntries(held.rows().map((row) => [row.name, row.shares]));
				},
			);
			return seen;
		};
		assert.deepEqual(
			await shares(ann.principal),
			{ "From Pi": true, Other: false },
			"Ann shares the thing she is Admin on",
		);
		assert.deepEqual(await shares(bob.principal), { "From Pi": false, Other: false }, "an Editor shares nothing");
		// The write agrees: Ann may give a role on it from Team.
		await store.setRole(
			{
				workspace: team,
				thing: above,
				party: bob.party,
				role: "viewer",
				source: BY,
				by: ann.party,
				caller: ann.caller,
			},
			context,
		);
		void other;
	});

	// A manager shut out of a thing may delete it, never move it where others read it.
	it("refuses moving a thing its mover isn't let in on, though they hold Move at both ends; deleting it passes", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(team, "Lab");
		const kim = await person("Kim", team, "editor");
		await role(lab, kim.party, "admin");
		const plan = await board(team, "Plan");
		await role(team, kim.party, "none", plan);
		await assert.rejects(
			store.move({ workspace: lab, thing: plan, from: team, caller: kim.caller }, context),
			/no Move where/,
			"a bare row's thing is never moved",
		);
		await store.remove({ workspace: team, thing: plan, caller: kim.caller }, context);
	});

	it("says who Private would stop, by the World's walk: a group row here keeps a member (`PrivatePreview`)", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", pi, "editor");
		const leo = await person("Leo", pi, "editor");
		const max = await person("Max", pi, "admin");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
		await role(team, { kind: "group", group: crew }, "viewer");
		await holdingRows<PrivateLeaving>(ann.principal, PrivatePreview, { workspace: team }, "leaving", async (rows) => {
			const leaving = rows().map(({ partyKey: key }) => key);
			assert.ok(!leaving.includes(partyKey(kim.party)), "Kim stays through Crew's row here");
			assert.ok(leaving.includes(partyKey(leo.party)), "Leo's row from Pi stops");
			assert.ok(!leaving.includes(partyKey(max.party)), "an Admin row from above passes");
			assert.ok(!leaving.includes(partyKey(ann.party)));
		});
	});

	it("names the rung the deciding row was set to where a thing from above caps it, and whether a row is the party's own", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", team, "editor");
		const above = await board(pi, "From Pi");
		const kims = await shareRowOf(ann.principal, team, kim.party, above);
		assert.deepEqual([kims?.role, kims?.set], ["participant", "editor"], "Editor at Team, Participant on the thing");
		const leo = await person("Leo", pi, "viewer");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await store.addToGroup({ group: crew, person: leo.id, source: BY }, context);
		await role(team, { kind: "group", group: crew }, "editor");
		const leos = await shareRowOf(ann.principal, team, leo.party);
		assert.deepEqual(
			[leos?.role, leos?.rowHere],
			["editor", false],
			"Crew's row decides; Leo has none of his own here",
		);
		assert.equal((await shareRowOf(ann.principal, team, kim.party))?.rowHere, true);
	});

	it("previews a link by the World's rules: its rung with the rows of the group it joins; a thing link where the thing lives", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const plan = await board(team, "Plan");
		const above = await board(pi, "From Pi");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await role(team, { kind: "group", group: crew }, "admin");
		const preview = async (args: {
			role: Role & ("viewer" | "participant" | "editor" | "admin");
			group?: typeof crew;
			target?: ThingId;
		}) =>
			Object.fromEntries(
				(await previewed(ann.principal, { workspace: team, ...args })).map(({ thing, ticks }) => [
					thing === plan ? "Plan" : thing === above ? "From Pi" : thing,
					[...ticks].sort().join(","),
				]),
			);
		const viewer = await preview({ role: "viewer" });
		const withCrew = await preview({ role: "viewer", group: crew });
		assert.notEqual(viewer.Plan, withCrew.Plan, "the group's Admin row gives more than the link's Viewer");
		assert.ok(withCrew.Plan?.includes("write"), "the preview includes what the group gives");
		assert.ok(!viewer.Plan?.includes("write"));
		// A link to Pi's thing from Team: the newcomer has only that row, read where the thing lives.
		await role(pi, ann.party, "admin", above);
		assert.deepEqual(Object.keys(await preview({ role: "editor", target: above })), ["From Pi"]);
	});
});

// Astra, step 3 round 2 (items 25, 28, 30): the invite preview of one thing with a group, its cost, Locate's own fields.
describe("Share's answers from the World, round 2", () => {
	it("previews a link to one thing with a group: the other things the group gives come too", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const one = await board(team, "One");
		const two = await board(team, "Two");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await role(team, { kind: "group", group: crew }, "editor");
		const spec = { workspace: team, target: one, role: "viewer", group: crew } as const;
		const predicted = await previewed(ann.principal, spec);
		const made = await store.createInvite({ ...spec, caller: ann.caller, by: ann.party }, context);
		const joined = await store.redeemInvite({ link: made.link, name: "Kim" }, context);
		if (joined.kind !== "made") throw new Error(joined.kind);
		const kim = callerKeyOf({ kind: "person", person: joined.person });
		const actual = await store.answerOf({ workspace: team, thing: two, callerKey: kim }, context);
		assert.ok(actual?.ticks.includes("write"));
		assert.ok(
			predicted.some((row) => row.thing === two && row.ticks.includes("write")),
			"the preview names what the group gives on the other things",
		);
	});

	it("reads a link to one thing without a group by key: no other thing's answer", async (t) => {
		const boards: ThingId[] = [];
		for (let i = 0; i < 24; i++) boards.push(await board(pi, `Board ${i}`));
		const answers = t.mock.method(engine.rules, "thingAnswer");
		const source = {
			list: "invitePreview",
			workspace: pi,
			asker: SERVER,
			thing: boards[0]!,
			role: "viewer",
		} as const;
		const held = (await engine.attachList({ ...source, group: NO_GROUP }, {
			advance: () => {},
			end: () => {},
		} as never))!;
		assert.equal((held.value as readonly PreviewedThing[]).length, 1);
		held.detach();
		const others = answers.mock.calls.filter(({ arguments: args }) => args[1] !== boards[0]);
		assert.equal(others.length, 0, "no answer read for another thing");
	});

	it("gives a person Locate finds through a group their own fields: no row of theirs here, their page opening; their own inherited", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", pi, "viewer");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
		await role(team, { kind: "group", group: crew }, "editor");
		await store.unsetRole({ workspace: pi, party: kim.party }, context);
		const [row, inherited] = await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(Locate, { ...NOT_ASKED, workspace: team, person: kim.id });
				const located = await until(ref.located, (value) => value !== undefined, within("Kim located", ctx));
				const party = await ctx.get(PartyInherited, {
					workspace: team,
					thing: ids.thing(""),
					party: partyKey(kim.party),
				});
				return [
					located?.kind === "ready" && located.placement === "people" ? located.row : undefined,
					party.inherited.value,
				] as const;
			},
			context,
			{ principal: ann.principal },
		);
		assert.deepEqual([row?.role, row?.rowHere, row?.opens], ["editor", false, true], "Crew's role, Kim's own fields");
		// Astra, round 3: what Kim would have without a row of her own is hers (Crew's Editor here), not Crew's.
		assert.deepEqual(inherited, { role: "editor", from: team }, "Kim's own inherited: Crew's Editor at Team");
	});
});

/**
 * The things a link from `workspace` to `target` (none: the place), giving `role` and joining `group`, would give, as
 * `InvitePreview` held by `principal` answers them now.
 */
async function previewed(
	principal: P4Principal,
	{
		workspace,
		target,
		role,
		group,
	}: { readonly workspace: WorkspaceId; readonly target?: ThingId; readonly role: Rung; readonly group?: GroupId },
): Promise<readonly PreviewedThing[]> {
	let found: readonly PreviewedThing[] = [];
	const params = { workspace, thing: target ?? "", role, group: group ?? NO_GROUP };
	await holdingRows<PreviewedThing>(principal, InvitePreview, params, "things", async (rows) => {
		found = rows();
	});
	return found;
}

/**
 * Runs `fn` as `principal` holding list object `List` with `params`, its list member `member` followed; its rows now.
 * Rejects as the hold does (a denied caller).
 */
function holdingRows<R>(
	principal: P4Principal,
	List: Contract,
	params: Record<string, unknown>,
	member: string,
	fn: (rows: () => readonly R[], watched: Watchable<unknown>, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = (await ctx.get(List as typeof ThingsList, params as never)) as unknown as Record<
				string,
				Watchable<{ readonly rows: readonly unknown[] } | undefined>
			>;
			const list = ref[member]!;
			(await list.watch(ctx)).start(async () => {});
			await until(list, (value) => value !== undefined, within(`the whole ${member}`, ctx));
			await fn(() => list.value!.rows as readonly R[], list, ctx);
		},
		context,
		{ principal },
	);
}

// Page audit round 2, §5.9: the confirmations' facts as objects the sheets hold, live while they show (target §10, §11),
// a selected link's people and a person's roles held alone (things-a M1, M2, M3; things-b M2).
describe("the confirmations' previews and the selected rows", () => {
	it("previews an invite link live: a role of its group's changed, a thing made here; nothing for a link the caller may not make", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const plan = await board(team, "Plan");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		const params = { workspace: team, thing: "", role: "viewer", group: crew };
		await holdingRows<PreviewedThing>(ann.principal, InvitePreview, params, "things", async (rows, list, ctx) => {
			const ticksOf = (thing: ThingId) => rows().find((row) => row.thing === thing)?.ticks ?? [];
			assert.ok(!ticksOf(plan).includes("write"), "the link's Viewer reads only");
			await role(team, { kind: "group", group: crew }, "admin");
			await until(list, () => ticksOf(plan).includes("write"), within("the group's Admin row", ctx));
			const notes = await board(team, "Notes");
			await until(list, () => ticksOf(notes).length > 0, within("a thing made here", ctx));
		});
		// A group a Share holder here doesn't manage (an owners' group): such a link would be refused, so it previews nothing.
		const owners = await store.makeGroup({ name: "Owners' crew", managedBy: { kind: "people" } }, context);
		await holdingRows<PreviewedThing>(
			ann.principal,
			InvitePreview,
			{ ...params, group: owners },
			"things",
			async (rows) => {
				assert.deepEqual(rows(), [], "no rows for a link its write would refuse");
			},
		);
		const bob = await person("Bob", team, "editor");
		await assert.rejects(
			holdingRows(bob.principal, InvitePreview, params, "things", async () => {}),
			/nothing given here/,
		);
	});

	it("lists no agents' things outside a session, for a Share holder; denies anyone else", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const params = { workspace: team, agentsOn: ids.kind("pi.environments.machine") };
		await holdingRows(ann.principal, InviteAgents, params, "agents", async (rows) => {
			assert.deepEqual(rows(), [], "a place with no own agents");
		});
		const bob = await person("Bob", team, "editor");
		await assert.rejects(
			holdingRows(bob.principal, InviteAgents, params, "agents", async () => {}),
			/nothing given here/,
		);
	});

	it("names the parties Private would stop coming in, live as a row is set above", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", pi, "viewer");
		await holdingRows<PrivateLeaving>(
			ann.principal,
			PrivatePreview,
			{ workspace: team },
			"leaving",
			async (rows, list, ctx) => {
				const leaving = () => rows().map((row) => row.name);
				assert.deepEqual(leaving(), ["Kim"], "Kim's Viewer comes from Pi; the owners' Admin rows pass");
				await person("Leo", pi, "participant");
				await until(list, () => leaving().includes("Leo"), within("Leo given a role above", ctx));
				await role(team, kim.party, "viewer");
				await until(list, () => !leaving().includes("Kim"), within("Kim's own row here keeps her", ctx));
			},
		);
	});

	it("lists one link's people alone, live as a role elsewhere decides whether a revoke removes them", async () => {
		const family = await plain(pi, "Family");
		const other = await plain(pi, "Other");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		const by = { kind: "person", person: owner.person } as const;
		const { link, invite } = await store.createInvite(
			{ workspace: family, role: "viewer", uses: "unlimited", by },
			context,
		);
		const second = await store.createInvite({ workspace: family, role: "viewer", by }, context);
		const redeemed = await store.redeemInvite({ link, name: "Mia" }, context);
		assert.ok(redeemed.kind === "made");
		assert.equal((await store.redeemInvite({ link: second.link, name: "Bo" }, context)).kind, "made");
		await holdingRows<LinkPerson>(
			asOwner,
			InviteLink,
			{ workspace: family, invite },
			"people",
			async (rows, list, ctx) => {
				assert.deepEqual(
					rows().map(({ name, goes }) => [name, goes]),
					[["Mia", true]],
					"this link's people only",
				);
				await role(other, { kind: "person", person: redeemed.person }, "viewer");
				await until(
					list,
					() => rows()[0]?.goes === false,
					within("the link's sheet: Mia kept by a role elsewhere", ctx),
				);
			},
		);
		// A link made elsewhere is no link of this place.
		await holdingRows<LinkPerson>(asOwner, InviteLink, { workspace: other, invite }, "people", async (rows) => {
			assert.deepEqual(rows(), []);
		});
		// A link that expires has no people from then on, with no write.
		const brief = await store.createInvite(
			{ workspace: family, role: "viewer", uses: "unlimited", expires: 1500, by },
			context,
		);
		assert.equal((await store.redeemInvite({ link: brief.link, name: "Ed" }, context)).kind, "made");
		await holdingRows<LinkPerson>(
			asOwner,
			InviteLink,
			{ workspace: family, invite: brief.invite },
			"people",
			async (rows, list, ctx) => {
				assert.deepEqual(
					rows().map(({ name }) => name),
					["Ed"],
				);
				await until(list, () => rows().length === 0, within("the brief link expired", ctx));
			},
		);
	});

	it("lists one person's roles for an owner, live; denies anyone else", async () => {
		const team = await plain(pi, "Team");
		const kim = await person("Kim", team, "viewer");
		const plan = await board(team, "Plan");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		await holdingRows<PersonRoleRow>(asOwner, PersonRoles, { person: kim.id }, "roles", async (rows, list, ctx) => {
			assert.deepEqual(
				rows().map(({ place, thing, role: rung }) => [place, thing?.name ?? null, rung]),
				[["Team", null, "viewer"]],
			);
			await role(team, kim.party, "editor", plan);
			await until(list, () => rows().length === 2, within("Kim's row on Plan", ctx));
			assert.deepEqual(rows().find((row) => row.thing !== null)?.at, plan, "keyed by where it is set");
		});
		await assert.rejects(holdingRows(kim.principal, PersonRoles, { person: kim.id }, "roles", async () => {}));
	});

	it("follows what a party would have without its own row, live as a row from above changes; denies a non-Share holder", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", pi, "viewer");
		await role(team, kim.party, "editor");
		const plan = await board(team, "Plan");
		const params = { workspace: team, thing: ids.thing(""), party: partyKey(kim.party) };
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(PartyInherited, params);
				const onPlan = await ctx.get(PartyInherited, { ...params, thing: plan });
				assert.deepEqual(
					ref.inherited.value,
					{ role: "viewer", from: pi },
					"Kim's Viewer at Pi, not her own Editor",
				);
				assert.deepEqual(onPlan.inherited.value, { role: "editor", from: team }, "on Plan: her row at Team");
				(await ref.inherited.watch(ctx)).start(async () => {});
				await role(pi, kim.party, "participant");
				await until(ref.inherited, (now) => now?.role === "participant", within("Kim's row at Pi changed", ctx));
				await store.unsetRole({ workspace: pi, party: kim.party }, context);
				await until(ref.inherited, (now) => now === null, within("nothing from above", ctx));
			},
			context,
			{ principal: ann.principal },
		);
		const bob = await person("Bob", team, "editor");
		await assert.rejects(
			w.host.root(
				async (ctx) => {
					await ctx.get(PartyInherited, params);
				},
				context,
				{ principal: bob.principal },
			),
			/nothing given here/,
		);
	});

	// Astra, M2 review: a party's inherited role decided on the thing itself (a group's row there) names no workspace.
	it("says a party's inherited role on a thing comes from the thing itself when a group's row on it decides", async () => {
		const team = await plain(pi, "Team");
		const plan = await board(team, "Plan");
		const ann = await person("Ann", team, "admin");
		const kim = await person("Kim", team, "viewer");
		const crew = await store.makeWorkspaceGroup({ workspace: team, name: "Crew" }, context);
		await store.addToGroup({ group: crew, person: kim.id, source: BY }, context);
		await role(team, { kind: "group", group: crew }, "editor", plan);
		await role(team, kim.party, "participant", plan);
		await w.host.root(
			async (ctx) => {
				const ref = await ctx.get(PartyInherited, { workspace: team, thing: plan, party: partyKey(kim.party) });
				assert.deepEqual(ref.inherited.value, { role: "editor", from: null }, "Crew's Editor on Plan itself");
			},
			context,
			{ principal: ann.principal },
		);
	});

	// Astra, M2 review: a role leaving with its archived place changes whether a revoke removes the person.
	it("says who a revoke removes as the revoke does, also when a role elsewhere leaves with its archived place", async () => {
		const family = await plain(pi, "Family");
		const other = await plain(pi, "Other");
		const owner = await store.machineOwner({}, context);
		const by = { kind: "person", person: owner.person } as const;
		const { link, invite } = await store.createInvite(
			{ workspace: family, role: "viewer", uses: "unlimited", by },
			context,
		);
		const added = await store.redeemInvite({ link, name: "Mia" }, context);
		assert.ok(added.kind === "made");
		await role(other, { kind: "person", person: added.person }, "viewer");
		const asOwner: P4Principal = { ...by, name: owner.name };
		await holdingRows<LinkPerson>(
			asOwner,
			InviteLink,
			{ workspace: family, invite },
			"people",
			async (rows, list, ctx) => {
				assert.equal(rows()[0]?.goes, false, "Mia's role in Other keeps her");
				await store.setArchived({ parent: pi, workspace: other, archived: true }, context);
				await until(
					list,
					() => rows()[0]?.goes === true,
					within("Other archived: Mia's role there keeps no one", ctx),
				);
				const promised = rows()[0]?.goes;
				await store.revokeInvite({ workspace: family, invite, removePeople: true }, ctx);
				const gone = !w.rows("persons").some((row) => row.person === added.person);
				assert.equal(gone, promised, "the revoke does what the link's people said");
			},
		);
	});

	// Astra, M2 review: a group's row on the path decides whether a person's page opens here.
	it("says a link's person's page opens here once a group they joined through it gets a role here", async () => {
		const family = await plain(pi, "Family");
		const plan = await board(family, "Plan");
		const crew = await store.makeWorkspaceGroup({ workspace: family, name: "Crew" }, context);
		const owner = await store.machineOwner({}, context);
		const by = { kind: "person", person: owner.person } as const;
		const { link, invite } = await store.createInvite(
			{ workspace: family, target: plan, group: crew, role: "viewer", uses: "unlimited", by },
			context,
		);
		assert.equal((await store.redeemInvite({ link, name: "Mia" }, context)).kind, "made");
		const asOwner: P4Principal = { ...by, name: owner.name };
		await holdingRows<LinkPerson>(
			asOwner,
			InviteLink,
			{ workspace: family, invite },
			"people",
			async (rows, list, ctx) => {
				assert.equal(rows()[0]?.opens, false, "Mia has a row on Plan only");
				await role(family, { kind: "group", group: crew }, "viewer");
				await until(list, () => rows()[0]?.opens === true, within("Crew's row here opens Mia's page", ctx));
			},
		);
	});

	// Astra, M2 review: a removal cuts its subtree's top line at once; the lines below stay until the sweep.
	it("lists no role of a person's below a removed workspace before the sweep", async (t) => {
		const parent = await plain(pi, "Parent");
		const child = await plain(parent, "Child");
		const kim = await person("Kim", child, "editor");
		const owner = await store.machineOwner({}, context);
		const asOwner: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		holdSweeps(t);
		await holdingRows<PersonRoleRow>(asOwner, PersonRoles, { person: kim.id }, "roles", async (rows, list, ctx) => {
			assert.equal(rows().length, 1);
			await store.removeWorkspace({ workspace: parent }, context);
			await until(list, () => rows().length === 0, within("Child is no live place once Parent is removed", ctx));
		});
	});
});
