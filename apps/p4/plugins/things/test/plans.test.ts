// The plans of the things store's named queries (testing.md rule 5), as SQLite runs them: each read (its first page and
// the page after a bookmark) searches the index its comment names, or the key, with no temporary B-tree; the reads of
// the writes that look rows up (an unlink that removes the thing, the cleanup by source, a tick set, a workspace's
// removal) search an index too. Some reads are whole-table scans on purpose: the pending deletes (`things.pending`),
// removals (`things.removing`), gone workspaces (`things.gone`) and sign-outs still to end (`things.sign-outs`), few
// rows each, read at the start and when the hooks change. The notes store's queries are checked with their plugin.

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
} from "@earendil-works/p4/v1";
import { eventually } from "../../../test/until.ts";
import notesServer from "../../notes/server.ts";
import { NotesStore } from "../../notes/store.ts";
import { People, ThingsStore } from "../contract.server.ts";
import type { Source } from "../contract.ts";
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
			const by: Source = { kind: "plugin", plugin: "test" };
			const pi = (await things.workspaces.children.page({ parent: "" }, 1, context)).items[0]!.workspace;
			const plain = (name: string, parent: string) =>
				things.make(
					{ kind: "things.workspace", familyMember: "things.plain", workspace: parent, name, input: {}, by },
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
			const ids: string[] = [];
			for (const workspace of [team, team, pi]) {
				ids.push(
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
			await things.setSwitch({ workspace: team, item: { kind: "thing", thing: ids[2]! }, shown: false }, context);
			// Second rows, so the multi-row queries below read a next page too: a second link of one thing, Ann put in
			// a second workspace and into a second group.
			const other = (await things.workspaces.children.page({ parent: pi }, 10, context)).items.find(
				({ name }) => name === "other",
			)!.workspace;
			await things.link({ workspace: other, thing: ids[0]! }, context);
			await things.putParty({ workspace: other, party: { kind: "person", person: ann }, source: by }, context);
			const second = await things.makeGroup({ name: "h", managedBy: { kind: "people" }, outside: false }, context);
			await things.addToGroup({ group: second, person: ann, source: by }, context);
			const notebook = await things.make(
				{ kind: "notes.notes", name: "n", workspace: pi, input: { text: "a" }, by },
				context,
			);
			const notes = await host.get(NotesStore, {}, context);
			await notes.add({ notebook, text: "b", author: { kind: "server" } }, context);
			await notes.setOrder({ notebook, order: "oldest" }, context);
			const people = await host.get(People, {}, context);
			const T = "things.store:things";
			const cases: readonly (readonly [string, readonly Read[], string | undefined])[] = [
				["things.one", first(things.things.one, { thing: ids[0]! }), undefined],
				["things.ofIds", pages(things.things.ofIds, { things: [ids[0]!, ids[1]!, "none"] }), undefined],
				[
					"things.ofMaker",
					pages(things.things.ofMaker, { sourceKey: `person/${ann}`, kind: Board.name }),
					`${T}.things:by_maker`,
				],
				["workspaces.one", first(things.workspaces.one, { workspace: team }), undefined],
				["workspaces.children", pages(things.workspaces.children, { parent: pi }), `${T}.workspaces:children`],
				["workspaces.under", pages(things.workspaces.under, { pathPrefix: `${pi}/` }), `${T}.workspaces:under`],
				["links.one", first(things.links.one, { workspace: team, thing: ids[0]! }), undefined],
				["links.here", pages(things.links.here, { workspace: team }), undefined],
				["links.where", pages(things.links.where, { thing: ids[0]! }), `${T}.links:by_thing`],
				["workspaceMembers.here", pages(things.workspaceMembers.here, { workspace: team }), undefined],
				[
					"workspaceMembers.where",
					pages(things.workspaceMembers.where, { partyKey: `person/${ann}` }),
					`${T}.workspace-members:by_party`,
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
				["groupMembers.of", first(things.groupMembers.of, { group, person: ann }), undefined],
				["notes.of newest", pages(notes.notes.of, { notebook, order: "newest" }), "notes.store:notes.rows:by_time"],
				["notes.of oldest", pages(notes.notes.of, { notebook, order: "oldest" }), "notes.store:notes.rows:by_time"],
				["orders.of", first(notes.orders.of, { notebook }), undefined],
			];
			await assertPlans(recording, cases);
			// The writes that look rows up.
			const sub = await plain("sub", team);
			await things.make({ kind: Board.name, name: "b", workspace: sub, input: {}, by }, context);
			for (const write of [
				() => things.unlink({ workspace: pi, thing: ids[2]! }, context),
				() => things.deleteEverythingFrom({ source: by }, context),
				() =>
					things.setTick(
						{ workspace: team, thing: team, party: { kind: "everyone" }, tick: "link", gives: true, source: by },
						context,
					),
				async () => {
					await things.removeWorkspace({ workspace: team }, context);
					await eventually(
						() => unrecorded(`SELECT count(*) AS n FROM "${T}.removing"`).get()!.n,
						(n) => n === 0,
					);
				},
			]) {
				for (const plan of await plansOf(write)) {
					for (const step of plan.filter((each) => !/^(LIST SUBQUERY|SCAN json_each)/.test(each))) {
						assert.ok(/^SEARCH \S+ USING /.test(step) && !step.includes("TEMP B-TREE"), plan.join(" | "));
					}
				}
			}
			// Of everything read since the start, only the few-row tables are read whole.
			const scans = [...ever].filter((sql) => plan(sql).some((step) => /^SCAN t( |$)/.test(step)));
			const whole = [`"${T}.pending"`, `"${T}.removing"`, `"${T}.gone"`, `"${T}.sign-outs"`];
			assert.ok(
				scans.length > 0 && scans.every((sql) => whole.some((table) => sql.includes(table))),
				scans.join(" | "),
			);
			people.release();
		} finally {
			await host.close(context);
			await store.close(context);
		}
	});
});
