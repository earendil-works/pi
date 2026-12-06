// The plans of the things store's named queries (testing.md rule 6), as SQLite runs them: each read (its first page and
// the page after a bookmark) searches the index its comment names, or the key, with no temporary B-tree; the reads of
// the writes that look rows up (an unlink that removes the thing, the cleanup by source, a tick set, an invite made and
// a guest's redemption, a workspace's removal, a move and its report) search an index too. No table of the store is
// read whole (what is due after a commit is Chord's persisted jobs). The notes store's queries are checked with their
// plugin.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NodeSqliteDatabase } from "@earendil-works/chord/sqlite/node";
import {
	BACKGROUND_CONTEXT as context,
	createHost,
	openStore,
	type P4Principal,
	Server,
	sqliteBackend,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { NotesKind } from "../../notes/contract.ts";
import notesServer from "../../notes/server.ts";
import { NotesStore } from "../../notes/store.ts";
import { People, Things, ThingsStore } from "../contract.server.ts";
import { type Source, sessionOf } from "../contract.ts";
import { NO_PARENT } from "../tables.ts";
import { makeThing } from "../things-object.ts";
import { BOARD, Board } from "./kinds.ts";
import { assertPlans, first, pages, type Read, recorded } from "./plans.ts";
import { RUNTIME, THINGS } from "./world.ts";

describe("the plans of the things store's queries", () => {
	it("search their index or the key, and never sort", async () => {
		const recording = recorded(/(things|notes)\.store:/);
		const { database, ever, plan, plansOf, unrecorded } = recording;
		const store = await openStore(sqliteBackend(new NodeSqliteDatabase(database)), context);
		const host = createHost<P4Principal>({
			address: Server(),
			principal: { kind: "server" },
			store,
			onError: (e) => assert.fail(e.kind),
		});
		try {
			await host.load([THINGS, RUNTIME, BOARD, { name: "@earendil-works/p4-notes", facet: notesServer }], context);
			const things = await host.get(ThingsStore, {}, context);
			const by: Source = { kind: "plugin", plugin: ids.plugin("test") };
			const pi = (await things.workspaces.children.page({ parent: NO_PARENT }, 1, context)).items[0]!.workspace;
			const plain = (name: string, parent: WorkspaceId) =>
				things.makeWorkspace(
					{ kind: ids.kind("@earendil-works/p4-things.plain"), workspace: parent, name, input: {}, by },
					context,
				);
			const team = await plain("team", pi);
			await plain("other", pi);
			const ann = await things.createPerson({ name: "Ann", madeBy: by }, context);
			await things.createPerson({ name: "Ben", madeBy: by }, context);
			const group = await things.makeGroup({ name: "g", managedBy: { kind: "people" }, outside: false }, context);
			await things.addToGroup({ group, person: ann, source: by }, context);
			const ben = await things.createPerson({ name: "Ben", madeBy: { kind: "person", person: ann } }, context);
			await things.addToGroup({ group, person: ben, source: { kind: "person", person: ann } }, context);
			const idList: ThingId[] = [];
			for (const workspace of [team, team, pi]) {
				idList.push(
					await things.make(
						{ kind: Board.name, name: "b", workspace, input: {}, by: { kind: "person", person: ann } },
						context,
					),
				);
			}
			for (const party of [
				{ kind: "person", person: ann },
				{ kind: "group", group },
			] as const) {
				await things.putParty({ workspace: team, party, source: by }, context);
				await things.setSwitch({ workspace: team, item: { kind: "party", party }, shown: true }, context);
			}
			await things.setSwitch({ workspace: team, item: { kind: "thing", thing: idList[2]! }, shown: false }, context);
			// Second rows, so the multi-row queries below read a next page too: a second link of one thing, Ann put in
			// a second workspace and into a second group.
			const other = (await things.workspaces.children.page({ parent: pi }, 10, context)).items.find(
				({ name }) => name === "other",
			)!.workspace;
			await things.link({ workspace: other, thing: idList[0]! }, context);
			await things.putParty({ workspace: other, party: { kind: "person", person: ann }, source: by }, context);
			const second = await things.makeGroup({ name: "h", managedBy: { kind: "people" }, outside: false }, context);
			await things.addToGroup({ group: second, person: ann, source: by }, context);
			const { thing: notebook } = await makeThing(
				await host.get(Things, {}, context),
				NotesKind,
				{ name: "n", workspace: pi, input: { text: "a" }, by },
				context,
			);
			const notes = await host.get(NotesStore, {}, context);
			await notes.add({ notebook, text: "b", author: { kind: "server" } }, context);
			await notes.setOrder({ notebook, order: "oldest" }, context);
			const people = await host.get(People, {}, context);
			await things.setDefaultApp({ app: ids.view("test.home") }, context);
			const T = "@earendil-works/p4-things.store:@earendil-works/p4-things";
			const cases: readonly (readonly [string, readonly Read[], string | undefined])[] = [
				["@earendil-works/p4-things.one", first(things.things.one, { thing: idList[0]! }), undefined],
				["things.ofIds", pages(things.things.ofIds, { things: [idList[0]!, idList[1]!, "none"] }), undefined],
				[
					"things.ofMaker",
					pages(things.things.ofMaker, { sourceKey: `person/${ann}`, kind: Board.name }),
					`${T}.things:by_maker`,
				],
				["things.ofMakers", pages(things.things.ofMakers, { start: "person/" }), `${T}.things:by_maker`],
				["workspaces.one", first(things.workspaces.one, { workspace: team }), undefined],
				[
					"workspaces.ofMakers",
					pages(things.workspaces.ofMakers, { start: "plugin/" }),
					`${T}.workspaces:by_maker`,
				],
				["workspaces.children", pages(things.workspaces.children, { parent: pi }), `${T}.workspaces:children`],
				[
					"workspaces.ofKind",
					first(things.workspaces.ofKind, { kind: ids.kind("@earendil-works/p4-things.plain") }),
					`${T}.workspaces:by_name`,
				],
				["links.one", first(things.links.one, { workspace: team, thing: idList[0]! }), undefined],
				["links.here", pages(things.links.here, { workspace: team }), undefined],
				["links.where", pages(things.links.where, { thing: idList[0]! }), `${T}.links:by_thing`],
				["workspaceMembers.here", pages(things.workspaceMembers.here, { workspace: team }), undefined],
				[
					"workspaceMembers.where",
					pages(things.workspaceMembers.where, { partyKey: `person/${ann}` }),
					`${T}.workspace-members:archived_party`,
				],
				["switches.here", pages(things.switches.here, { workspace: team }), undefined],
				["ticks.here", pages(things.ticks.here, { workspace: team }), undefined],
				["persons.one", first(things.persons.one, { person: ann }), undefined],
				["persons.owners", first(things.persons.owners, {}), `${T}.persons:by_owner`],
				["personNames.ofIds", pages(things.personNames.ofIds, { persons: [ann, ben, "none"] }), undefined],
				["People.persons.ofIds", pages(people.persons.ofIds, { persons: [ann, ben] }), undefined],
				["groups.one", first(things.groups.one, { group }), undefined],
				["groups.ofIds", pages(things.groups.ofIds, { groups: [group, second, "none"] }), undefined],
				[
					"groupMembers.ofPerson",
					pages(things.groupMembers.ofPerson, { person: ann }),
					`${T}.group-members:by_person`,
				],
				["groupMembers.one", first(things.groupMembers.one, { group, person: ann }), undefined],
				// Astra, ERNDL-1273 round 1: `Person.groups`' read, its first page and a bookmark.
				[
					"personGroups.ofPerson",
					pages(things.personGroups.ofPerson, { person: ann }),
					`${T}.group-members:by_person`,
				],
				["home.one", first(things.home.one, {}), undefined],
				[
					"notes.ofNotebook newest",
					pages(notes.notes.ofNotebook, { notebook, order: "newest" }),
					"@earendil-works/p4-notes.store:@earendil-works/p4-notes.rows:by_time",
				],
				[
					"notes.ofNotebook oldest",
					pages(notes.notes.ofNotebook, { notebook, order: "oldest" }),
					"@earendil-works/p4-notes.store:@earendil-works/p4-notes.rows:by_time",
				],
				["orders.ofNotebook", first(notes.orders.ofNotebook, { notebook }), undefined],
			];
			await assertPlans(recording, cases);
			// A move's report and the move (ERNDL-1343): the report's archived-below read seeks index `archived_paths`
			// (`archived` an equality, the subtree's path range in its order: Astra, round 1), and no read sorts.
			const moving = await plain("moving", team);
			await plain("below", moving);
			const movePlans = await plansOf(async () => {
				await things.moveReport({ parent: team, workspace: moving, to: other }, context);
				await things.moveWorkspace({ parent: team, workspace: moving, to: other }, context);
			});
			assert.ok(
				movePlans.some((plan) => plan.some((step) => step.includes(`${T}.workspaces:archived_paths`))),
				"the report's archived-below read uses index archived_paths",
			);
			for (const plan of movePlans) {
				for (const step of plan.filter(
					(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
				)) {
					assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
				}
			}
			// The writes that look rows up.
			const sub = await plain("sub", team);
			await things.make({ kind: Board.name, name: "b", workspace: sub, input: {}, by }, context);
			for (const write of [
				() => things.unlink({ workspace: pi, thing: idList[2]! }, context),
				() => things.deleteEverythingFrom({ source: by }, context),
				() =>
					things.setTick(
						{ workspace: team, thing: team, party: { kind: "everyone" }, tick: "link", gives: true },
						context,
					),
				// An invite made (its sweep: the expired links, oldest first) and a guest's redemption (the Guests group by
				// manager and outside).
				() => things.createInvite({ workspace: team, note: "x", role: "guest", by }, context),
				async () => {
					const link = await things.createInvite({ workspace: team, role: "guest", by }, context);
					await things.redeemInvite({ link, name: "y" }, context);
				},
				async () => {
					await things.removeWorkspace({ workspace: team }, context);
					await eventually(
						() =>
							unrecorded(
								`SELECT count(*) AS n FROM chord_documents WHERE namespace = 'chord.jobs' AND kind = '@earendil-works/p4-things.remove' AND retired_at IS NULL`,
							).get()!.n,
						(n) => n === 0,
					);
				},
			]) {
				for (const plan of await plansOf(write)) {
					// A cache's read-back binds its keys as one JSON array (`json_each`, aliased `j`): a scan of that array
					// only; a bloom filter over it is a filter, not a scan.
					for (const step of plan.filter(
						(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
					)) {
						assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
					}
				}
			}
			// An archive and its restore (a session with its agent put in elsewhere, a board, a mark): every read searches
			// by the subtree's path, a key or an index of the written column, never index `live` by `archivedAt` alone
			// (that walks every live row).
			const kids = await plain("kids", other);
			const session = await things.makeWorkspace(
				{
					kind: ids.kind("@earendil-works/p4-things.plain"),
					workspace: kids,
					name: "s",
					input: {},
					by: { kind: "person", person: ann },
				},
				context,
			);
			const agent = { kind: "agent", session: sessionOf(session) } as const;
			await things.putParty({ workspace: other, party: agent, source: by }, context);
			await things.setSwitch({ workspace: other, item: { kind: "party", party: agent }, shown: false }, context);
			await things.make({ kind: Board.name, name: "b", workspace: session, input: {}, by }, context);
			const archivePlans = await plansOf(async () => {
				await things.setArchived({ parent: other, workspace: kids, archived: true }, context);
				await things.setArchived({ parent: other, workspace: kids, archived: false }, context);
				await things.setArchived({ parent: other, workspace: kids, archived: true }, context);
				await things.setArchived({ parent: kids, workspace: session, archived: false }, context).catch(() => null);
				await things.setArchived({ parent: other, workspace: session, archived: false }, context);
			});
			for (const plan of archivePlans) {
				// A list filtering a searched read (the archives a restore involves) may get a Bloom filter: no scan.
				for (const step of plan.filter(
					(each) => !/^(LIST SUBQUERY|SCAN json_each|SCAN j VIRTUAL TABLE|CREATE BLOOM FILTER)/.test(each),
				)) {
					assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
					assert.ok(!/:live \(archivedAt=\?\)$/.test(step), plan.join(" | "));
				}
			}
			// A guest's redemption finds the Guests group in the groups cache by its manager and `outside` (index
			// `outsideOf`, mirroring `outside_of`): no read of the groups table by manager.
			const guestPlans = await plansOf(async () => {
				const link = await things.createInvite({ workspace: other, role: "guest", by }, context);
				await things.redeemInvite({ link, name: "z" }, context);
			});
			assert.ok(
				!guestPlans.some((plan) => plan.some((step) => /by_manager|outside_of/.test(step))),
				guestPlans.map((plan) => plan.join(" | ")).join("\n"),
			);
			// Of everything read since the start, no table of the store is read whole.
			const scans = [...ever].filter(
				(sql) => sql.includes(`"${T}.`) && plan(sql).some((step) => /^SCAN t( |$)/.test(step)),
			);
			assert.deepEqual(scans, []);
			people.release();
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
