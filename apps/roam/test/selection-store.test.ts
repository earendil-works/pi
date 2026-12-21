// The selection store (`src/selection-store.ts`): the base's local written through its facet, and `readSelectionStore`
// reading it below Chord on the closed store: each table checked in Chord's catalog on its own (the copy of Chord's
// plan pinned to Chord's own activation), its rows' cells checked at the boundary, commits seen after a crash, a staged restore's
// rows read.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { createHost, type Host, type HostError, type TableDefinition } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import {
	bool,
	defineFacet,
	EpochMs,
	evolveTable,
	type Facet,
	method,
	type PiRoamPrincipal,
	plugin,
	Server,
	str,
} from "@earendil-works/pi-roam/v1";
import { completeStaged, stagedDir } from "@earendil-works/pi-roam/v1/server";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import type { PluginSourceKey } from "../src/api/v1/shared/plugin-state.ts";
import { callerKey, SERVER } from "../src/app.ts";
import { openPrivateStore, takeStaged } from "../src/files.ts";
import {
	type AppSource,
	AppSources,
	checkRecorded,
	PluginStateStore,
	readSelectionStore,
	type SourceRecord,
	SourceRecords,
	SourceRevisions,
	servePluginStateStore,
} from "../src/selection-store.ts";

/** An npm source the app approved. */
const POLLS: AppSource = {
	source: "npm:@acme/polls" as PluginSourceKey,
	request: "npm:@acme/polls@^1",
	addedAt: ids.epochMs(1),
	artifactKind: "npm",
	npmName: "@acme/polls",
	version: "1.2.0",
};

/** A git source's record: running at a tag, a retry's target at a commit. */
const TOOLS: SourceRecord = {
	source: "git:github.com/acme/tools" as PluginSourceKey,
	layer: "file",
	request: "git:github.com/acme/tools@v2",
	revision: 3,
	runningRequest: "git:github.com/acme/tools@v1",
	runningKind: "git",
	runningUrl: "https://github.com/acme/tools",
	runningRefKind: "tag",
	runningRefName: "v1",
	runningCommit: "a".repeat(40),
	copy: "copy-1",
	targetKind: "git",
	targetUrl: "https://github.com/acme/tools",
	targetRefKind: "commit",
	targetCommit: "b".repeat(40),
	pending: "install",
	pendingWhy: "not fetched yet",
	publishedAt: ids.epochMs(2),
	boundary: [{ plugin: ids.plugin("acme.tools"), version: "1.0.0" }],
};

/**
 * Writes source rows through an object of the store's own name, so its tables are the same ones (the sources' writes
 * are the sources' own members, not this file's).
 */
const SourcesWriter = plugin("pi.plugin-state").local("store", { version: 1, params: {}, members: { fill: method() } });

const sourcesFacet = defineFacet((host) => {
	host.serve(SourcesWriter, (_params, self) => {
		const sources = self.table(AppSources);
		const records = self.table(SourceRecords);
		return {
			fill: (ctx) =>
				self.tx(async (tx) => {
					tx.put(sources, POLLS);
					tx.put(records, TOOLS);
					return null;
				}, ctx),
		};
	});
});

describe("readSelectionStore over a store the base wrote", () => {
	it("reads the switches and the sources' bootstrap columns, without the columns it doesn't need", async () => {
		await inStore(async (file) => {
			await written(file);
			const read = readSelectionStore(file);
			assert.deepEqual(
				read.switches,
				new Map([
					[ids.plugin("pi.ssh"), false],
					[ids.plugin("acme.polls"), true],
				]),
			);
			const { addedAt: _added, ...source } = POLLS;
			assert.deepEqual(read.sources, [source]);
			const { publishedAt: _published, boundary: _boundary, ...record } = TOOLS;
			assert.deepEqual(read.records, [record]);
		});
	});

	it("a later switch of a plugin replaces its row", async () => {
		await inStore(async (file) => {
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				await store.switch({ switches: [{ plugin: ids.plugin("pi.ssh"), on: false }] }, context);
				await store.switch({ switches: [{ plugin: ids.plugin("pi.ssh"), on: true }] }, context);
			});
			assert.deepEqual(readSelectionStore(file).switches, new Map([[ids.plugin("pi.ssh"), true]]));
		});
	});

	it("no file: no switches, no sources", async () => {
		await inStore(async (file) => {
			assert.deepEqual(readSelectionStore(file), { switches: new Map(), sources: [], records: [] });
		});
	});

	it("a store without the selection store's tables (a Pi's store from before them) reads empty", async () => {
		await inStore(async (file) => {
			await on(
				file,
				defineFacet(() => {}),
				async () => {},
			);
			assert.deepEqual(readSelectionStore(file), { switches: new Map(), sources: [], records: [] });
		});
	});

	it("each table is absent on its own: switches without the sources' tables", async () => {
		await inStore(async (file) => {
			await written(file);
			withDatabase(file, (database) => {
				for (const table of [AppSources, SourceRecords]) {
					database.exec(`DROP TABLE "${sqlName(table)}"`);
					database.prepare("DELETE FROM chord_tables WHERE name = ?").run(sqlName(table));
				}
			});
			const read = readSelectionStore(file);
			assert.equal(read.switches.size, 2);
			assert.deepEqual([read.sources, read.records], [[], []]);
		});
	});
});

describe("publishSources: one publication, both tables, one transaction", () => {
	it("writes the app's rows and the records, raising each record's revision; removes rows; the start reads them", async () => {
		await inStore(async (file) => {
			const { revision: _revision, ...tools } = TOOLS;
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				const first = await store.publishSources(
					{ app: [POLLS], appRemoved: [], records: [tools], recordsRemoved: [] },
					context,
				);
				assert.deepEqual(
					first.records.map((record) => record.revision),
					[1],
				);
				const second = await store.publishSources(
					{ app: [], appRemoved: [], records: [{ ...tools, pending: "none" }], recordsRemoved: [] },
					context,
				);
				assert.deepEqual(
					second.records.map((record) => [record.revision, record.pending]),
					[[2, "none"]],
				);
			});
			const { addedAt: _added, ...source } = POLLS;
			const { publishedAt: _published, boundary: _boundary, ...record } = { ...TOOLS, revision: 2, pending: "none" };
			assert.deepEqual(readSelectionStore(file), { switches: new Map(), sources: [source], records: [record] });
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				await store.publishSources(
					{ app: [], appRemoved: [POLLS.source], records: [], recordsRemoved: [TOOLS.source] },
					context,
				);
			});
			assert.deepEqual(readSelectionStore(file), { switches: new Map(), sources: [], records: [] });
		});
	});
});

describe("publishSources: a revision is never given twice", () => {
	it("a removed record's revision is never given again: a new install of its source is above it", async () => {
		await inStore(async (file) => {
			const { revision: _revision, ...tools } = TOOLS;
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				const publish = (records: (typeof tools)[], recordsRemoved: PluginSourceKey[]) =>
					store.publishSources({ app: [], appRemoved: [], records, recordsRemoved }, context);
				await publish([tools], []);
				await publish([], [TOOLS.source]);
				const again = await publish([tools], []);
				assert.deepEqual(
					again.records.map((record) => record.revision),
					[2],
					"a revision given before is not given again",
				);
			});
		});
	});

	it("a store from before the counter: the next revision of a record is above its stored one", async () => {
		await inStore(async (file) => {
			const { revision: _revision, ...tools } = TOOLS;
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				for (let write = 0; write < 3; write++)
					await store.publishSources({ app: [], appRemoved: [], records: [tools], recordsRemoved: [] }, context);
			});
			// What a store written before the counter holds: the records at their revisions, no counter table.
			withDatabase(file, (database) => {
				database.exec(`DROP TABLE "${sqlName(SourceRevisions)}"`);
				database.prepare("DELETE FROM chord_tables WHERE name = ?").run(sqlName(SourceRevisions));
			});
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				const next = await store.publishSources(
					{ app: [], appRemoved: [], records: [tools], recordsRemoved: [] },
					context,
				);
				assert.deepEqual(
					next.records.map((record) => record.revision),
					[4],
				);
			});
		});
	});
});

describe("publishSources: a store from before the counter", () => {
	it("a record removed before any rewrite: its revision is not given again to a new install of its source", async () => {
		await inStore(async (file) => {
			const { revision: _revision, ...tools } = TOOLS;
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				await store.publishSources({ app: [], appRemoved: [], records: [tools], recordsRemoved: [] }, context);
			});
			// What a store written before the counter holds: the record at revision 1, no counter table.
			withDatabase(file, (database) => {
				database.exec(`DROP TABLE "${sqlName(SourceRevisions)}"`);
				database.prepare("DELETE FROM chord_tables WHERE name = ?").run(sqlName(SourceRevisions));
			});
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				await store.publishSources(
					{ app: [], appRemoved: [], records: [], recordsRemoved: [TOOLS.source] },
					context,
				);
			});
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				const again = await store.publishSources(
					{ app: [], appRemoved: [], records: [tools], recordsRemoved: [] },
					context,
				);
				assert.deepEqual(
					again.records.map((record) => record.revision),
					[2],
					"a legacy revision is not given again",
				);
			});
		});
	});
});

describe("readSelectionStore checks each table's record in Chord's catalog", () => {
	for (const table of [switchesName(), sqlName(AppSources), sqlName(SourceRecords)]) {
		it(`${table}: a newer version fails the start naming the table`, async () => {
			await inStore(async (file) => {
				await written(file);
				recordEdit(file, table, (record) => ({ ...record, version: 2 }));
				assert.throws(
					() => readSelectionStore(file),
					{
						message: `pi-roam: the server store's table ${table}: the store has version 2, newer than the code's 1`,
					},
					"refused as newer",
				);
			});
		});
	}

	it("a known version with another fingerprint fails the start", async () => {
		await inStore(async (file) => {
			await written(file);
			const switches = `${PluginStateStore.name}:pi.plugin-state.switches`;
			recordEdit(file, switches, (record) => ({ ...record, fingerprint: "another" }));
			assert.throws(() => readSelectionStore(file), /version 1 is recorded with another definition/);
		});
	});

	it("a record that isn't Chord's form fails the start naming the table", async () => {
		await inStore(async (file) => {
			await written(file);
			const sources = sqlName(AppSources);
			recordEdit(file, sources, (record) => ({ ...record, state: "broken" }));
			assert.throws(() => readSelectionStore(file), new RegExp(`${sources}: its record in Chord's catalog`));
		});
	});
});

describe("the catalog check is Chord's plan at activation", () => {
	// A history with a data step (version 2) and one without (version 3); the code's version is 3.
	const v1 = plugin("pi.plugin-state").table("pinned", {
		version: 1,
		columns: { name: str(), on: bool(), at: EpochMs },
		key: ["name"],
	});
	const v2 = evolveTable(v1, (t) => t.rows((row) => ({ ...row, on: !row.on })));
	const v3 = evolveTable(v2, (t) => t.index("by_on", ["on"]));
	const Pinned = plugin("pi.plugin-state").local("pinned", { version: 1, params: {}, members: { open: method() } });
	/** Serves `Pinned` over `table`: getting it activates the table. */
	const pinnedFacet = (table: TableDefinition) =>
		defineFacet((host) => {
			host.serve(Pinned, (_params, self) => {
				self.table(table);
				return { open: async () => null };
			});
		});
	// Each case: the version the store is written at, then its catalog record as edited.
	const cases = [
		["the code's version, ready", v3, {}, "accepted"],
		["an older version, ready", v1, {}, "accepted"],
		["newer than the code", v3, { version: 4 }, "refused"],
		["older than the history's base", v1, { version: 0 }, "refused"],
		["another fingerprint", v2, { fingerprint: "another" }, "refused"],
		["migrating with a data step", v2, { state: "migrating" }, "accepted"],
		["migrating without a data step", v3, { state: "migrating" }, "refused"],
	] as const;
	for (const [title, writtenAt, edit, expected] of cases) {
		it(`${title}: Chord and the reader agree`, async () => {
			await inStore(async (file) => {
				await on(file, pinnedFacet(writtenAt), async (host) => {
					await (await host.get(Pinned, {}, context)).open(context);
				});
				const name = `${Pinned.name}:${v1.name}`;
				recordEdit(file, name, (record) => ({ ...record, ...edit }));
				const recorded = withDatabase(file, (database) =>
					JSON.parse(
						String(database.prepare("SELECT definition FROM chord_tables WHERE name = ?").get(name)?.definition),
					),
				);
				const ours = verdict(() => checkRecorded(v3, recorded));
				const chords = await verdictOf(async () => {
					await on(
						file,
						pinnedFacet(v3),
						async (host) => {
							await (await host.get(Pinned, {}, context)).open(context);
						},
						() => {},
					);
				});
				assert.deepEqual([ours, chords], [expected, expected], "the reader's verdict and Chord's");
			});
		});
	}
});

describe("readSelectionStore checks each cell", () => {
	it("a plugin that isn't a plugin name fails the start", async () => {
		await inStore(async (file) => {
			await written(file);
			withDatabase(file, (database) =>
				database.prepare(`UPDATE "${switchesName()}" SET plugin = 'Not a name!' WHERE plugin = 'pi.ssh'`).run(),
			);
			assert.throws(() => readSelectionStore(file), new RegExp(`${switchesName()}: a plugin name: expected`));
		});
	});

	it("a source's artifact missing its kind's columns fails the start", async () => {
		await inStore(async (file) => {
			await written(file);
			withDatabase(file, (database) => database.prepare(`UPDATE "${sqlName(AppSources)}" SET version = NULL`).run());
			assert.throws(() => readSelectionStore(file), /npm:@acme\/polls's artifact/);
		});
	});

	it("a record's pending state outside its set fails the start", async () => {
		await inStore(async (file) => {
			await written(file);
			withDatabase(file, (database) =>
				database.prepare(`UPDATE "${sqlName(SourceRecords)}" SET pending = 'later'`).run(),
			);
			assert.throws(() => readSelectionStore(file), new RegExp(`${sqlName(SourceRecords)}: a row: /pending`));
		});
	});
});

describe("readSelectionStore after a crash and a restore", () => {
	it("a commit is read after the writer died by SIGKILL; a write it didn't commit is not", async () => {
		await inStore(async (file) => {
			for (const [when, switches] of [
				["before", [[ids.plugin("pi.ssh"), false]]],
				[
					"after",
					[
						[ids.plugin("pi.ssh"), false],
						[ids.plugin("pi.ports"), true],
					],
				],
			] as const) {
				const child = spawnSync(process.execPath, [...process.execArgv, WRITER, file, when], { timeout: 60_000 });
				assert.equal(child.signal, "SIGKILL", child.stderr.toString());
				assert.deepEqual(readSelectionStore(file).switches, new Map(switches));
			}
		});
	});

	it("a staged restore taken at the start replaces the rows read", async () => {
		const dataDir = await mkdtemp(join(tmpdir(), "pi-roam-selection-restore-"));
		try {
			const file = join(dataDir, "server", "store.sqlite");
			await mkdir(join(dataDir, "server"));
			await on(file, storeFacet, async (host) => {
				const store = await host.get(PluginStateStore, {}, context);
				await store.switch({ switches: [{ plugin: ids.plugin("pi.markdown-documents"), on: false }] }, context);
			});
			const staged = join(stagedDir(dataDir), "server");
			await mkdir(staged, { recursive: true });
			await written(join(staged, "store.sqlite"));
			await writeFile(join(staged, "unrelated"), "");
			await completeStaged(dataDir);
			await takeStaged(dataDir);
			assert.deepEqual(
				readSelectionStore(file).switches,
				new Map([
					[ids.plugin("pi.ssh"), false],
					[ids.plugin("acme.polls"), true],
				]),
			);
		} finally {
			await rm(dataDir, { recursive: true, force: true });
		}
	});
});

/** The writer process `selection-store-writer.ts`. */
const WRITER = fileURLToPath(new URL("./selection-store-writer.ts", import.meta.url));

/** The base's facet's part that serves the store. */
const storeFacet = defineFacet((host) => servePluginStateStore(host, { current: () => true }));

/** Writes, through the base's facet, two switches, and a source and its record through the store's tables. */
async function written(file: string): Promise<void> {
	await on(file, storeFacet, async (host) => {
		const store = await host.get(PluginStateStore, {}, context);
		await store.switch(
			{
				switches: [
					{ plugin: ids.plugin("pi.ssh"), on: false },
					{ plugin: ids.plugin("acme.polls"), on: true },
				],
			},
			context,
		);
	});
	await on(file, sourcesFacet, async (host) => {
		await (await host.get(SourcesWriter, {}, context)).fill(context);
	});
}

/** The SQL name of one of the store's tables. */
function sqlName(table: TableDefinition): string {
	return `${PluginStateStore.name}:${table.name}`;
}

/** The SQL name of the switches table (module-private in the store). */
function switchesName(): string {
	return `${PluginStateStore.name}:pi.plugin-state.switches`;
}

/** Rewrites the catalog record of `table` in the closed store `file`. */
function recordEdit(file: string, table: string, edit: (record: Record<string, unknown>) => Record<string, unknown>) {
	withDatabase(file, (database) => {
		const row = database.prepare("SELECT definition FROM chord_tables WHERE name = ?").get(table);
		assert.ok(row !== undefined, `${table} recorded`);
		const record = JSON.parse(String(row.definition)) as Record<string, unknown>;
		database
			.prepare("UPDATE chord_tables SET definition = ? WHERE name = ?")
			.run(JSON.stringify(edit(record)), table);
	});
}

/** Runs `work` on the closed store `file`, writable; its result. */
function withDatabase<T>(file: string, work: (database: DatabaseSync) => T): T {
	const database = new DatabaseSync(file);
	try {
		return work(database);
	} finally {
		database.close();
	}
}

/** Whether `check` resolved or rejected. */
async function verdictOf(check: () => Promise<unknown>): Promise<"accepted" | "refused"> {
	try {
		await check();
		return "accepted";
	} catch {
		return "refused";
	}
}

/** Whether `check` accepted or threw. */
function verdict(check: () => unknown): "accepted" | "refused" {
	try {
		check();
		return "accepted";
	} catch {
		return "refused";
	}
}

/** Runs `work` with a store file's path in a fresh directory, removed after. */
async function inStore(work: (file: string) => Promise<void>): Promise<void> {
	const dir = await mkdtemp(join(tmpdir(), "pi-roam-selection-store-"));
	try {
		await work(join(dir, "store.sqlite"));
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
}

/**
 * A host on the store file at `file` (as the server opens it) with `facet` loaded, for `work`; closed after it. A host
 * error fails the test unless `onError` takes it.
 */
async function on(
	file: string,
	facet: Facet<PiRoamPrincipal>,
	work: (host: Host<PiRoamPrincipal>) => Promise<void>,
	onError: (error: HostError) => void = (error) => assert.fail(error.kind),
) {
	const store = await openPrivateStore(file, context);
	const host = createHost({
		address: Server(),
		principal: SERVER,
		principalKey: callerKey,
		store,
		onError,
	});
	try {
		await host.load([{ name: "pi.server", facet }], context);
		await work(host);
	} finally {
		await host.close(context);
		await store.close(context);
	}
}
