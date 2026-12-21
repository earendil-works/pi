// `pi-roam migrate` over a data directory (`src/migrate/migrate.ts`, ERNDL-1192): the directory itself never edited
// (a converted, checked copy takes its place, the old one kept beside it, the cache moved over, the backup's upload
// heads left out); a dry run changes nothing and leaves no copy; a refusal changes nothing; a swap cut off is finished
// by the next run; and the reset build's start refuses a pre-reset directory (`pre-reset-check.ts`).

import assert from "node:assert/strict";
import { lstat, mkdir, readdir, readFile, readlink, rename, symlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, it } from "node:test";
import { migrateDataDir } from "../../src/migrate/migrate.ts";
import { refusePreResetData } from "../../src/migrate/pre-reset-check.ts";
import { caseFolder, catalogOf, preResetStore, recordTable } from "./fixture.ts";

const NOW = new Date("2026-12-21T15:30:12Z");
const BACKUP = ".pre-reset-20261221-153012";

let root: string;
let data: string;
beforeEach(async () => {
	root = await caseFolder();
	data = join(root, "data");
	await mkdir(join(data, "server"), { recursive: true });
	const server = await preResetStore(join(data, "server", "store.sqlite"));
	recordTable(server, "pi.tools.coding-store", "pi.tools.coding");
	server.close();
	await mkdir(join(data, "workers", "s1"), { recursive: true });
	(await preResetStore(join(data, "workers", "s1", "store.sqlite"))).close();
	await mkdir(join(data, "cache", "node"), { recursive: true });
	await writeFile(join(data, "cache", "node", "x"), "cached");
	await mkdir(join(data, "backup", "target"), { recursive: true });
	await writeFile(join(data, "backup", "target", "server-d.json"), "{}");
	await writeFile(join(data, "backup", "paused.json"), "{}");
	await mkdir(join(data, "plugin-sources"));
	await symlink(join(data, "plugin-copies", "c"), join(data, "plugin-sources", "s"));
});

/** The Chord store schema and the coding table's version of the store at `path`. */
function storeOf(path: string): { schema: unknown; coding: unknown } {
	const db = new DatabaseSync(path, { readOnly: true });
	try {
		const schema = db.prepare("SELECT version FROM chord_store_schema").get()?.version;
		return { schema, coding: catalogOf(db, "pi.tools.coding-store:pi.tools.coding")?.version };
	} finally {
		db.close();
	}
}

describe("a run", () => {
	it("puts a converted, checked copy in the directory's place and keeps the old one beside it", async () => {
		const report = await migrateDataDir(data, { dryRun: false, now: NOW });
		assert.equal(report.backup, `${data}${BACKUP}`);
		assert.deepEqual(storeOf(join(data, "server", "store.sqlite")), { schema: 4, coding: 1 });
		assert.deepEqual(storeOf(join(data, "workers", "s1", "store.sqlite")).schema, 4);
		assert.deepEqual(storeOf(join(report.backup!, "server", "store.sqlite")), { schema: 3, coding: 2 });
		assert.deepEqual((await readdir(root)).sort(), ["data", `data${BACKUP}`]);
	});

	it("moves the cache over, leaves the backup's upload heads out and copies links as links", async () => {
		await migrateDataDir(data, { dryRun: false, now: NOW });
		assert.equal(await readFile(join(data, "cache", "node", "x"), "utf8"), "cached");
		assert.deepEqual(await readdir(join(data, "backup")), ["paused.json"]);
		assert.equal(await readlink(join(data, "plugin-sources", "s")), join(data, "plugin-copies", "c"));
	});

	it("finishes a swap a crash cut off: the copy marked complete, the directory gone", async () => {
		await migrateDataDir(data, { dryRun: false, now: NOW });
		// As if the run stopped right after renaming the directory: the converted copy, marked, not in place yet.
		await rename(data, `${data}.migrating`);
		await writeFile(join(`${data}.migrating`, ".migrated"), "");
		const report = await migrateDataDir(data, { dryRun: false });
		assert.deepEqual(report, { stores: [], backup: undefined });
		assert.deepEqual(storeOf(join(data, "server", "store.sqlite")).schema, 4);
		await assert.rejects(lstat(join(data, ".migrated")));
	});
});

describe("changing nothing", () => {
	it("a dry run converts and checks the copy, then removes it: the directory stays as it was", async () => {
		const report = await migrateDataDir(data, { dryRun: true });
		assert.equal(report.backup, undefined);
		assert.ok(report.stores.some(({ lines }) => lines.some((line) => line.includes("pi.tools.coding"))));
		assert.deepEqual(storeOf(join(data, "server", "store.sqlite")), { schema: 3, coding: 2 });
		assert.deepEqual(await readdir(root), ["data"]);
	});

	it("a refusal leaves the directory as it was and no copy", async () => {
		const db = new DatabaseSync(join(data, "server", "store.sqlite"));
		db.prepare("UPDATE chord_tables SET definition = json_set(definition, '$.fingerprint', 'unknown')").run();
		db.close();
		await assert.rejects(migrateDataDir(data, { dryRun: false }), /which the pre-reset build does not have/);
		assert.deepEqual(await readdir(root), ["data"]);
		assert.deepEqual(storeOf(join(data, "server", "store.sqlite")).schema, 3);
	});

	it("refuses a directory with a restore staged in it", async () => {
		await mkdir(join(data, "staged"));
		await assert.rejects(migrateDataDir(data, { dryRun: false }), /holds data staged by a restore/);
	});

	it("refuses a directory that holds no Pi's data", async () => {
		await assert.rejects(migrateDataDir(join(root, "none"), { dryRun: false }), /holds no Pi's data/);
	});
});

describe("the reset build's start", () => {
	it("refuses a pre-reset directory before opening anything, and starts on a converted one", async () => {
		assert.throws(() => refusePreResetData(data), /convert it first with pi-roam migrate/);
		await migrateDataDir(data, { dryRun: false, now: NOW });
		refusePreResetData(data);
		refusePreResetData(join(root, "none"));
	});
});
