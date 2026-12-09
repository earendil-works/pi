// Archived rows leave memory (ERNDL-1390): a table flags its rows (`archivedAt`, 0 while live) instead of moving them,
// and its cache keeps only the live ones with `where: { archivedAt: 0 }`. The table declares the index the cache loads
// by (the `where`'s columns, then the key). Archiving a project is one bulk `updateWhere`: its rows leave the cache,
// and the change feed tells each as a deletion; unarchiving is the same update back to 0, and they come back.
// Run from packages/chord:
//   node --conditions=source --experimental-strip-types test/examples/94-archived-rows.ts
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { byEq, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { createHost, defineFacet } from "../../src/host/index.ts";
import { openNodeSqliteDatabase } from "../../src/sqlite/node.ts";
import { defineTable, openStore, prefix, sqliteBackend } from "../../src/store/index.ts";

// 1. Sessions under projects, flagged when archived; `live` is the index the cache loads the live rows by.
const Sessions = defineTable("sessions", {
	version: 1,
	columns: { session: str(), project: str(), path: str(), archivedAt: int() },
	key: ["session"],
	indexes: { live: ["archivedAt"], by_project: ["project"], by_path: ["path"] },
});

const Projects = local("example.projects", {
	version: 1,
	params: {},
	members: {
		start: method(obj({ session: str(), project: str() })),
		archive: method(obj({ project: str(), at: int() })),
	},
});

/** What the cache held after each step, as one line. */
const lines: string[] = [];

const plugin = defineFacet((h) => {
	h.serve(Projects, (_, self) => {
		const sessions = self.table(Sessions);
		// 2. Only the live rows, the flag not cached: every held row's flag is 0 anyway.
		const live = self.cache(sessions, {
			where: { archivedAt: 0 },
			columns: ["session", "project", "path"],
			indexes: { inProject: byEq("project") },
		});
		// 3. The feed tells a row leaving the `where` as a deletion, one entering it as an insert.
		let told = "";
		live.subscribe((changes) => {
			const out = changes.filter(({ after }) => after === undefined).length;
			told = `the feed told ${out} out, ${changes.length - out} in`;
		});
		const show = (step: string) => {
			const of = (project: string) => live.index("inProject").get(project).size;
			lines.push(`${step}: ${told}; ${live.size} held (garden ${of("garden")}, house ${of("house")})`);
		};
		return {
			start: async ({ session, project }, ctx) => {
				await self.tx(
					async (tx) => tx.put(sessions, { session, project, path: `pi/${project}/${session}/`, archivedAt: 0 }),
					ctx,
				);
				return null;
			},
			// One commit for the whole project, the flag set (archive) or set back to 0 (unarchive).
			archive: async ({ project, at }, ctx) => {
				await self.tx(
					async (tx) => tx.updateWhere(sessions, (s) => prefix(s.path, `pi/${project}/`), { archivedAt: at }),
					ctx,
				);
				show(at === 0 ? "unarchived garden" : "archived garden");
				return null;
			},
		};
	});
});

const store = await openStore(sqliteBackend(await openNodeSqliteDatabase(":memory:")), context);
const host = createHost({ store, onError: console.error });
await host.load([{ name: "example", facet: plugin }], context);
const projects = await host.get(Projects, {}, context);

// 4. Three sessions in the garden, one in the house; archive the garden, then bring it back.
for (const session of ["seeds", "beds", "compost"]) await projects.start({ session, project: "garden" }, context);
await projects.start({ session: "kitchen", project: "house" }, context);
lines.length = 0;
await projects.archive({ project: "garden", at: Date.now() }, context);
await projects.archive({ project: "garden", at: 0 }, context);
for (const line of lines) console.log(line);

await host.close(context);
await store.close(context);
