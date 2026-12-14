// The pickers (`PickerList`, `AgentsPicker`; `picker.ts`, `access-rules.ts`' offering, the invite groups; target §10,
// §14): the persons and groups picker is a whole list, live (a presence change anywhere asks it again), filtered by the
// page's word rule. "people" offers a Manage people or Manage ticks holder the persons and groups present where they
// see people (a guest none); an owner every person and group (live as the flag is given or taken); a workspace's own
// groups for a put-in there, also put in nowhere; its check (`offers`, at a put-in's turn) is the same rule, read by
// key (present at the caller's topmost places, put in where they see people, or come down to one of their places below
// such a put-in), so a stale pick is refused there. The agents picker offers the session lines' agents a page at a time
// read now, newest first or by name from what is searched (only those the reader may name match a name), its reads
// counted, its orders the ordered cache indexes' own. A party's put-ins are read one at a time, the first that offers
// it ending the walk. A party the picker never offered (no such session's agents, person or group) is refused at its
// turn. After random commits a fresh search of every open picker equals a fresh `offeredTo` over the same caches.
// "inviteGroup" offers the groups managed at or above the workspace whose manager check the caller passes (an owner
// also `people`'s).

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it, type TestContext } from "node:test";
import {
	type Caller,
	type Ctx,
	compareNames,
	BACKGROUND_CONTEXT as context,
	type GroupId,
	type ManagedBy,
	matchesWords,
	type P4Principal,
	type Party,
	type PartyKey,
	type PickerRow,
	type Reference,
	type Role,
	type SessionId,
	type Source,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids, refused, within } from "@earendil-works/p4/v1/testing";
import type { Who } from "../../src/things/access-rules.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { managedByKey, partyKey, partyOf, sourceKey, thingItemKey } from "../../src/things/contract.ts";
import type { AgentsAfter } from "../../src/things/lists.ts";
import { AgentsPicker, PickerList } from "../../src/things/lists.ts";
import { ACTIVITY_ORDER, inviteGroupRows, NAME_ORDER, type PickCursor } from "../../src/things/picker.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { roleAt } from "../../src/things/role-at.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { TestArea, TestSession } from "./kinds.ts";
import { seeded } from "./seeded.ts";
import { type World, worldWithEngine } from "./world.ts";
import { probe } from "./world-probe.ts";

const BY: Source = { kind: "plugin", plugin: ids.plugin("test.maker") };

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
	store.makeWorkspace({ kind: TestArea.name, workspace: parent, name, input: {}, by: BY }, context);

/** A person put into each of `workspaces`: their principal, party and caller. */
async function person(name: string, ...workspaces: WorkspaceId[]) {
	const id = await store.createPerson({ name, madeBy: BY }, context);
	const party: Party = { kind: "person", person: id };
	for (const workspace of workspaces)
		await store.setRole({ workspace, party, role: "editor", source: BY, by: BY }, context);
	const principal: P4Principal = { kind: "person", person: id, name };
	const caller: Caller = { kind: "person", person: id };
	return { id, party, principal, caller };
}

/** Sets `party`'s row at `workspace` to `role` (Admin: Share, what the picker is for). */
const give = (workspace: WorkspaceId, party: Party, role: Role) =>
	store.setRole({ workspace, party, role, source: BY, by: BY }, context);

/** A picker as a page holds it: its rows now, every page loaded, and a search (answered once its rows are in). */
type Held = {
	readonly ref: Reference<typeof PickerList> | Reference<typeof AgentsPicker>;
	rows(): readonly PickerRow[];
	/** Whether more may follow (the agents' pages: a cursor to read on from; a whole list: never). */
	moreAfter(): boolean;
	all(): Promise<PickerRow[]>;
	search(query: string): Promise<void>;
};

/**
 * Runs `fn` as `principal` holding the picker of `workspace` (`purpose`, searched for `query`): a whole list followed,
 * filtered by the words searched and sorted by name as the page does (`matchesWords`, `compareNames`); for "agents"
 * the agents picker, its pages read by `agents` (each page read now, appended with a repeated key dropped, as the page
 * does).
 */
function picking(
	principal: P4Principal,
	{
		workspace,
		query = "",
		purpose = "people",
	}: { workspace: WorkspaceId; query?: string; purpose?: "people" | "agents" | "inviteGroup" },
	fn: (held: Held, ctx: Ctx<P4Principal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			if (purpose === "agents") {
				const ref = await ctx.get(AgentsPicker, { workspace }, { readyTimeout: 500 });
				let pages: { query: string; rows: PickerRow[]; next: AgentsAfter | null } = {
					query: "",
					rows: [],
					next: null,
				};
				const search = async (typed: string) => {
					const page = await ref.agents({ query: typed }, ctx);
					pages = { query: typed, rows: page.rows, next: page.next };
				};
				const all = async () => {
					while (pages.next !== null) {
						const page = await ref.agents({ query: pages.query, after: pages.next }, ctx);
						const shown = new Set(pages.rows.map(({ partyKey }) => partyKey));
						pages = {
							...pages,
							rows: [...pages.rows, ...page.rows.filter(({ partyKey }) => !shown.has(partyKey))],
							next: page.next,
						};
					}
					return [...pages.rows];
				};
				await search(query);
				await fn({ ref, rows: () => pages.rows, moreAfter: () => pages.next !== null, all, search }, ctx);
				return;
			}
			const ref = await ctx.get(PickerList, { workspace, purpose }, { readyTimeout: 500 });
			(await ref.list.watch(ctx)).start(async () => {});
			await until(ref.list, (list) => list !== undefined, within("the whole list", ctx));
			let typed = query;
			const rows = () => ref.list.value.rows.filter(({ name }) => matchesWords(name, typed)).sort(compareNames);
			const search = async (next: string) => {
				typed = next;
			};
			await fn({ ref, rows, moreAfter: () => false, all: async () => [...rows()], search }, ctx);
		},
		context,
		{ principal },
	);
}

/** The labels of `rows`, in their order (`""`: an unnamed agent). */
const labels = (rows: readonly PickerRow[]) => rows.map(({ name }) => name);

describe("whom the picker offers", () => {
	it("offers who is present where the caller is, by folded label, searched by word starts; its check agrees", async () => {
		const [family, club, other] = [await plain(pi, "Family"), await plain(pi, "Club"), await plain(pi, "Other")];
		const ann = await person("Ann", family, club);
		await person("leo", family);
		await person("Kim Ärger", club);
		const stranger = await person("Stranger", other);
		await give(family, ann.party, "admin");
		await picking(ann.principal, { workspace: family }, async (held) => {
			// The machine's owner ("Ann", after the machine's user) is offered everywhere: their Admin row at Pi.
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann", "Kim Ärger", "leo"]);
			// Each offered party may be given a role (Ann's own row left as it is: she stays the Admin).
			for (const { party } of held.rows()) {
				if (partyKey(party) === partyKey(ann.party)) continue;
				await store.setRole(
					{ workspace: family, party, role: "editor", source: BY, by: BY, caller: ann.caller },
					context,
				);
			}
		});
		await picking(ann.principal, { workspace: family, query: "ar" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Kim Ärger"]);
		});
		await refused(
			store.setRole(
				{ workspace: family, party: stranger.party, role: "editor", source: BY, by: BY, caller: ann.caller },
				context,
			),
			"invalid",
			"notOffered",
		);
	});

	it("offers the owner every person and group, live: a person made comes in its commit", async () => {
		const owner = await store.machineOwner({}, context);
		await person("Leo");
		await store.makeGroup({ name: "Kids", managedBy: { kind: "people" } }, context);
		const principal: P4Principal = { kind: "person", person: owner.person, name: owner.name };
		await picking(principal, { workspace: pi }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Kids", "Leo"]);
			await person("Bea");
			assert.deepEqual(labels(held.rows()), ["Ann", "Bea", "Kids", "Leo"]);
		});
	});

	it("offers a person made an owner every person, live, and only who is present once the flag is taken", async () => {
		const family = await plain(pi, "Family");
		const kim = await person("Kim");
		await give(family, kim.party, "admin");
		await person("Leo");
		await picking(kim.principal, { workspace: family }, async (held) => {
			assert.equal(labels(held.rows()).includes("Leo"), false, "Leo has no role where Kim sees people");
			await store.setOwner({ person: kim.id, owner: true }, context);
			assert.equal(labels(held.rows()).includes("Leo"), true, "an owner is offered every person");
			await store.setOwner({ person: kim.id, owner: false }, context);
			assert.equal(labels(held.rows()).includes("Leo"), false, "taken off: present ones only again");
		});
	});

	it("gives a role only to what the owner's list holds: no unknown agents, person or group", async () => {
		// Opus's case (ERNDL-1247): a put-in the owner's picker never offers is refused at its turn.
		const owner = (await store.machineOwner({}, context)).person;
		const caller = { kind: "person", person: owner } as const;
		const by = { kind: "person", person: owner } as const;
		for (const party of [
			{ kind: "agent", session: ids.session("no-such-session") },
			{ kind: "person", person: ids.person("no-such-person") },
			{ kind: "group", group: ids.group("no-such-group") },
		] as const) {
			await refused(
				store.setRole({ workspace: pi, party, role: "editor", source: by, by, caller }, context),
				"invalid",
				"notOffered",
			);
		}
	});

	it("offers a workspace's own groups for a role there, also with no role anywhere or made while open", async () => {
		// Otherwise a group of the workspace's own taken out could never be given a role again from the page.
		const team = await plain(pi, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", team);
		await give(deploy, ann.party, "admin");
		await give(team, ann.party, "admin");
		const guests = await store.makeGroup(
			{ name: "Guests", managedBy: { kind: "workspace", workspace: deploy } },
			context,
		);
		const party: Party = { kind: "group", group: guests };
		await picking(ann.principal, { workspace: deploy }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann", "Guests"]);
			// One made there while the picker is open: offered at the next search.
			await store.makeGroup({ name: "Helpers", managedBy: { kind: "workspace", workspace: deploy } }, context);
			await held.search("");
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann", "Guests", "Helpers"]);
		});
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann"]);
		});
		await refused(
			store.setRole({ workspace: team, party, role: "editor", source: BY, by: BY, caller: ann.caller }, context),
			"invalid",
			"notOffered",
		);
		await store.setRole(
			{ workspace: deploy, party, role: "editor", source: BY, by: BY, caller: ann.caller },
			context,
		);
	});

	// A party present where the caller sees people is present at one of the places the rule reads by key.
	it("offers by keyed reads a party come down from above, put in where the caller sees people, or come down below a private put-in to the caller's place", async () => {
		const team = await plain(pi, "Team");
		const hidden = await plain(team, "Hidden");
		await store.setPrivate({ workspace: hidden, private: true }, context);
		const below = await plain(hidden, "Below");
		const ann = await person("Ann", team, below);
		await give(team, ann.party, "admin");
		const above = await person("Above", pi);
		const there = await person("There", team);
		// Put in at a workspace Ann doesn't count in, come down to her place below it.
		const down = await person("Down", hidden);
		const elsewhere = await person("Elsewhere", await plain(pi, "Elsewhere"));
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Above", "Ann", "Ann", "Down", "There"]);
		});
		for (const { party } of [above, there, down])
			await store.setRole(
				{ workspace: team, party, role: "editor", source: BY, by: BY, caller: ann.caller },
				context,
			);
		await refused(
			store.setRole(
				{ workspace: team, party: elsewhere.party, role: "editor", source: BY, by: BY, caller: ann.caller },
				context,
			),
			"invalid",
			"notOffered",
		);
	});

	it("refuses at its put-in's turn a pick no longer offered, which leaves the live list in the same commit", async () => {
		const team = await plain(pi, "Team");
		const lab = await plain(pi, "Lab");
		const ann = await person("Ann", team, lab);
		await give(team, ann.party, "admin");
		const kim = await person("Kim", lab);
		await picking(ann.principal, { workspace: team }, async (held) => {
			assert.ok(labels(held.rows()).includes("Kim"));
			await store.unsetRole({ workspace: lab, party: kim.party }, context);
			assert.ok(!labels(held.rows()).includes("Kim"));
			// A page that still shows it (its frame not yet in) picks it: refused by the put-in.
			await refused(
				store.setRole(
					{ workspace: team, party: kim.party, role: "editor", source: BY, by: BY, caller: ann.caller },
					context,
				),
				"invalid",
				"notOffered",
			);
		});
	});
});

describe("the agents' picker", () => {
	/** A session of the test kind (its named agent put in at its make) made in `parent`, touched at `at`. */
	const session = async (parent: WorkspaceId, name: string, at: number) => {
		const id = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: parent, name, input: {}, by: BY },
			context,
		);
		await store.setFacts({ kind: TestSession.name, row: id, touchedAt: ids.epochMs(at) }, context);
		return id;
	};

	it("offers the sessions' agents a page at a time read now (`agents({ query, after })`), newest first or by name from what is searched, each next page from the last one's `next`", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		for (let i = 0; i < 60; i++) await session(team, `S${String(i).padStart(2, "0")}`, 1000 + i);
		await session(other, "Not here", 5000);
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			// The newest first; the session where Ann sees no people not among them.
			assert.deepEqual(labels(held.rows()).slice(0, 3), ["S59", "S58", "S57"]);
			assert.equal(held.rows().length, 50);
			assert.equal(held.moreAfter(), true);
			const all = await held.all();
			assert.deepEqual(
				labels(all),
				Array.from({ length: 60 }, (_, i) => `S${String(59 - i).padStart(2, "0")}`),
			);
			await held.search("s0");
			assert.deepEqual(labels(held.rows()), ["S00", "S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09"]);
			// A session renamed: found by its new name (its folded name written with it).
			const [first] = await held.all();
			assert.ok(first?.party.kind === "agent");
			await store.renameWorkspace({ workspace: first.party.session, name: "Zed" }, context);
			await held.search("ze");
			assert.deepEqual(labels(held.rows()), ["Zed"]);
		});
	});

	// Opus, round 7, nit 3: the walk finds its start and cursor in the ordered cache indexes by orders of its own.
	it("walks the session lines in its orders, the ordered cache indexes' own: ties of name and of activity by id", async () => {
		const team = await plain(pi, "Team");
		for (let i = 0; i < 12; i++) await session(team, i % 3 === 0 ? "Same" : `S${i % 5}`, i % 4);
		const inOrder = (lines: readonly PickCursor[], order: (a: PickCursor, b: PickCursor) => number) =>
			lines.slice(1).every((line, i) => order(lines[i]!, line) < 0);
		assert.ok(inOrder(engine.c.workspaces.ordered("byName").rows(TestSession.name), NAME_ORDER));
		assert.ok(inOrder(engine.c.workspaces.ordered("byActivity").rows(TestSession.name), ACTIVITY_ORDER));
	});

	// Astra, round 7, item 4: the walk by name read the session's own name, so an agent the reader may not name matched
	// by a name it never sees.
	it("matches a name searched only among the agents the reader may name; one offered unnamed only unsearched", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		await session(team, "Second", 2);
		const secret = await session(other, "Secret", 1);
		// Secret's agent put into Team: offered to Ann (present where she sees people), named only to those in Secret.
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session: sessionOf(secret) }, role: "editor", source: BY, by: BY },
			context,
		);
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			assert.deepEqual(
				held.rows().map(({ name, unnamed }) => [name, unnamed]),
				[
					["Second", false],
					["", true],
				],
			);
			await held.search("sec");
			assert.deepEqual(labels(held.rows()), ["Second"]);
			await held.search("secr");
			assert.deepEqual(labels(held.rows()), []);
		});
	});

	it("hands out a cursor naming no unnamed agent: newest first it carries the activity and the id only (Astra, round 8)", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		// Secret's agent, unnamed to Ann, ends the first page of 50; more follow.
		for (let i = 0; i < 49; i += 1) await session(team, `S${String(i).padStart(2, "0")}`, 100 + i);
		const secret = await session(other, "Secret", 50);
		await store.setRole(
			{ workspace: team, party: { kind: "agent", session: sessionOf(secret) }, role: "editor", source: BY, by: BY },
			context,
		);
		for (let i = 0; i < 5; i += 1) await session(team, `T${i}`, 10 + i);
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held, ctx) => {
			const agents = held.ref as Reference<typeof AgentsPicker>;
			const page = await agents.agents({ query: "" }, ctx);
			assert.deepEqual([page.rows.length, page.rows.at(-1)?.unnamed], [50, true]);
			assert.deepEqual(page.next, { workspace: secret, sort: "", touchedAt: ids.epochMs(50) });
			const rest = await agents.agents({ query: "", after: page.next! }, ctx);
			assert.deepEqual(labels(rest.rows), ["T4", "T3", "T2", "T1", "T0"]);
		});
	});

	it("reads a page's session lines, about two per offered line where every other is offered, and none where none match", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		for (let i = 0; i < 120; i++) await session(i % 2 === 0 ? team : other, `S${i}`, i);
		const reads = () => w.count(thingsPlugin.id("picker-reads"));
		const before = reads();
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			// A page read now among the 120 newest first, every other one offered: about 100 lines read, a cursor to go
			// on.
			assert.deepEqual([held.rows().length, held.moreAfter()], [50, true]);
			assert.ok(reads() - before <= 101, `${reads() - before}`);
			const searched = reads();
			await held.search("nothing like it");
			assert.deepEqual([held.rows().length, reads() - searched], [0, 0]);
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
		await give(team, bob.party, "admin");
		await give(team, ann.party, "admin");
		let offeredToAnn: readonly string[] = [];
		await picking(ann.principal, { workspace: team }, async (held) => {
			offeredToAnn = labels(held.rows());
		});
		await picking(bob.principal, { workspace: team }, async (held) => {
			assert.deepEqual(labels(held.rows()), offeredToAnn);
			await give(team, bob.party, "editor");
			await until(held.ref.state, (state) => state.kind === "failed", within("denied", context));
		});
	});
});

describe("what a people offer costs", () => {
	it("reads each person and group once and computes no session's entries, however many sessions its caller is in", async (t: TestContext) => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		const members = new Set<string>();
		for (let i = 0; i < 8; i++) members.add(partyKey((await person(`P${i}`, team)).party));
		const samples: { readonly reads: number; readonly computes: number }[] = [];
		let made = 0;
		for (const n of [20, 40]) {
			for (; made < n; made++) {
				const at = await plain(team, `S${made}`);
				await store.setRole({ workspace: at, party: ann.party, role: "editor", source: BY, by: BY }, context);
			}
			const [reads, computes] = [
				w.count(thingsPlugin.id("picker-reads")),
				w.count(thingsPlugin.id("world-computes")),
			];
			await picking(ann.principal, { workspace: team }, async (held) => {
				// The owner too (their Admin row at Pi).
				assert.equal(held.rows().length, 10);
			});
			samples.push({
				reads: w.count(thingsPlugin.id("picker-reads")) - reads,
				computes: w.count(thingsPlugin.id("world-computes")) - computes,
			});
		}
		// A party present at the caller's topmost place is offered there: none of its put-ins is read (the owner, put
		// in nowhere Ann is, is read: none counted here).
		const byParty = engine.c.roles.index("byParty");
		const get = byParty.get.bind(byParty);
		let partyRows = 0;
		t.mock.method(byParty, "get", (key: PartyKey) => {
			if (members.has(key)) partyRows++;
			return get(key);
		});
		await picking(ann.principal, { workspace: team }, async () => {});
		assert.equal(partyRows, 0);
		// The owner, Ann and the eight, and no group: ten persons read, whatever the sessions; no session's entries.
		assert.deepEqual(
			samples.map(({ reads }) => reads),
			[10, 10],
		);
		assert.ok(
			samples.every(({ computes }) => computes <= 2),
			JSON.stringify(samples),
		);
	});
});

describe("what a people search costs where parties are put in many times", () => {
	// Astra, round 7, item 6: at the proof's team of 50 a person's search read 52,396 workspace lines (every put-in of
	// every party resolved before the first was asked), 2,224 when read one at a time.
	it("reads a party's put-ins one at a time, stopping at the first that offers it: the same reads at 25 and 100 each", async (t: TestContext) => {
		const coding = await plain(pi, "Coding");
		const leo = await person("Leo", coding);
		await give(coding, leo.party, "admin");
		const others = [];
		for (let i = 0; i < 4; i++) others.push(await person(`P${i}`));
		const get = engine.c.workspaces.get.bind(engine.c.workspaces);
		let read = 0;
		t.mock.method(engine.c.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			read++;
			return get(key);
		});
		const samples: number[] = [];
		let made = 0;
		for (const n of [25, 100]) {
			// Each of the four put into every session below Coding, never into Coding: offered where Leo sees people.
			for (; made < n; made++) {
				const at = await plain(coding, `S${made}`);
				for (const other of others)
					await store.setRole({ workspace: at, party: other.party, role: "editor", source: BY, by: BY }, context);
			}
			await picking(leo.principal, { workspace: coding }, async (held) => {
				read = 0;
				await held.search("p");
				assert.deepEqual(labels(held.rows()), ["P0", "P1", "P2", "P3"]);
				samples.push(read);
			});
		}
		// All at once, 100 put-ins each: about 4 * 100 more reads at the second size than the first.
		assert.equal(samples[1], samples[0], `${samples}`);
	});
});

describe("the groups an invite may join", () => {
	it("offers those managed at or above where the caller passes the manager check, an owner also people's, live", async () => {
		const org = await plain(pi, "Org");
		const team = await plain(org, "Team");
		const deploy = await plain(team, "Deploy");
		const ann = await person("Ann", org);
		await give(team, ann.party, "admin");
		await give(deploy, ann.party, "admin");
		const group = (name: string, managedBy: ManagedBy) => store.makeGroup({ name, managedBy }, context);
		await group("of org", { kind: "workspace", workspace: org });
		await group("of team", { kind: "workspace", workspace: team });
		await group("of deploy", { kind: "workspace", workspace: deploy });
		await group("of people", { kind: "people" });
		await group("of a provider", { kind: "provider", name: "radius" });
		await picking(ann.principal, { workspace: deploy, purpose: "inviteGroup" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["of deploy", "of team"]);
			await group("of team too", { kind: "workspace", workspace: team });
			await held.search("");
			assert.deepEqual(labels(held.rows()), ["of deploy", "of team", "of team too"]);
			await give(team, ann.party, "editor");
			await held.search("");
			assert.deepEqual(labels(held.rows()), ["of deploy"]);
		});
		const owner = await store.machineOwner({}, context);
		const principal: P4Principal = { kind: "person", person: owner.person, name: owner.name };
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
		// The owner holding something (as the picker's list holds them while it is open): their roles are memoized.
		const held = (await engine.attach(pi, owner, { advance() {}, end() {} }))!;
		t.after(() => held.detach());
		const get = engine.c.workspaces.get.bind(engine.c.workspaces);
		let read = 0;
		t.mock.method(engine.c.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			read++;
			return get(key);
		});
		const samples: number[] = [];
		for (const depth of [8, 16, 32]) {
			read = 0;
			inviteGroupRows(reads, places[depth - 1]!, owner);
			samples.push(read);
		}
		// Astra, round 5: 44, 152 and 561 reads (each manager check walked the path above it again).
		assert.ok(samples[2]! <= 2.2 * samples[1]! && samples[1]! <= 2.2 * samples[0]!, `${samples}`);
	});
});

describe("the picker's offer against a fresh one", () => {
	for (const seed of [1, 2, 3, 4]) {
		it(`equals a fresh offeredTo at a search after every random commit, seed ${seed}`, (t) =>
			randomRun(t, seed, 120));
	}
});

/**
 * What `caller` is offered now, computed fresh over the World's caches (the oracle): an owner every person and group;
 * anyone else each party (a person, a group, a session's agents) with a role of its own (who wins over its own rows
 * alone) in a workspace where the caller has a role.
 */
function offeredTo(caller: Caller): ReadonlySet<PartyKey> {
	const { rules, c } = engine;
	const who: Who = rules.who(caller);
	const offered = new Set<PartyKey>();
	if (who.entries?.owner === true) {
		for (const { person } of c.persons.rows()) offered.add(partyKey({ kind: "person", person }));
		for (const { group } of c.groups.rows()) offered.add(partyKey({ kind: "group", group }));
		return offered;
	}
	const named = new Set<PartyKey>();
	for (const { partyKey: key } of c.roles.rows()) named.add(key);
	const root = c.workspaces.get({ workspace: pi })!;
	for (const { workspace } of c.workspaces.index("under").get(root.pathText).values()) {
		if (rules.roleAt(who, workspace).role === "none") continue;
		const walk = rules.walkOf(workspace)!;
		for (const key of named) {
			const alone = roleAt({ own: key, groups: [] }, walk, (at, party) =>
				c.roles.get({ at: at as WorkspaceId, partyKey: party as PartyKey }),
			);
			if (alone.role !== "none") offered.add(key);
		}
	}
	return offered;
}

/** The groups `workspace` manages (a put-in there offers them). */
function ownGroups(workspace: WorkspaceId): PartyKey[] {
	const key = managedByKey({ kind: "workspace", workspace });
	return [...engine.c.groups.index("ofManager").get(key).values()].map(({ group }) =>
		partyKey({ kind: "group", group }),
	);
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
	const groups: GroupId[] = [];
	for (let i = 0; i < 3; i++) {
		const managedBy: ManagedBy = i === 0 ? { kind: "people" } : { kind: "workspace", workspace: workspaces[i]! };
		groups.push(await store.makeGroup({ name: `g${i}`, managedBy }, context));
	}
	const callers = persons.slice(0, 3).map((p, i) => ({ ...p, at: workspaces[i + 1]! }));
	for (const { party, at } of callers) {
		await store.setRole(
			{
				workspace: at,
				party,
				role: "editor",
				source: { kind: "plugin", plugin: ids.plugin("anchor") },
				by: { kind: "plugin", plugin: ids.plugin("anchor") },
			},
			context,
		);
		await give(at, party, "admin");
	}
	// Sessions of the test kind (their named agent put in at their make), beside the workspaces.
	const sessions: SessionId[] = [];
	for (let i = 0; i < 4; i++) {
		sessions.push(
			sessionOf(
				await store.makeWorkspace(
					{ kind: TestSession.name, workspace: pick(workspaces), name: `s${i}`, input: {}, by: BY },
					context,
				),
			),
		);
	}
	const parties = (): Party[] => [
		...persons.map(({ party }) => party),
		...groups.map((group): Party => ({ kind: "group", group })),
		...[...workspaces.slice(1), ...sessions].map(
			(session): Party => ({ kind: "agent", session: sessionOf(session) }),
		),
	];
	const write = async () => {
		const roll = random();
		const at = pick(workspaces);
		if (roll < 0.35) {
			const role = pick(["viewer", "editor", "admin"] as const);
			const party = pick(parties());
			// A caller stays an Admin where they manage (their picker stays theirs).
			if (callers.some((caller) => caller.at === at && partyKey(caller.party) === partyKey(party))) return;
			return store.setRole({ workspace: at, party, role, source: BY, by: BY }, context);
		}
		if (roll < 0.55) {
			const party = pick(parties());
			// A caller stays put in where they manage (their picker stays theirs).
			if (callers.some((caller) => caller.at === at && partyKey(caller.party) === partyKey(party))) return;
			return store.unsetRole({ workspace: at, party }, context);
		}
		if (roll < 0.7) {
			// A None row (a party out there and below), unless it is a caller at their own place.
			const party = pick(parties());
			if (callers.some((caller) => caller.at === at && partyKey(caller.party) === partyKey(party))) return;
			return store.setRole({ workspace: at, party, role: "none", source: BY, by: BY }, context);
		}
		if (roll < 0.78) return store.setPrivate({ workspace: at, private: random() < 0.5 }, context);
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
		sessions.splice(0, sessions.length, ...sessions.filter(reachesRoot));
	};
	const check = async (
		held: readonly { caller: Caller; at: WorkspaceId; picker: Held; agents: Held }[],
		step: number,
	) => {
		for (const { caller, at, picker, agents } of held) {
			const expected = new Set([...offeredTo(caller), ...ownGroups(at)]);
			// A party no longer there has no row (its label is gone): compared among the parties that exist.
			const want = [...expected].filter(labelled).sort();
			await picker.search("");
			await agents.search("");
			const people = (await picker.all()).map(({ partyKey }) => partyKey);
			const agentKeys = (await agents.all()).map(({ partyKey }) => partyKey);
			const offered = [...people, ...agentKeys].sort();
			const of = `seed ${seed}, step ${step}, ${caller.kind === "person" ? caller.person : ""}`;
			// The agents' picker offers the session lines' agents (the test kind's); the people's the rest.
			assert.deepEqual(
				offered,
				want.filter((key) => !key.startsWith("agent/") || isSession(key)),
				of,
			);
		}
	};
	const held: { caller: Caller; at: WorkspaceId; picker: Held; agents: Held }[] = [];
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
			await picking(principal, { workspace: at, purpose: "agents" }, async (agents) => {
				held.push({ caller, at, picker, agents });
				await open(index + 1);
			});
		});
	};
	await open(0);
	t.diagnostic(`seed ${seed}: ${workspaces.length} workspaces, ${writes} writes`);
}

/** Whether agent party `key`'s workspace is a session line (of the test session kind). */
function isSession(key: PartyKey): boolean {
	const party = partyOf(key);
	return party.kind === "agent" && engine.c.workspaces.get({ workspace: party.session })?.kind === TestSession.name;
}

/** Whether `workspace`'s line and every line above it exist (not removed, nor below a removed one). */
function reachesRoot(workspace: WorkspaceId): boolean {
	for (let at = workspace; at !== ""; ) {
		const line = engine.c.workspaces.get({ workspace: at });
		if (line === undefined) return false;
		at = line.parent;
	}
	return true;
}

/** Whether the party with key `key` still exists (a person's, a group's or a session's row is cached). */
function labelled(key: PartyKey): boolean {
	const { c } = engine;
	const party = partyOf(key);
	switch (party.kind) {
		case "person":
			return c.persons.get({ person: party.person }) !== undefined;
		case "group":
			return c.groups.get({ group: party.group }) !== undefined;
		case "agent":
			return c.workspaces.get({ workspace: party.session }) !== undefined;
		default:
			return false;
	}
}

describe("what asks a whole picker again", () => {
	// Astra 5, round 1 (a sibling workspace) and Astra 1, round 2 (the picker's own): a thing's switch, which decides
	// nobody's presence, re-read every open picker.
	it("asks no people picker again for a thing-only switch in a sibling workspace or its own", async (t) => {
		const by = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
		const owner = {
			person: ids.person("ann"),
			name: "Ann",
			owner: 1,
			madeBy: by,
			madeByKey: sourceKey({ kind: "plugin", plugin: ids.plugin("test.maker") }),
		} as const;
		const { world, put, write, tables, count } = await probe(t);
		await write((tx) => {
			put.line(tx, ids.workspace("pi"));
			put.line(tx, ids.workspace("a"), ids.workspace("pi"));
			put.line(tx, ids.workspace("b"), ids.workspace("pi"));
			put.board(tx, ids.thing("board"), ids.workspace("pi"));
			for (let i = 0; i < 50; i++) tx.put(tables.persons, { ...owner, person: ids.person(`p${i}`), owner: 0 });
			tx.put(tables.persons, owner);
		});
		const quiet = { advance() {}, end() {} };
		const asker = { kind: "person", person: ids.person("ann") } as const;
		const held = (await world.attachList(
			{ list: "picker", workspace: ids.workspace("a"), purpose: "people", asker },
			quiet,
		))!;
		assert.equal(held.value.length, 51);
		for (const workspace of ["b", "a"]) {
			const before = count(thingsPlugin.id("picker-reads"));
			await write((tx) =>
				tx.put(tables.switches, {
					workspace: ids.workspace(workspace),
					itemKey: thingItemKey(ids.thing("board")),
					item: { kind: "thing", thing: ids.thing("board") },
					shown: false,
				}),
			);
			assert.equal(count(thingsPlugin.id("picker-reads")) - before, 0, workspace);
		}
		held.detach();
	});
});
