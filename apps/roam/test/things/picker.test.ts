// The pickers (`PickerList`, `AgentsPicker`; `picker.ts`, `access-rules.ts`' offering, the invite groups; target §10,
// §14): the persons and groups picker is a whole list, live (a presence change anywhere asks it again), filtered by the
// page's word rule. "people" offers a Manage people or Manage ticks holder the persons and groups present where they
// see people (a guest none); an owner every person and group (live as the flag is given or taken); a workspace's own
// groups for a put-in there, also put in nowhere; its check (`offers`, at a put-in's turn) is the same rule, read by
// key (present at the caller's topmost places, put in where they see people, or come down to one of their places below
// such a put-in), so a stale pick is refused there. The agents picker pages the World's live view of the agents offered
// (found from the agents' rows on the caller's places' paths and below, never every session: its reads counted), newest
// first or by name from what is searched (only those the reader may name match a name). A party's put-ins are read one
// at a time, the first that offers it ending the walk. A party the picker never offered (no such session's agents,
// person or group) is refused at its turn; a group a workspace manages is offered only at or below it. After random
// commits a fresh search of every open picker equals a fresh `offeredTo` over the same caches. "inviteGroup" offers the groups managed at or above the workspace whose manager
// check the caller passes (an owner also `people`'s).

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
	NO_TIME,
	type Party,
	type PartyKey,
	type PickerRow,
	type PiRoamPrincipal,
	type Reference,
	type Role,
	type SessionId,
	type Source,
	sessionOf,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { ids, refused, within } from "@earendil-works/pi-roam/v1/testing";
import type { Who } from "../../src/things/access-rules.ts";
import { ThingsStore } from "../../src/things/contract.server.ts";
import { managedByKey, NO_WORKSPACE, partyKey, partyOf, sourceKey, thingItemKey } from "../../src/things/contract.ts";
import type { AgentPickRow } from "../../src/things/lists.ts";
import { AgentsPicker, PickerList } from "../../src/things/lists.ts";
import { inviteGroupRows } from "../../src/things/picker.ts";
import { thingsPlugin } from "../../src/things/plugin.ts";
import { roleAt } from "../../src/things/role-at.ts";
import { usableAt } from "../../src/things/role-rows.ts";
import { NO_PARENT } from "../../src/things/tables.ts";
import type { World as Engine } from "../../src/things/world.ts";
import { collected } from "../until.ts";
import { Board, TestArea, TestSession } from "./kinds.ts";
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
	const principal: PiRoamPrincipal = { kind: "person", person: id, name };
	const caller: Caller = { kind: "person", person: id };
	return { id, party, principal, caller };
}

/** Sets `party`'s row at `workspace` to `role` (Admin: Share, what the picker is for). */
const give = (workspace: WorkspaceId, party: Party, role: Role) =>
	store.setRole({ workspace, party, role, source: BY, by: BY }, context);

/** A picker as a page holds it: its rows now, every page loaded, and a search (answered once its rows are in). */
type Held = {
	readonly ref: Reference<typeof PickerList> | Reference<typeof AgentsPicker>;
	rows(): readonly (PickerRow | AgentPickRow)[];
	/** Whether more may follow (the agents' paged window: rows past its end; a whole list: never). */
	moreAfter(): boolean;
	all(): Promise<(PickerRow | AgentPickRow)[]>;
	search(query: string): Promise<void>;
};

/**
 * Runs `fn` as `principal` holding the picker of `workspace` (`purpose`, searched for `query`): a whole list followed,
 * filtered by the words searched and sorted by name as the page does (`matchesWords`, `compareNames`); for "agents"
 * the agents picker, its list followed, each query sent by `search` (a new window from its first page), its later
 * pages loaded by `more`.
 */
function picking(
	principal: PiRoamPrincipal,
	{
		workspace,
		query = "",
		purpose = "people",
		parent = NO_WORKSPACE,
	}: { workspace: WorkspaceId; query?: string; purpose?: "people" | "agents" | "inviteGroup"; parent?: WorkspaceId },
	fn: (held: Held, ctx: Ctx<PiRoamPrincipal>) => Promise<void>,
): Promise<void> {
	return w.host.root(
		async (ctx) => {
			if (purpose === "agents") {
				const ref = await ctx.get(AgentsPicker, { workspace, screen: "test", parent });
				(await ref.list.watch(ctx)).start(async () => {});
				await until(ref.list, (list) => list !== undefined, within("the agents' first page", ctx));
				// The query is the view's input: a new one starts the window again with its first page (each case's next
				// query shows other rows); the same one changes nothing (the view is live).
				let current = "";
				const search = async (typed: string) => {
					if (typed === current) return;
					current = typed;
					const before = ref.list.value;
					await ref.search({ query: typed }, ctx);
					await until(ref.list, (list) => list !== before, within(`the agents for "${typed}"`, ctx));
				};
				const all = async () => {
					while (ref.list.value.moreAfter) await ref.more(ctx);
					return [...ref.list.value.rows];
				};
				if (query !== "") await search(query);
				await fn(
					{ ref, rows: () => ref.list.value.rows, moreAfter: () => ref.list.value.moreAfter, all, search },
					ctx,
				);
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
const labels = (rows: readonly (PickerRow | AgentPickRow)[]) => rows.map(({ name }) => name);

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
		const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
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

	it("offers a workspace's group only at or below it, though the caller meets it with a role elsewhere", async () => {
		// The role row a pick writes would be refused there (`groupOutsideSubtree`): a page offers nothing it refuses.
		const a = await plain(pi, "A");
		const b = await plain(pi, "B");
		const ann = await person("Ann", a, b);
		await give(a, ann.party, "admin");
		await give(b, ann.party, "admin");
		const crew = await store.makeGroup({ name: "Crew", managedBy: { kind: "workspace", workspace: a } }, context);
		await give(a, { kind: "group", group: crew }, "viewer");
		await picking(ann.principal, { workspace: a }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann", "Crew"], "Crew offered at A, which manages it");
		});
		await picking(ann.principal, { workspace: b }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Ann", "Ann"], "Crew not offered at B");
		});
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

	it("pages the sessions' agents newest first or by name from what is searched (`search`), each next page at `more`", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		for (let i = 0; i < 60; i++) await session(team, `S${String(i).padStart(2, "0")}`, 1000 + i);
		await session(other, "Not here", 5000);
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			// The newest first; the session where Ann sees no people not among them.
			assert.deepEqual(labels(held.rows()).slice(0, 3), ["S59", "S58", "S57"], "the newest first");
			assert.equal(held.rows().length, 50);
			assert.equal(held.moreAfter(), true);
			const all = await held.all();
			assert.deepEqual(
				labels(all),
				Array.from({ length: 60 }, (_, i) => `S${String(59 - i).padStart(2, "0")}`),
			);
			await held.search("s0");
			assert.deepEqual(
				labels(held.rows()),
				["S00", "S01", "S02", "S03", "S04", "S05", "S06", "S07", "S08", "S09"],
				"the names starting with s0",
			);
		});
	});

	// Page audit round 2 (base-things M1): a method's page never changed while the picker was open.
	it("keeps the view live: a session renamed into the query, one made, one active moves up newest first", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		const first = await session(team, "Alpha", 1);
		await session(team, "Beta", 2);
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held, ctx) => {
			assert.deepEqual(labels(held.rows()), ["Beta", "Alpha"]);
			await store.setFacts({ kind: TestSession.name, row: first, touchedAt: ids.epochMs(3) }, context);
			await until(held.ref.list, () => labels(held.rows()).join() === "Alpha,Beta", within("Alpha active", ctx));
			await session(team, "Gamma", 4);
			await until(held.ref.list, () => labels(held.rows())[0] === "Gamma", within("Gamma made", ctx));
			await held.search("ze");
			assert.deepEqual(labels(held.rows()), []);
			await store.renameWorkspace({ workspace: first, name: "Zed" }, context);
			await until(held.ref.list, () => labels(held.rows()).join() === "Zed", within("Zed found by ze", ctx));
		});
	});

	// Coordinator, piece 7: the offer stays complete without walking every session: an agent put in where the caller is,
	// its session out of the caller's reach; one with a row above the caller's place, coming down to it.
	it("lists an agent whose session is out of reach but who has a row here, and one with a row above", async () => {
		const p = await plain(pi, "P");
		const q = await plain(pi, "Q");
		const kim = await person("Kim", p);
		await give(p, kim.party, "admin");
		const s = await session(q, "S", 1);
		const high = await session(q, "High", 2);
		await session(q, "Elsewhere", 3);
		await give(p, { kind: "agent", session: sessionOf(s) }, "viewer");
		await give(pi, { kind: "agent", session: sessionOf(high) }, "viewer");
		await picking(kim.principal, { workspace: p, purpose: "agents" }, async (held) => {
			assert.deepEqual(
				held
					.rows()
					.map(({ partyKey: key }) => key)
					.sort(),
				[
					partyKey({ kind: "agent", session: sessionOf(high) }),
					partyKey({ kind: "agent", session: sessionOf(s) }),
				].sort(),
				"S's agents through their row in P, High's from Global; Elsewhere's not",
			);
		});
	});

	// Astra, ERNDL-1551 step 2: an elevation is an Admin row there; the picker read role rows only.
	it("lists an agent elevated at a Private place, as that place's Admin sees it", async () => {
		const p = await plain(pi, "P");
		const q = await plain(pi, "Q");
		const kim = await person("Kim", p);
		await give(p, kim.party, "admin");
		const c = await plain(p, "C");
		await store.setPrivate({ workspace: c, private: true }, context);
		const s = await session(q, "S", 1);
		const agents = { kind: "agent", session: sessionOf(s) } as const;
		await store.elevate({ workspace: c, party: agents, until: NO_TIME, by: BY }, context);
		await picking(kim.principal, { workspace: c, purpose: "agents" }, async (held) => {
			assert.deepEqual(
				held.rows().map(({ partyKey: key }) => key),
				[partyKey(agents)],
				"S's agents through their elevation at C",
			);
		});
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
			const visible = held.rows() as readonly AgentPickRow[];
			assert.ok(visible[0]?.madeAt !== undefined, "a named agent carries the session's creation time");
			assert.equal(visible[0]?.place?.workspace, team);
			assert.equal(visible[1]?.madeAt, undefined, "an unnamed agent does not expose its session creation time");
			assert.equal(visible[1]?.place, undefined, "an unnamed agent does not expose its workspace");
			await held.search("sec");
			assert.deepEqual(labels(held.rows()), ["Second"], "an unnamed agent matches no name");
			await held.search("secr");
			assert.deepEqual(labels(held.rows()), [], "an unnamed agent matches no name");
		});
		await picking(ann.principal, { workspace: team, purpose: "agents", parent: other }, async (held) => {
			assert.deepEqual(labels(held.rows()), [], "only the selected workspace’s sessions (and no unnamed agent)");
		});
		await picking(ann.principal, { workspace: team, purpose: "agents", query: "tea" }, async (held) => {
			assert.deepEqual(labels(held.rows()), ["Second"], "global search can match the session's workspace");
		});
	});

	// M2b recheck (Astra should 1): a session's activity patched every agents picker, by name ones too, its offer walked
	// again each time.
	it("moves an agent for its session's activity only in the pickers newest first showing it, walking for no offer", async () => {
		const p = await plain(pi, "P");
		const q = await plain(pi, "Q");
		const kim = await person("Kim");
		await give(p, kim.party, "admin");
		const hello = await session(p, "Hello", 1);
		const beta = await session(p, "Beta", 2);
		const other = await session(q, "Other", 3);
		const counts = () => [w.count(thingsPlugin.id("world-patches")), w.count(thingsPlugin.id("world-role-walks"))];
		await picking(kim.principal, { workspace: p, purpose: "agents", query: "hello" }, async (held) => {
			const before = counts();
			for (const [row, at] of [
				[other, 30],
				[beta, 31],
				[hello, 32],
			] as const)
				await store.setFacts({ kind: TestSession.name, row, touchedAt: ids.epochMs(at) }, context);
			assert.deepEqual(labels(held.rows()), ["Hello"]);
			assert.deepEqual(counts(), before, "by name nothing moves: Other not shown, Beta not matching, Hello by name");
		});
		await picking(kim.principal, { workspace: p, purpose: "agents" }, async (held, ctx) => {
			assert.deepEqual(labels(held.rows()), ["Hello", "Beta"]);
			const [patches, walks] = counts();
			await store.setFacts({ kind: TestSession.name, row: other, touchedAt: ids.epochMs(40) }, context);
			assert.deepEqual(counts(), [patches, walks], "Other is shown nowhere");
			await store.setFacts({ kind: TestSession.name, row: beta, touchedAt: ids.epochMs(50) }, context);
			await until(held.ref.list, () => labels(held.rows()).join() === "Beta,Hello", within("Beta active", ctx));
			await store.setFacts({ kind: TestSession.name, row: hello, touchedAt: ids.epochMs(60) }, context);
			await until(held.ref.list, () => labels(held.rows()).join() === "Hello,Beta", within("Hello active", ctx));
			assert.deepEqual(counts(), [patches + 2, walks], "Beta's row, then Hello's, with no offer walked again");
		});
	});

	it("reads only the agents' rows on the caller's places' paths and below: never a session out of their reach", async () => {
		const team = await plain(pi, "Team");
		const other = await plain(pi, "Other");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		for (let i = 0; i < 120; i++) await session(i % 2 === 0 ? team : other, `S${i}`, i);
		const reads = () => w.count(thingsPlugin.id("picker-reads"));
		const before = reads();
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			assert.deepEqual([held.rows().length, held.moreAfter()], [50, true]);
			// Team's 60 sessions' agents (their rows at their sessions), none of Other's 60.
			assert.equal(reads() - before, 60);
		});
	});

	it("counts each agent's session line once, however many of its rows are on the caller's paths", async () => {
		const team = await plain(pi, "Team");
		const ann = await person("Ann", team);
		await give(team, ann.party, "admin");
		for (let i = 0; i < 10; i++) {
			const at = await session(team, `S${i}`, i);
			// A second row of the agent's on Ann's path: at Team.
			await give(team, { kind: "agent", session: sessionOf(at) }, "viewer");
		}
		const reads = () => w.count(thingsPlugin.id("picker-reads"));
		const before = reads();
		await picking(ann.principal, { workspace: team, purpose: "agents" }, async (held) => {
			assert.equal(held.rows().length, 10);
			assert.equal(reads() - before, 10, "one session line each");
		});
	});
});

describe("what an agents offer costs", () => {
	// M2b recheck (Astra must 4): each agent was checked at every topmost place of the caller's first (a walk each), so
	// an Admin of N projects paid about N² walks to open the picker, and again for each query.
	it("walks in proportion to the caller's places and the agents, to open and for a query: 16, 32 and 64 projects", async () => {
		const kim = await person("Kim");
		const walks = () => w.count(thingsPlugin.id("world-role-walks"));
		const reads = () => w.count(thingsPlugin.id("picker-reads"));
		const samples: { readonly n: number; readonly open: number; readonly query: number; readonly reads: number }[] =
			[];
		let first: WorkspaceId | undefined;
		for (let n = 1; n <= 64; n++) {
			const project = await plain(pi, `Project${n}`);
			first ??= project;
			await give(project, kim.party, "admin");
			await store.makeWorkspace(
				{ kind: TestSession.name, workspace: project, name: `Session${n}`, input: {}, by: BY },
				context,
			);
			if (n !== 16 && n !== 32 && n !== 64) continue;
			const [walked, read] = [walks(), reads()];
			await picking(kim.principal, { workspace: first, purpose: "agents" }, async (held) => {
				assert.equal((await held.all()).length, n);
				const open = walks() - walked;
				const queried = walks();
				await held.search("session");
				assert.equal((await held.all()).length, n);
				samples.push({ n, open, query: walks() - queried, reads: reads() - read });
			});
		}
		// Each project adds the same work: its row of Kim's, its session's agents (once to open, once for the query).
		const [a, b, c] = samples as [(typeof samples)[0], (typeof samples)[0], (typeof samples)[0]];
		const step = (key: "open" | "query" | "reads") => [(b[key] - a[key]) / 16, (c[key] - b[key]) / 32];
		for (const key of ["open", "query", "reads"] as const) {
			const [low, high] = step(key);
			assert.equal(high, low, `${key} per project, at 32 and at 64: ${JSON.stringify(samples)}`);
		}
	});

	// M2b recheck (Astra must 5): the agents' cursor walk went with piece 7, but its two kind-wide orders of every
	// session stayed in the caches: a session made active moved every session of its kind in them, no picker open.
	it("keeps no order of every session of a kind: a session made active moves only within its own place", async () => {
		const sessions: WorkspaceId[] = [];
		const projects: WorkspaceId[] = [];
		for (let i = 0; i < 8; i++) {
			const project = await plain(pi, `Project${i}`);
			projects.push(project);
			const session = await store.makeWorkspace(
				{ kind: TestSession.name, workspace: project, name: `Session${i}`, input: {}, by: BY },
				context,
			);
			sessions.push(session);
			await store.setFacts({ kind: TestSession.name, row: session, touchedAt: ids.epochMs(i + 1) }, context);
		}
		const recent = engine.c.workspaces.ordered("recent");
		const orders = () => projects.map((project) => recent.rows(project).map(({ workspace }) => workspace));
		const before = orders();
		await store.setFacts({ kind: TestSession.name, row: sessions[0]!, touchedAt: ids.epochMs(1000) }, context);
		assert.deepEqual(orders(), before, "each place's sessions newest first, one each");
		// Asked by name at run time: the caches' type names only the orders declared.
		for (const name of ["byActivity", "byName"])
			assert.throws(
				() => engine.c.workspaces.ordered(name as "recent"),
				/no ordered index/,
				`${name}: a kind's sessions in order`,
			);
	});

	// M2b recheck 2 (Astra must 1): Kim is Admin of N projects under a Private place; N sessions elsewhere have a row at
	// Team, above it, which reaches none of them. Each agent was checked at every project (a walk each): N² walks to
	// find no one.
	it("walks in proportion behind a Private place too, to open and for a query: 16, 32 and 64 projects", async () => {
		const kim = await person("Kim");
		const team = await plain(pi, "Team");
		const closed = await plain(team, "Private");
		const elsewhere = await plain(pi, "Elsewhere");
		await store.setPrivate({ workspace: closed, private: true }, context);
		const walks = () => w.count(thingsPlugin.id("world-role-walks"));
		const reads = () => w.count(thingsPlugin.id("picker-reads"));
		const samples: { readonly n: number; readonly open: number; readonly query: number; readonly reads: number }[] =
			[];
		let first: WorkspaceId | undefined;
		for (let n = 1; n <= 64; n++) {
			const project = await plain(closed, `Project${n}`);
			first ??= project;
			await give(project, kim.party, "admin");
			const at = await store.makeWorkspace(
				{ kind: TestSession.name, workspace: elsewhere, name: `Session${n}`, input: {}, by: BY },
				context,
			);
			await give(team, { kind: "agent", session: sessionOf(at) }, "viewer");
			if (n !== 16 && n !== 32 && n !== 64) continue;
			const [walked, read] = [walks(), reads()];
			await picking(kim.principal, { workspace: first, purpose: "agents" }, async (held) => {
				assert.deepEqual(await held.all(), [], "no session's agents reach past Private");
				const open = walks() - walked;
				const queried = walks();
				// A search leaving the window empty tells nothing: the query's list attached directly.
				const list = await engine.attachList(
					{ list: "agents", workspace: first!, asker: kim.caller, query: "session" },
					{ advance() {}, end() {} },
				);
				try {
					assert.deepEqual(list?.value, []);
				} finally {
					list?.detach();
				}
				samples.push({ n, open, query: walks() - queried, reads: reads() - read });
			});
		}
		const [a, b, c] = samples as [(typeof samples)[0], (typeof samples)[0], (typeof samples)[0]];
		const step = (key: "open" | "query" | "reads") => [(b[key] - a[key]) / 16, (c[key] - b[key]) / 32];
		for (const key of ["open", "query", "reads"] as const) {
			const [low, high] = step(key);
			assert.equal(high, low, `${key} per project behind Private, at 32 and at 64: ${JSON.stringify(samples)}`);
		}
	});

	// M2b recheck 2 (Astra must 1): the agents list decides every agent's offer at once over the rows it found; the
	// keyed rule (`offers`, what `setRole` checks) is its oracle, case by case: who wins over an agent's own rows.
	it("offers an agent as the keyed rule does: Admin passes Private, a row at the Private place counts, a nearer row decides", async () => {
		const team = await plain(pi, "Team");
		const closed = await plain(team, "Closed");
		const project = await plain(closed, "Project");
		const elsewhere = await plain(pi, "Elsewhere");
		await store.setPrivate({ workspace: closed, private: true }, context);
		const kim = await person("Kim");
		await give(project, kim.party, "admin");
		const agents = new Map<string, Party>();
		for (const name of ["above", "admin", "atPrivate", "none below", "own below", "none only"]) {
			const at = await store.makeWorkspace(
				{ kind: TestSession.name, workspace: elsewhere, name, input: {}, by: BY },
				context,
			);
			agents.set(name, { kind: "agent", session: sessionOf(at) });
		}
		const agent = (name: string) => agents.get(name)!;
		await give(team, agent("above"), "viewer");
		await give(team, agent("admin"), "admin");
		await give(closed, agent("atPrivate"), "viewer");
		await give(closed, agent("none below"), "viewer");
		await give(project, agent("none below"), "none");
		await give(team, agent("own below"), "viewer");
		await give(project, agent("own below"), "viewer");
		await give(closed, agent("none only"), "none");
		const list = await engine.attachList(
			{ list: "agents", workspace: project, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			const named = new Map([...agents].map(([name, party]) => [partyKey(party), name]));
			const listed = (list?.value as AgentPickRow[]).map(({ partyKey: key }) => named.get(key)).sort();
			assert.deepEqual(listed, ["admin", "atPrivate", "own below"], "the agents offered past Private");
			const offering = engine.rules.offering(engine.rules.who(kim.caller));
			assert.deepEqual(
				[...agents]
					.filter(([, party]) => engine.rules.offers(offering, partyKey(party)))
					.map(([name]) => name)
					.sort(),
				listed,
				"the keyed rule agrees",
			);
		} finally {
			list?.detach();
		}
	});

	// A nearer row of the agent's shadows only the places its own row reaches: one behind a Private place hides nothing
	// the row above reaches elsewhere.
	it("offers an agent whose nearer None sits behind a Private place, for a place its row reaches elsewhere", async () => {
		const team = await plain(pi, "Team");
		const open = await plain(team, "Open");
		const closed = await plain(team, "Closed");
		const behind = await plain(closed, "Behind");
		const elsewhere = await plain(pi, "Elsewhere");
		await store.setPrivate({ workspace: closed, private: true }, context);
		const kim = await person("Kim");
		for (const at of [open, behind]) await give(at, kim.party, "admin");
		const at = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: elsewhere, name: "S", input: {}, by: BY },
			context,
		);
		const agent = { kind: "agent", session: sessionOf(at) } as const;
		await give(team, agent, "viewer");
		await give(behind, agent, "none");
		const list = await engine.attachList(
			{ list: "agents", workspace: open, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			assert.deepEqual(
				(list?.value as AgentPickRow[]).map(({ partyKey: key }) => key),
				[partyKey(agent)],
				"Team's row reaches Open",
			);
		} finally {
			list?.detach();
		}
	});

	// A row is nearer only to the agent's first row above it: a row two levels below decides nothing of the top row's
	// places beside the middle one.
	it("offers an agent through its top row beside two nested rows of its own", async () => {
		const team = await plain(pi, "Team");
		const open = await plain(team, "Open");
		const area = await plain(team, "Area");
		const deep = await plain(area, "Deep");
		const elsewhere = await plain(pi, "Elsewhere");
		const kim = await person("Kim");
		for (const at of [open, deep]) await give(at, kim.party, "admin");
		const at = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: elsewhere, name: "S", input: {}, by: BY },
			context,
		);
		const agent = { kind: "agent", session: sessionOf(at) } as const;
		await give(team, agent, "viewer");
		await give(area, agent, "viewer");
		await give(deep, agent, "none");
		const list = await engine.attachList(
			{ list: "agents", workspace: open, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			assert.deepEqual(
				(list?.value as AgentPickRow[]).map(({ partyKey: key }) => key),
				[partyKey(agent)],
				"Team's row reaches Open beside Area",
			);
		} finally {
			list?.detach();
		}
	});

	// M2b recheck 3 (Astra must 1): each of an agent's rows scanned all its rows for the nearer ones (map, filter,
	// sort): one agent with a row at each of N teams paid about N² reads of their lines.
	it("reads an agent's rows' lines in proportion to its rows: 16, 32 and 64 teams with a row each", async (t: TestContext) => {
		const kim = await person("Kim");
		const elsewhere = await plain(pi, "Elsewhere");
		const at = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: elsewhere, name: "Setup", input: {}, by: BY },
			context,
		);
		const agent = { kind: "agent", session: sessionOf(at) } as const;
		const granted = new Set<WorkspaceId>();
		const get = engine.c.workspaces.get.bind(engine.c.workspaces);
		let reads = 0;
		// Every field read of the lines of the workspaces holding the agent's rows, through a keyed lookup.
		t.mock.method(engine.c.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			const line = get(key);
			if (line === undefined || !granted.has(line.workspace)) return line;
			return new Proxy(line, {
				get(row, field) {
					reads++;
					return Reflect.get(row, field);
				},
			});
		});
		const samples: { readonly n: number; readonly open: number; readonly query: number }[] = [];
		let first: WorkspaceId | undefined;
		for (let n = 1; n <= 64; n++) {
			const team = await plain(pi, `Team${n}`);
			const area = await plain(team, `Area${n}`);
			const project = await plain(area, `Project${n}`);
			first ??= project;
			await give(project, kim.party, "admin");
			await give(team, agent, "viewer");
			await give(area, agent, "none");
			granted.add(team);
			granted.add(area);
			if (n !== 16 && n !== 32 && n !== 64) continue;
			const counts: number[] = [];
			for (const query of ["", "set"]) {
				reads = 0;
				const list = await engine.attachList(
					{ list: "agents", workspace: first, asker: kim.caller, query },
					{ advance() {}, end() {} },
				);
				try {
					assert.deepEqual(list?.value, [], "the None at each area keeps Setup's agents out");
				} finally {
					list?.detach();
				}
				counts.push(reads);
			}
			samples.push({ n, open: counts[0]!, query: counts[1]! });
		}
		const [a, b, c] = samples as [(typeof samples)[0], (typeof samples)[0], (typeof samples)[0]];
		for (const key of ["open", "query"] as const) {
			const [low, high] = [(b[key] - a[key]) / 16, (c[key] - b[key]) / 32];
			assert.equal(high, low, `${key}: the rows' line reads per team, at 32 and at 64: ${JSON.stringify(samples)}`);
		}
	});

	// M2b recheck 3 (Astra must 2): the list's patch function shared its computation's closure, which held the rows
	// found and their lines: an empty picker kept every refused agent's grant lines alive while open.
	it("keeps none of its computation's rows or lines for its patches", async () => {
		const kim = await person("Kim");
		const elsewhere = await plain(pi, "Elsewhere");
		const teams: WorkspaceId[] = [];
		let first: WorkspaceId | undefined;
		for (let n = 0; n < 16; n++) {
			const team = await plain(pi, `Team${n}`);
			const area = await plain(team, `Area${n}`);
			const project = await plain(area, `Project${n}`);
			first ??= project;
			await store.setPrivate({ workspace: area, private: true }, context);
			await give(project, kim.party, "admin");
			const at = await store.makeWorkspace(
				{ kind: TestSession.name, workspace: elsewhere, name: `Setup${n}`, input: {}, by: BY },
				context,
			);
			await give(team, { kind: "agent", session: sessionOf(at) }, "viewer");
			teams.push(team);
		}
		const lines = () => teams.map((workspace) => new WeakRef(engine.c.workspaces.get({ workspace })!));
		/** Superseding each team's line (its facts: no list asked again), then how many old lines are still reachable. */
		const kept = async (old: readonly WeakRef<object>[], at: number) => {
			for (const row of teams)
				await store.setFacts({ row, kind: TestArea.name, touchedAt: ids.epochMs(at) }, context);
			await collected(old);
			return old.filter((ref) => ref.deref() !== undefined).length;
		};
		const list = await engine.attachList(
			{ list: "agents", workspace: first!, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			assert.deepEqual(list?.value, [], "the agents' rows at the teams stop at each Private area");
			assert.equal(await kept(lines(), 2), 0, "the old team lines kept by the empty picker");
		} finally {
			list?.detach();
		}
	});

	// M2b recheck 2 (Astra must 2): the offer read every row of each agent's by party, its maker rows on 60 boards of
	// its session's among them, each looked up as a workspace.
	it("reads only the workspace rows it found for an agent's offer, none of its rows elsewhere", async (t: TestContext) => {
		const p = await plain(pi, "P");
		const q = await plain(pi, "Q");
		const kim = await person("Kim");
		await give(p, kim.party, "admin");
		const s = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: q, name: "S", input: {}, by: BY },
			context,
		);
		const agent = { kind: "agent", session: sessionOf(s) } as const;
		const boards = new Set<string>();
		for (let i = 0; i < 60; i++)
			boards.add(
				await store.make({ kind: Board.name, name: `Board${i}`, workspace: q, input: {}, by: agent }, context),
			);
		await give(p, agent, "viewer");
		const get = engine.c.workspaces.get.bind(engine.c.workspaces);
		let read = 0;
		t.mock.method(engine.c.workspaces, "get", (key: { readonly workspace: WorkspaceId }) => {
			if (boards.has(key.workspace)) read++;
			return get(key);
		});
		const list = await engine.attachList(
			{ list: "agents", workspace: p, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			assert.deepEqual(
				(list?.value as AgentPickRow[]).map(({ partyKey: key }) => key),
				[partyKey(agent)],
				"S's agents, through their row at P",
			);
			assert.equal(read, 0, "the boards looked up as workspaces");
		} finally {
			list?.detach();
		}
	});

	// M2b recheck (Astra must 4): a role row on a thing never makes its party present at a workspace (the offer's walks
	// are a workspace's), so the candidates are read from the workspaces' role rows alone.
	it("reads no role rows on things for its candidates", async (t: TestContext) => {
		const p = await plain(pi, "P");
		const q = await plain(pi, "Q");
		const kim = await person("Kim");
		await give(p, kim.party, "admin");
		const s = await store.makeWorkspace(
			{ kind: TestSession.name, workspace: q, name: "S", input: {}, by: BY },
			context,
		);
		const agent = { kind: "agent", session: sessionOf(s) } as const;
		const boards = new Set<string>();
		for (let i = 0; i < 8; i++) {
			const thing = await store.make(
				{ kind: Board.name, name: `Board${i}`, workspace: p, input: {}, by: BY },
				context,
			);
			boards.add(thing);
			await store.setRole({ thing, workspace: p, party: agent, role: "viewer", source: BY, by: BY }, context);
		}
		const here = engine.c.roles.index("here");
		const get = here.get.bind(here);
		let read = 0;
		t.mock.method(here, "get", (at: string) => {
			if (boards.has(at)) read++;
			return get(at as never);
		});
		const list = await engine.attachList(
			{ list: "agents", workspace: p, asker: kim.caller, query: "" },
			{ advance() {}, end() {} },
		);
		try {
			assert.deepEqual(list?.value, [], "S's agents, on P's boards only, are not offered at P");
			assert.equal(read, 0, "the boards' role rows");
		} finally {
			list?.detach();
		}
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
		await group("of a provider", { kind: "plugin", plugin: ids.plugin("pi.sign-in"), name: "radius" });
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
		const principal: PiRoamPrincipal = { kind: "person", person: owner.person, name: owner.name };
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
	for (const seed of [1, 2, 3, 4, 5, 6, 7, 8]) {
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
			const alone = roleAt({ own: key, groups: [] }, walk, {
				row: (at, party) => c.roles.get({ at: at as WorkspaceId, partyKey: party as PartyKey }),
				elevated: rules.elevatedStep,
			});
			if (alone.role !== "none") offered.add(key);
		}
	}
	return offered;
}

/** Whether party `key` may have a role row at `at`: anyone but a group a workspace manages off `at`'s path. */
function usableHere(key: PartyKey, at: WorkspaceId): boolean {
	const party = partyOf(key);
	if (party.kind !== "group") return true;
	const group = engine.c.groups.get({ group: party.group });
	return group === undefined || usableAt(engine.c, at, group.managedBy);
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
			// A party no longer there has no row (its label is gone): compared among the parties that exist; a group a
			// workspace manages only at or below it (its role row is refused elsewhere).
			const want = [...expected].filter((key) => labelled(key) && usableHere(key, at)).sort();
			await picker.search("");
			await agents.search("");
			const people = (await picker.all()).map(({ partyKey }) => partyKey);
			const agentKeys = (await agents.all()).map(({ partyKey }) => partyKey);
			const offered = [...people, ...agentKeys].sort();
			const of = `seed ${seed}, step ${step}, ${caller.kind === "person" ? caller.person : ""}`;
			// The keyed rule (`offers`, what `setRole` checks) agrees with the list's all-at-once offer.
			const offering = engine.rules.offering(engine.rules.who(caller));
			assert.deepEqual(
				agentKeys.toSorted(),
				sessionAgents()
					.filter((key) => engine.rules.offers(offering, key))
					.sort(),
				`${of}: the keyed offer`,
			);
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

/** The agent party keys of every session line (of the test session kind). */
function sessionAgents(): PartyKey[] {
	const keys: PartyKey[] = [];
	for (const { workspace, kind } of engine.c.workspaces.rows())
		if (kind === TestSession.name) keys.push(partyKey({ kind: "agent", session: sessionOf(workspace) }));
	return keys;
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
