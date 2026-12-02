// The people picker (`PickerList`; `picker.ts`, `picker-offers.ts`, `list-rows.ts`'s invite groups; target §10, §14):
// it offers a Manage people or Manage ticks holder the persons, groups and named agents present where they see people
// (a guest sees none), by folded label, searched by word starts, unnamed agents last; the owner every person and group;
// a workspace's own groups for a put-in there, also put in nowhere; its check (`offers`, at a put-in's turn) agrees with
// its list; everyone here and the agents are offered to no one. It follows commits live, in the commit, counting a
// member row in or out and computing the offer whole only for a change of its caller's own presence; after random
// commits every open picker equals a fresh `offeredTo` over the same caches. `inviteGroup` offers the groups managed at
// or above the workspace whose manager check the caller passes (an owner also `people`'s), live.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	type P4Principal,
	PickerList,
	type PickerRow,
	type Reference,
	until,
} from "@earendil-works/p4/v1";
import { within } from "../../../test/until.ts";
import type { Who } from "../access-rules.ts";
import { ThingsStore } from "../contract.server.ts";
import { type Caller, type ManagedBy, managedByKey, type Party, partyKey, type Source } from "../contract.ts";
import { inviteGroupRows } from "../list-rows.ts";
import { isNamedParty, seesPeople } from "../rules.ts";
import type { World as Engine } from "../world.ts";
import { refused } from "./kind-server.ts";
import { Board } from "./kinds.ts";
import { type World, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

let w: World;
let engine: Engine;
let store: Reference<typeof ThingsStore>;
let pi: string;

beforeEach(async () => {
	({ w, engine } = await worldWithEngine(context));
	store = await w.host.get(ThingsStore, {}, context);
	pi = (await store.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
});

afterEach(() => w.close(context));

const plain = (parent: string, name: string) =>
	store.makeWorkspace({ kind: "things.plain", workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `workspaces`: their principal, party and caller. */
async function person(name: string, ...workspaces: string[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces) await store.putParty({ workspace, party, source: BY }, context);
	const principal: P4Principal = { kind: "person", id, name };
	const caller: Caller = { kind: "person", person: id };
	return { id, party, principal, caller };
}

/** Gives `party` the workspace ticks `ticks` at `workspace` itself (or takes them back: `gives` false). */
const give = (workspace: string, party: Party, ticks: readonly string[], gives = true) =>
	store.setTicks(
		{ source: BY, ticks: ticks.map((tick) => ({ workspace, thing: workspace, party, tick, gives })) },
		context,
	);

/** A picker as a page holds it: its rows now, every page loaded. */
type Held = { readonly ref: Reference<typeof PickerList>; rows(): readonly PickerRow[]; all(): Promise<PickerRow[]> };

/** Runs `fn` as `principal` holding the picker of `workspace` (`query`, `purpose`), its list followed. */
function picking(
	principal: P4Principal,
	{
		workspace,
		query = "",
		purpose = "party",
	}: { workspace: string; query?: string; purpose?: "party" | "inviteGroup" },
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			const ref = await ctx.get(PickerList, { workspace, view: "screen", query, purpose }, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the first page", ctx));
			const rows = () => ref.list.value.rows;
			const all = async () => {
				while (ref.list.value.moreAfter) await ref.more(ctx);
				return [...rows()];
			};
			await fn({ ref, rows, all }, ctx);
		},
		context,
		{ principal },
	);
}

/** The labels of `rows`, in their order (`""`: an unnamed agent). */
const labels = (rows: readonly PickerRow[]) => rows.map(({ label }) => label);

describe("whom the picker offers", () => {
	it("offers who is present where the caller is, by folded label, searched by word starts; its check agrees", async () => {
		const [family, club, other] = [await plain(pi, "Family"), await plain(pi, "Club"), await plain(pi, "Other")];
		const ann = await person("Ann", family, club);
		await person("leo", family);
		await person("Kim Ärger", club);
		const stranger = await person("Stranger", other);
		await give(family, ann.party, ["managePeople"]);
		await picking(ann.principal, { workspace: family }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Kim Ärger", "leo"]);
			for (const { party } of held.rows()) {
				await store.putParty({ workspace: family, party, source: BY, caller: ann.caller }, context);
			}
		});
		await picking(ann.principal, { workspace: family, query: "ar" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Kim Ärger"]);
		});
		await refused(
			store.putParty({ workspace: family, party: stranger.party, source: BY, caller: ann.caller }, context),
			"invalid",
			"notOffered",
		);
		await refused(
			store.putParty({ workspace: family, party: { kind: "everyone" }, source: BY, caller: ann.caller }, context),
			"invalid",
		);
	});

	it("offers the owner every person and group, live as one is made", async () => {
		const owner = await store.machineOwner({}, context);
		await person("Leo");
		await store.makeGroup({ name: "Kids", managedBy: { kind: "people" }, outside: false }, context);
		const principal: P4Principal = { kind: "person", id: owner.person, name: owner.name };
		await picking(principal, { workspace: pi }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Kids", "Leo"]);
			await person("Bea");
			// Told in the make's commit: the picker holds it once the write answered.
			assert.deepEqual(labels(held.rows()), ["Ann", "Bea", "Kids", "Leo"]);
		});
	});

	it("lets the owner put in only what the owner's list holds: no everyone here, agents or session's agent", async () => {
		// Opus's case (ERNDL-1247): a put-in the owner's picker never offers is refused at its turn.
		const owner = (await store.machineOwner({}, context)).person;
		const caller = { kind: "person", person: owner } as const;
		const by = { kind: "person", person: owner } as const;
		for (const party of [
			{ kind: "everyone" },
			{ kind: "agents" },
			{ kind: "agent", session: "no-such-session" },
		] as const) {
			await refused(store.putParty({ workspace: pi, party, source: by, caller }, context), "invalid", "notOffered");
		}
	});

	it("offers a guest none of the people where they count only as a guest; the check refuses alike", async () => {
		// ERNDL-1247 test 5: a guest sees no other members.
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy }, outside: true },
			context,
		);
		const kim = await person("Kim");
		await store.addToGroup({ group: guests, person: kim.id, source: BY }, context);
		await store.putParty({ workspace: deploy, party: { kind: "group", group: guests }, source: BY }, context);
		await give(deploy, kim.party, ["managePeople"]);
		await picking(kim.principal, { workspace: deploy }, async (held) => {
			// Deploy's own group only (a put-in there), none of the people present there.
			assert.deepEqual(labels(held.rows()), ["Guests"]);
		});
		await refused(
			store.putParty({ workspace: deploy, party: ann.party, source: BY, caller: kim.caller }, context),
			"invalid",
			"notOffered",
		);
	});

	it("offers a workspace's own groups for a put-in there, also put in nowhere and made while open", async () => {
		// D505: otherwise a Guests group taken out could never be put back from the page.
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		await give(deploy, ann.party, ["managePeople"]);
		await give(team, ann.party, ["managePeople"]);
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy }, outside: true },
			context,
		);
		const party: Party = { kind: "group", group: guests };
		await picking(ann.principal, { workspace: deploy }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Guests"]);
			// One made there while the picker is open: in the make's commit.
			await store.makeGroup(
				{ name: "Helpers", managedBy: { kind: "workspace", workspace: deploy }, outside: false },
				context,
			);
			assert.deepEqual(labels(held.rows()), ["Ann", "Guests", "Helpers"]);
		});
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann"]);
		});
		await refused(
			store.putParty({ workspace: team, party, source: BY, caller: ann.caller }, context),
			"invalid",
			"notOffered",
		);
		await store.putParty({ workspace: deploy, party, source: BY, caller: ann.caller }, context);
	});

	it("names a session's agent only for a caller present in that session; an unnamed agent comes last", async () => {
		const team = await plain(pi, "Team");
		const session = await plain(team, "Fix the login");
		const ann = await person("Ann", team, session);
		const bob = await person("Bob", team);
		await store.setSwitch({ workspace: session, item: { kind: "party", party: bob.party }, shown: false }, context);
		await store.putParty({ workspace: team, party: { kind: "agent", session }, source: BY }, context);
		for (const who of [ann, bob]) await give(team, who.party, ["managePeople"]);
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Bob", "Fix the login"]);
			await store.rename({ thing: session, name: "Deploy" }, context);
			// A session's rename reaches its agent's row by key, in the rename's commit.
			assert.deepEqual(labels(held.rows()), ["Ann", "Bob", "Deploy"]);
		});
		await picking(bob.principal, { workspace: team }, async (held) => {
			assert.deepEqual(
				held.rows().map(({ label, unnamed }) => [label, unnamed]),
				[
					["Ann", false],
					["Bob", false],
					["", true],
				],
			);
		});
	});
});

describe("who may hold the picker", () => {
	it("admits a Manage people or a Manage ticks holder with one offer, denies anyone else, and a loss live", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		const bob = await person("Bob", team);
		await assert.rejects(
			picking(bob.principal, { workspace: team }, async () => {}),
			/denied|not/i,
		);
		await give(team, bob.party, ["manageTicks"]);
		await give(team, ann.party, ["managePeople"]);
		let offeredToAnn: readonly string[] = [];
		await picking(ann.principal, { workspace: team }, async (held) => {
			offeredToAnn = labels(held.rows());
		});
		await picking(bob.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), offeredToAnn);
			await give(team, bob.party, ["manageTicks"], false);
			await until(held.ref.state, (state) => state.kind === "failed", within("denied", context));
		});
	});
});

describe("the picker kept live", () => {
	it("counts a put-in in and a take-out out in the commit, a party given twice staying until both go", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const leo = await person("Leo");
		await give(team, ann.party, ["managePeople"]);
		await picking(ann.principal, { workspace: team }, async (held) => {
			await store.putParty({ workspace: deploy, party: leo.party, source: BY }, context);
			assert.deepEqual(labels(held.rows()), ["Ann", "Leo"]);
			// Leo given twice: put into Team (Ann's root) and Deploy.
			await store.putParty({ workspace: team, party: leo.party, source: BY }, context);
			await store.removeParty({ workspace: deploy, party: leo.party }, context);
			assert.deepEqual(labels(held.rows()), ["Ann", "Leo"]);
			await store.removeParty({ workspace: team, party: leo.party }, context);
			assert.deepEqual(labels(held.rows()), ["Ann"]);
		});
	});

	it("computes an offer whole only for a change of its caller's own presence, never for another's put-in", async () => {
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		const leo = await person("Leo");
		await give(team, ann.party, ["managePeople"]);
		await picking(ann.principal, { workspace: team }, async () => {
			const before = w.count("things.world.offers");
			await store.putParty({ workspace: deploy, party: leo.party, source: BY }, context);
			await store.setSwitch({ workspace: team, item: { kind: "party", party: leo.party }, shown: false }, context);
			const others = w.count("things.world.offers") - before;
			await store.putParty({ workspace: deploy, party: ann.party, source: BY }, context);
			assert.deepEqual([others, w.count("things.world.offers") - before], [0, 1]);
		});
	});
});

describe("what an offer costs", () => {
	it("reads where its caller sees people by key: 20 sessions' agents offered and named compute no session's entries", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await give(team, ann.party, ["managePeople"]);
		for (let i = 0; i < 20; i++) {
			const session = await plain(team, `s${i}`);
			await store.putParty({ workspace: session, party: { kind: "agent", session }, source: BY }, context);
		}
		const before = w.count("things.world.computes");
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.equal(held.rows().length, 21);
			assert.ok(held.rows().every(({ unnamed }) => !unnamed));
		});
		// Pi's and Team's results only (each computed once, kept: workspaces below them ask for them).
		assert.equal(w.count("things.world.computes") - before, 2);
	});

	it("reads no caller's entries for a commit that reaches no offer: a rename, a workspace made elsewhere", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const board = await store.make({ kind: Board.name, name: "b", workspace: other, input: {}, by: BY }, context);
		const callers = new Set<string>();
		const held: { detach(): void }[] = [];
		for (let i = 0; i < 12; i++) {
			const p = await person(`P${i}`, team);
			callers.add(p.id);
			held.push(
				(await engine.attachList({ list: "picker", workspace: team, caller: p.caller, words: [] }, SILENT))!,
			);
		}
		const read = countPersons(t, callers);
		await store.rename({ thing: board, name: "renamed" }, context);
		await plain(other, "Elsewhere");
		for (const each of held) each.detach();
		// Astra, round 5: every one of the 12 callers was read for a rename no offer shows.
		assert.equal(read(), 0);
	});

	it("re-rows nothing for a party made that it offers no one, nor for 64 sessions made with 8 pickers open", async () => {
		const team = await plain(pi, "Team");
		const callers = [];
		for (let i = 0; i < 8; i++) callers.push(await person(`Q${i}`, team));
		for (let i = 0; i < 32; i++) await person(`P${i}`, team);
		const pickers: { frames: number; detach(): void }[] = [];
		for (const { caller } of callers) {
			const frames = { frames: 0, detach: () => {} };
			const observer = { advance: () => void frames.frames++, end: () => {} };
			const source = { list: "picker", workspace: team, caller, words: [] } as const;
			frames.detach = (await engine.attachList(source, observer))!.detach;
			pickers.push(frames);
		}
		const offers = w.count("things.world.offers");
		await person("Outside");
		for (let i = 0; i < 64; i++) await plain(team, `s${i}`);
		for (const picker of pickers) picker.detach();
		// Astra and Opus, round 5: each unrelated party and each session re-filtered every open picker's rows.
		assert.deepEqual(
			[pickers.map(({ frames }) => frames), w.count("things.world.offers") - offers],
			[pickers.map(() => 0), 0],
		);
	});

	it("finds the topmost of its roots in one pass: disjoint roots cost linear", async (t: TestContext) => {
		const samples: number[] = [];
		for (const n of [16, 32]) {
			const caller = await person(`Root${n}`);
			const paths = new Set<string>();
			for (let i = 0; i < n; i++) {
				const root = await plain(pi, `r${n}-${i}`);
				await store.putParty({ workspace: root, party: caller.party, source: BY }, context);
				paths.add(engine.c.workspaces.get({ workspace: root })!.pathText);
			}
			const startsWith = String.prototype.startsWith;
			let pairs = 0;
			t.mock.method(String.prototype, "startsWith", function (this: string, prefix: string, at?: number) {
				if (paths.has(String(this)) && paths.has(prefix)) pairs++;
				return startsWith.call(this, prefix, at);
			});
			const source = { list: "picker", workspace: pi, caller: caller.caller, words: [] } as const;
			const attached = (await engine.attachList(source, SILENT))!;
			t.mock.restoreAll();
			attached.detach();
			samples.push(pairs);
		}
		// Astra, round 5: 240 and 992 root pairs compared (every root against every other).
		assert.ok(samples[1]! <= 2.5 * Math.max(samples[0]!, 1), `${samples}`);
	});
});

describe("the picker over a line cut and back", () => {
	it("counts the member rows of a line back in when it appears again, as a fresh offer has them", async (t: TestContext) => {
		const { world, fresh, tables, write, put } = await probe(t);
		await write((tx) => {
			put.line(tx, "pi");
			put.line(tx, "p1", "pi");
			for (const person of ["bo", "cy"]) {
				tx.put(tables.persons, {
					person,
					name: person,
					owner: 0,
					madeBy: { kind: "plugin", plugin: "test" },
					madeByKey: "plugin/test",
				});
			}
			put.member(tx, "pi", { kind: "person", person: "cy" });
			put.member(tx, "p1", { kind: "person", person: "bo" });
		});
		const source = { list: "picker", workspace: "pi", caller: { kind: "person", person: "cy" }, words: [] } as const;
		let live: readonly PickerRow[] = [];
		const held = (await world.attachList(source, {
			advance: (change) => {
				// A picker's source tells its rows whole with each change (a plain ordered source).
				live = (change as { value: readonly PickerRow[] }).value;
			},
			end: () => {},
		}))!;
		live = held.value as readonly PickerRow[];
		const offered = (rows: readonly PickerRow[]) => rows.some(({ key }) => key === "person/bo");
		const both = async () => {
			const clean = fresh();
			const built = (await clean.attachList(source, SILENT))!;
			const pair = [offered(live), offered(built.value as readonly PickerRow[])];
			built.detach();
			clean.close();
			return pair;
		};
		const states = [await both()];
		const line = await tables.workspaces.get({ workspace: "p1" }, context);
		await write((tx) => tx.delete(tables.workspaces, { workspace: "p1" }));
		states.push(await both());
		await write((tx) => tx.put(tables.workspaces, line!));
		states.push(await both());
		held.detach();
		// Astra, round 5: the line back with its member rows was never counted in again (held false, fresh true).
		assert.deepEqual(states, [
			[true, true],
			[false, false],
			[true, true],
		]);
	});
});

/** An observer that ignores what it is told. */
const SILENT = { advance: () => {}, end: () => {} };

/** Counts the keyed reads of the persons `ids` from the World's cache, from now on. */
function countPersons(t: TestContext, ids: ReadonlySet<string>): () => number {
	const get = engine.c.persons.get.bind(engine.c.persons);
	let read = 0;
	t.mock.method(engine.c.persons, "get", (key: { readonly person: string }) => {
		if (ids.has(key.person)) read++;
		return get(key);
	});
	return () => read;
}

describe("the groups an invite may join", () => {
	it("offers those managed at or above where the caller passes the manager check, an owner also people's, live", async () => {
		const org = await plain(pi, "Org");
		const team = await plain(org, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", org);
		await give(team, ann.party, ["managePeople"]);
		await give(deploy, ann.party, ["managePeople"]);
		const group = (name: string, managedBy: ManagedBy) =>
			store.makeGroup({ name, managedBy, outside: false }, context);
		await group("of org", { kind: "workspace", workspace: org });
		await group("of team", { kind: "workspace", workspace: team });
		await group("of deploy", { kind: "workspace", workspace: deploy });
		await group("of people", { kind: "people" });
		await group("of a provider", { kind: "provider", name: "radius" });
		await picking(ann.principal, { workspace: deploy, purpose: "inviteGroup" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["of deploy", "of team"]);
			await group("of team too", { kind: "workspace", workspace: team });
			assert.deepEqual(labels(held.rows()), ["of deploy", "of team", "of team too"]);
			await give(team, ann.party, ["managePeople"], false);
			assert.deepEqual(labels(held.rows()), ["of deploy"]);
		});
		const owner = await store.machineOwner({}, context);
		const principal: P4Principal = { kind: "person", id: owner.person, name: owner.name };
		await picking(principal, { workspace: deploy, purpose: "inviteGroup", query: "of p" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["of people"]);
		});
	});

	it("checks the managers on its path by key: O(depth) workspace reads", async (t: TestContext) => {
		const owner: Caller = { kind: "person", person: (await store.machineOwner({}, context)).person };
		const places = [pi];
		for (let i = 1; i < 32; i++) places.push(await plain(places.at(-1)!, `w${i}`));
		const reads = engine.listReads();
		engine.rules.accessOf(places.at(-1)!);
		const get = engine.c.workspaces.get.bind(engine.c.workspaces);
		let read = 0;
		t.mock.method(engine.c.workspaces, "get", (key: { readonly workspace: string }) => {
			read++;
			return get(key);
		});
		const samples: number[] = [];
		for (const depth of [8, 16, 32]) {
			read = 0;
			inviteGroupRows(reads, places[depth - 1]!, owner, []);
			samples.push(read);
		}
		// Astra, round 5: 44, 152 and 561 reads (each manager check walked the path above it again).
		assert.ok(samples[2]! <= 2.2 * samples[1]! && samples[1]! <= 2.2 * samples[0]!, `${samples}`);
	});
});

describe("the picker's offer against a fresh one", () => {
	for (const seed of [1, 2, 3, 4]) {
		it(`equals a fresh offeredTo after every random commit, seed ${seed}`, (t) => randomRun(t, seed, 120));
	}
});

/**
 * What `caller` is offered now, computed fresh over the World's caches and rules (the oracle): an owner every person and
 * group; anyone else the named parties present, not hidden, in each workspace where they see people.
 */
function offeredTo(caller: Caller): ReadonlySet<string> {
	const { rules, c } = engine;
	const who: Who = rules.who(caller);
	const offered = new Set<string>();
	if (who.everything) {
		for (const owner of [0, 1]) {
			for (const { person } of c.persons.index("byOwner").get(owner).values()) {
				offered.add(partyKey({ kind: "person", person }));
			}
		}
		for (const outside of [false, true]) {
			for (const { group } of c.groups.index("byOutside").get(outside).values()) {
				offered.add(partyKey({ kind: "group", group }));
			}
		}
		return offered;
	}
	const root = c.workspaces.get({ workspace: pi })!;
	for (const { workspace } of c.workspaces.index("under").get(root.pathText).values()) {
		const access = rules.accessOf(workspace);
		if (!seesPeople(rules.counted(access, who))) continue;
		for (const key of access.present) if (isNamedParty(key) && !access.hidden.has(key)) offered.add(key);
	}
	return offered;
}

/** The groups `workspace` manages (a put-in there offers them). */
function ownGroups(workspace: string): string[] {
	const key = managedByKey({ kind: "workspace", workspace });
	return [...engine.c.groups.index("ofManager").get(key).values()].map(({ group }) =>
		partyKey({ kind: "group", group }),
	);
}

/** A small seeded random number generator (mulberry32). */
function seeded(seed: number): () => number {
	let a = seed >>> 0;
	return () => {
		a = (a + 0x6d2b79f5) >>> 0;
		let t = a;
		t = Math.imul(t ^ (t >>> 15), t | 1);
		t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
		return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
	};
}

/**
 * Seed `seed`'s run: a tree, persons, groups and sessions' agents; three callers, each holding the picker of the
 * workspace they manage (put in there for good); then `writes` random commits (put-ins and take-outs of anyone,
 * people hidden and shown, people defaults, group memberships, workspaces made and removed), after each every picker's
 * rows (every page) compared with a fresh `offeredTo` and the workspace's own groups.
 */
async function randomRun(t: TestContext, seed: number, writes: number): Promise<void> {
	const random = seeded(seed);
	const pick = <T>(items: readonly T[]): T => items[Math.floor(random() * items.length)]!;
	const workspaces = [pi];
	for (let i = 0; i < 8; i++) workspaces.push(await plain(pick(workspaces), `w${i}`));
	const fixed = new Set(workspaces.slice(0, 4));
	const persons: Awaited<ReturnType<typeof person>>[] = [];
	for (let i = 0; i < 6; i++) persons.push(await person(`p${i}`));
	const groups: string[] = [];
	for (let i = 0; i < 3; i++) {
		const managedBy: ManagedBy = i === 0 ? { kind: "people" } : { kind: "workspace", workspace: workspaces[i]! };
		groups.push(await store.makeGroup({ name: `g${i}`, managedBy, outside: i === 2 }, context));
	}
	const callers = persons.slice(0, 3).map((p, i) => ({ ...p, at: workspaces[i + 1]! }));
	for (const { party, at } of callers) {
		await store.putParty({ workspace: at, party, source: { kind: "plugin", plugin: "anchor" } }, context);
		await give(at, party, ["managePeople"]);
	}
	const parties = (): Party[] => [
		...persons.map(({ party }) => party),
		...groups.map((group): Party => ({ kind: "group", group })),
		...workspaces.slice(1).map((session): Party => ({ kind: "agent", session })),
	];
	const write = async () => {
		const roll = random();
		const at = pick(workspaces);
		if (roll < 0.35) return store.putParty({ workspace: at, party: pick(parties()), source: BY }, context);
		if (roll < 0.55) {
			const party = pick(parties());
			// A caller stays put in where they manage (their picker stays theirs).
			if (callers.some((caller) => caller.at === at && partyKey(caller.party) === partyKey(party))) return;
			return store.removeParty({ workspace: at, party }, context);
		}
		if (roll < 0.7) {
			const shown = random() < 0.5 ? false : undefined;
			return store.setSwitch({ workspace: at, item: { kind: "party", party: pick(parties()) }, shown }, context);
		}
		if (roll < 0.78) return store.setDefaults({ workspace: at, showsPeople: random() < 0.5 }, context);
		if (roll < 0.88) {
			const [group, { id }] = [pick(groups), pick(persons)];
			return random() < 0.6
				? store.addToGroup({ group, person: id, source: BY }, context)
				: store.removeFromGroup({ group, person: id, source: BY }, context);
		}
		if (roll < 0.94) {
			workspaces.push(await plain(at, `w${workspaces.length}`));
			return;
		}
		const gone = pick(workspaces.filter((workspace) => !fixed.has(workspace)));
		if (gone === undefined) return;
		await store.removeWorkspace({ workspace: gone }, context);
		// Its subtree goes with it: the writes name only workspaces whose lines reach the root.
		workspaces.splice(0, workspaces.length, ...workspaces.filter(reachesRoot));
	};
	const check = async (held: readonly { caller: Caller; at: string; picker: Held }[], step: number) => {
		for (const { caller, at, picker } of held) {
			const expected = new Set([...offeredTo(caller), ...ownGroups(at)]);
			// A party no longer there has no row (its label is gone): compared among the parties that exist.
			const exists = (key: string) => labelled(key);
			const want = [...expected].filter(exists).sort();
			const got = (await picker.all()).map(({ key }) => key).sort();
			assert.deepEqual(got, want, `seed ${seed}, step ${step}, ${caller.kind === "person" ? caller.person : ""}`);
		}
	};
	const held: { caller: Caller; at: string; picker: Held }[] = [];
	const open = async (index: number): Promise<void> => {
		if (index === callers.length) {
			await check(held, 0);
			for (let step = 1; step <= writes; step++) {
				await write().catch((error: { code?: string }) => {
					if (error.code !== "invalid") throw error;
				});
				await check(held, step);
			}
			return;
		}
		const { principal, caller, at } = callers[index]!;
		await picking(principal, { workspace: at }, async (picker) => {
			held.push({ caller, at, picker });
			await open(index + 1);
		});
	};
	await open(0);
	t.diagnostic(`seed ${seed}: ${workspaces.length} workspaces, ${writes} writes`);
}

/** Whether `workspace`'s line and every line above it exist (not removed, nor below a removed one). */
function reachesRoot(workspace: string): boolean {
	for (let at = workspace; at !== ""; ) {
		const line = engine.c.workspaces.get({ workspace: at });
		if (line === undefined) return false;
		at = line.parent;
	}
	return true;
}

/** Whether the party with key `key` still exists (a person's, a group's or a session's row is cached). */
function labelled(key: string): boolean {
	const { c } = engine;
	const id = key.slice(key.indexOf("/") + 1);
	if (key.startsWith("person/")) return c.persons.get({ person: id }) !== undefined;
	if (key.startsWith("group/")) return c.groups.get({ group: id }) !== undefined;
	return c.workspaces.get({ workspace: id }) !== undefined;
}
