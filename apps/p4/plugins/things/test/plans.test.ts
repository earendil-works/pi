// The plans of the things store's named queries (testing.md rule 5), as SQLite runs them: each read (its first page and
// the page after a bookmark) searches the index its comment names, or the key, with no temporary B-tree; the reads of
// the writes that look rows up (an unlink that removes the thing, the cleanup by source, a tick set, a workspace's
// removal) search an index too. Some reads are whole-table scans on purpose: the pending deletes (`things.pending`),
// removals (`things.removing`), gone workspaces (`things.gone`) and sign-outs still to end (`things.sign-outs`), few
// rows each, read at the start and when the hooks change. The notes store's queries are checked with their plugin.

import assert from "node:assert/strict";
import { DatabaseSync, type SQLInputValue } from "node:sqlite";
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
import { RUNTIME, THINGS } from "./world.ts";

/** A query's pages, read once each. */
type Read = () => Promise<unknown>;

/** A SQLite database in memory whose reads are recorded: the statements since `reads.clear()`, and every one (`ever`). */
function recorded() {
	const database = new DatabaseSync(":memory:");
	const prepare = database.prepare.bind(database);
	const reads = new Set<string>();
	const ever = new Set<string>();
	database.prepare = (sql) => {
		const statement = prepare(sql);
		if (!sql.startsWith("SELECT ") || !/(things|notes)\.store:/.test(sql)) return statement;
		const all = statement.all.bind(statement);
		const iterate = statement.iterate.bind(statement);
		const ran = () => {
			reads.add(sql);
			ever.add(sql);
		};
		// Chord passes positional parameters only.
		const listed = (...parameters: SQLInputValue[]) => {
			ran();
			return all(...parameters);
		};
		const iterated = (...parameters: SQLInputValue[]) => {
			ran();
			return iterate(...parameters);
		};
		return Object.assign(statement, { all: listed, iterate: iterated });
	};
	return { database, prepare, reads, ever };
}

/** `text` with every regular expression character escaped. */
function escaped(text: string): string {
	return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

describe("the plans of the things store's queries", () => {
	it("search their index or the key, and never sort", async () => {
		const { database, prepare, reads, ever } = recorded();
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
			const notebook = await things.make(
				{ kind: "notes.notes", name: "n", workspace: pi, input: { text: "a" }, by },
				context,
			);
			const notes = await host.get(NotesStore, {}, context);
			await notes.add({ notebook, text: "b", author: { kind: "server" } }, context);
			await notes.setOrder({ notebook, order: "oldest" }, context);
			const people = await host.get(People, {}, context);
			/** The steps of the plan of statement `sql`. */
			const plan = (sql: string) =>
				prepare(`EXPLAIN QUERY PLAN ${sql}`)
					.all(
						...sql
							.split("?")
							.slice(1)
							.map(() => 0),
					)
					.map((step) => String(step.detail));
			/** The plans of the statements `read` makes Chord prepare. */
			const plansOf = async (read: Read): Promise<string[]> => {
				reads.clear();
				await read();
				assert.ok(reads.size > 0);
				return [...reads].flatMap(plan);
			};
			/** A named query's first page and the page after it. */
			const pages = <A>(
				query: { page(args: A, n: number, ctx: typeof context, o?: { after: string }): Promise<{ next?: string }> },
				args: A,
			): Read[] => [
				() => query.page(args, 1, context),
				async () => {
					const first = await query.page(args, 1, context);
					return first.next === undefined ? undefined : query.page(args, 1, context, { after: first.next });
				},
			];
			const T = "things.store:things";
			const cases: readonly (readonly [string, readonly Read[], string | undefined])[] = [
				["things.one", pages(things.things.one, { thing: ids[0]! }), undefined],
				["things.ofIds", pages(things.things.ofIds, { things: [ids[0]!, ids[1]!, "none"] }), undefined],
				[
					"things.ofMaker",
					pages(things.things.ofMaker, { sourceKey: `person/${ann}`, kind: Board.name }),
					`${T}.things:by_maker`,
				],
				["workspaces.one", pages(things.workspaces.one, { workspace: team }), undefined],
				["workspaces.children", pages(things.workspaces.children, { parent: pi }), `${T}.workspaces:children`],
				["workspaces.under", pages(things.workspaces.under, { pathPrefix: `${pi}/` }), `${T}.workspaces:under`],
				["links.one", pages(things.links.one, { workspace: team, thing: ids[0]! }), undefined],
				["links.here", pages(things.links.here, { workspace: team }), undefined],
				["links.where", pages(things.links.where, { thing: ids[0]! }), `${T}.links:by_thing`],
				["workspaceMembers.here", pages(things.workspaceMembers.here, { workspace: team }), undefined],
				[
					"workspaceMembers.where",
					pages(things.workspaceMembers.where, { partyKey: `person/${ann}` }),
					`${T}.workspace-members:by_party`,
				],
				["switches.here", pages(things.switches.here, { workspace: team }), undefined],
				["grants.here", pages(things.grants.here, { workspace: team }), undefined],
				["persons.one", pages(things.persons.one, { person: ann }), undefined],
				["persons.owners", pages(things.persons.owners, {}), `${T}.persons:by_owner`],
				["personNames.ofIds", pages(things.personNames.ofIds, { persons: [ann, "none"] }), undefined],
				["People.persons.ofIds", pages(people.persons.ofIds, { persons: [ann, ben] }), undefined],
				["groups.one", pages(things.groups.one, { group }), undefined],
				["groups.ofIds", pages(things.groups.ofIds, { groups: [group, "none"] }), undefined],
				[
					"groupMembers.ofPerson",
					pages(things.groupMembers.ofPerson, { person: ann }),
					`${T}.group-members:by_person`,
				],
				["groupMembers.of", pages(things.groupMembers.of, { group, person: ann }), undefined],
				["notes.of newest", pages(notes.notes.of, { notebook, order: "newest" }), "notes.store:notes.rows:by_time"],
				["notes.of oldest", pages(notes.notes.of, { notebook, order: "oldest" }), "notes.store:notes.rows:by_time"],
				["orders.of", pages(notes.orders.of, { notebook }), undefined],
			];
			for (const [name, read, expected] of cases) {
				const plans = (await Promise.all(read.map((each) => plansOf(each)))).flat();
				const own = plans.find((step) => /^(SEARCH|SCAN) t USING /.test(step));
				const index =
					expected === undefined
						? /^SEARCH t USING PRIMARY KEY /
						: new RegExp(`^(SEARCH|SCAN) t USING (COVERING )?INDEX ${escaped(expected)}( |$)`);
				assert.match(own ?? "", index, `${name}: ${plans.join(" | ")}`);
				assert.ok(!plans.some((step) => step.includes("TEMP B-TREE")), `${name}: ${plans.join(" | ")}`);
				// A joined set (a link's or a grant's thing, a membership's group) is found by its key.
				for (const step of plans.filter((each) => /^(SEARCH|SCAN) p /.test(each))) {
					assert.match(step, /^SEARCH p USING PRIMARY KEY /, `${name}: ${plans.join(" | ")}`);
				}
			}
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
						() => database.prepare(`SELECT count(*) AS n FROM "${T}.removing"`).get()!.n,
						(n) => n === 0,
					);
				},
			]) {
				const plans = await plansOf(write);
				for (const step of plans.filter((each) => !/^(LIST SUBQUERY|SCAN json_each)/.test(each))) {
					assert.ok(/^SEARCH [tp] USING /.test(step) && !step.includes("TEMP B-TREE"), plans.join(" | "));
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
