// `pi-roam migrate`'s conversion of one store (`src/migrate/convert-store.ts`, ERNDL-1192), on stores written as the
// pre-reset build recorded them (`fixture.ts`) and judged by the frozen manifests: each table of a reset definition at
// the reset's version 1 and fingerprint (cells, `$v`, indexes), the renamed and dropped tables, values in an older
// shape migrated first, documents and job runs renumbered, leftovers dropped and another plugin's records kept, the
// things layer's own stamps (summaries, request forms, provider sources), the outbox emptied; and every refusal,
// nothing written. Each converted store passes the reset's check (`check-store.ts`) once Chord gave it its schema.

import assert from "node:assert/strict";
import { join } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { openPrivateStore } from "../../src/files.ts";
import { checkStore } from "../../src/migrate/check-store.ts";
import { convertStore, Refusal } from "../../src/migrate/convert-store.ts";
import { PRERESET } from "../../src/migrate/prereset.ts";
import { RESET } from "../../src/migrate/reset.ts";
import { caseFolder, catalogOf, preResetStore, recordDocument, recordTable, rowsOf } from "./fixture.ts";

const manifests = { pre: PRERESET, target: RESET };
const THINGS = "pi.things.store";

let path: string;
let db: DatabaseSync;
beforeEach(async () => {
	path = join(await caseFolder(), "store.sqlite");
	db = await preResetStore(path);
});

/** Converts the case's store, gives it the reset's schema through Chord, and answers the reset check's problems. */
async function converted(): Promise<{ lines: readonly string[]; problems: string[] }> {
	const { lines } = convertStore(db, manifests);
	db.close();
	await (await openPrivateStore(path, context)).close(context);
	db = new DatabaseSync(path);
	return { lines, problems: checkStore(db, RESET) };
}

describe("tables", () => {
	it("records each table of a reset definition at the reset's version and fingerprint, its rows and cells stamped 1", async () => {
		const sql = recordTable(db, "pi.sessions.store", "pi.sessions.settings", [settingsRow("s1", 2)]);
		const { problems } = await converted();
		assert.deepEqual(problems, []);
		const entry = RESET.tables["pi.sessions.settings"]!;
		assert.deepEqual(
			{ version: catalogOf(db, sql)?.version, fingerprint: catalogOf(db, sql)?.fingerprint },
			{ version: 1, fingerprint: entry.fingerprint },
		);
		const [row] = rowsOf(db, sql);
		assert.deepEqual({ v: row!.$v, location: row!.location$v }, { v: 1, location: 1 });
	});

	it("brings a json cell stored below its column's newest pre-reset version to that shape first", async () => {
		const ticks = {
			version: 3,
			ticks: [{ name: "edit", for: "all", atLeast: { people: "editor", agents: "editor" }, gives: [] }],
			override: false,
		};
		const sql = recordTable(db, THINGS, "pi.things.kind-forms", [
			{ kind: "acme.note", version: 0, fingerprint: "", ticks, ticks$v: 1 },
		]);
		assert.deepEqual((await converted()).problems, []);
		const [row] = rowsOf(db, sql);
		assert.deepEqual(JSON.parse(row!.ticks as string), {
			...ticks,
			ticks: [{ ...ticks.ticks[0], here: false }],
			placeAtLeast: null,
		});
	});

	it("renames the secrets table to records with its indexes, the pending secret writes moved in uncommitted", async () => {
		recordTable(db, THINGS, "pi.things.secrets", [{ token: "a", thing: "t1", $v: 3 }]);
		recordTable(db, THINGS, "pi.things.pending-secrets", [{ token: "b", thing: "t2" }]);
		assert.deepEqual((await converted()).problems, []);
		const records = `${THINGS}:pi.things.records`;
		assert.equal(catalogOf(db, `${THINGS}:pi.things.secrets`), undefined);
		assert.equal(catalogOf(db, `${THINGS}:pi.things.pending-secrets`), undefined);
		assert.deepEqual(
			rowsOf(db, records).map(({ token, committed, owner }) => ({ token, committed, owner })),
			[
				{ token: "a", committed: 1, owner: "pi.secrets" },
				{ token: "b", committed: 0, owner: "pi.secrets" },
			],
		);
		const indexes = db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'index' AND tbl_name = ?")
			.all(records)
			.map((r) => r.name);
		assert.deepEqual(
			indexes.sort(),
			Object.keys(RESET.tables["pi.things.records"]!.indexes)
				.map((i) => `${records}:${i}`)
				.sort(),
		);
	});

	it("drops the workspaces' index the reset dropped", async () => {
		const sql = recordTable(db, THINGS, "pi.things.workspaces");
		assert.deepEqual((await converted()).problems, []);
		const index = db.prepare("SELECT name FROM sqlite_master WHERE name = ?").get(`${sql}:archived_children`);
		assert.equal(index, undefined);
		assert.equal(catalogOf(db, sql)?.indexes.archived_children, undefined);
	});

	it("adds the invites' index the reset added", async () => {
		const sql = recordTable(db, THINGS, "pi.things.invites");
		assert.deepEqual((await converted()).problems, []);
		const index = db.prepare("SELECT sql FROM sqlite_master WHERE name = ?").get(`${sql}:by_used_expiry`)?.sql;
		assert.equal(index, `CREATE INDEX "${sql}:by_used_expiry" ON "${sql}" ("used", "expiresAt", "invite")`);
		assert.deepEqual(catalogOf(db, sql)?.indexes.by_used_expiry, ["used", "expiresAt", "invite"]);
	});

	it("drops markdown documents' versions and Pi Roam's leftovers; another plugin's table stays as it is", async () => {
		recordTable(db, "pi.markdown-documents.store", "pi.markdown-documents.versions", [
			{ document: "d", version: 1, markdown: "x", writtenAt: 1 },
		]);
		const leftover = { ...PRERESET.tables["pi.coding.starter"]!, version: 1 };
		recordTable(db, "pi.notes.store", "pi.notes.rows", [], leftover);
		const own = recordTable(db, "acme.store", "acme.rows", [], { ...leftover, version: 2 }, 2);
		const { lines, problems } = await converted();
		assert.deepEqual(problems, []);
		assert.ok(lines.some((line) => line.includes("pi.markdown-documents.versions (dropped by the reset; 1 rows)")));
		assert.equal(catalogOf(db, "pi.notes.store:pi.notes.rows"), undefined);
		assert.equal(catalogOf(db, own)?.version, 2, "another plugin's record kept");
	});
});

describe("refusals", () => {
	it("refuses a table behind the pre-reset build, saying to start that build first, and writes nothing", () => {
		const entry = PRERESET.tables["pi.tools.coding"]!;
		recordTable(db, "pi.tools.coding-store", "pi.tools.coding", [], { ...entry, fingerprint: entry.older["1"]! }, 1);
		assert.throws(
			() => convertStore(db, manifests),
			(error: unknown) =>
				error instanceof Refusal && /start this Pi once with the pre-reset build/.test(error.message),
		);
		assert.equal(catalogOf(db, "pi.tools.coding-store:pi.tools.coding")?.version, 1);
	});

	it("refuses a table recorded with a fingerprint the pre-reset build does not have", () => {
		const entry = PRERESET.tables["pi.tools.coding"]!;
		recordTable(db, "pi.tools.coding-store", "pi.tools.coding", [], { ...entry, fingerprint: "0000000000000000" });
		assert.throws(() => convertStore(db, manifests), /which the pre-reset build does not have/);
	});

	it("refuses a store at another Chord store schema", () => {
		db.prepare("UPDATE chord_store_schema SET version = 4").run();
		assert.throws(() => convertStore(db, manifests), /not the pre-reset build's 3/);
	});

	it("refuses a document above its definition's pre-reset version", () => {
		recordDocument(db, {
			owner: "pi.mcp.store",
			kind: "pi.mcp.servers",
			key: "s",
			version: 7,
			fingerprint: "x",
			value: {},
		});
		assert.throws(() => convertStore(db, manifests), /which the pre-reset build does not have/);
	});
});

describe("documents", () => {
	it("migrates a document stored below its newest pre-reset version, then renumbers it to the reset's", async () => {
		const id = recordDocument(db, {
			owner: "pi.mcp.store",
			kind: "pi.mcp.servers",
			key: "s",
			version: 5,
			fingerprint: "old",
			value: { transport: null, alias: "", source: "", token: "", retired: [] },
		});
		assert.deepEqual((await converted()).problems, []);
		const record = db.prepare("SELECT version, fingerprint FROM chord_documents WHERE id = ?").get(id);
		assert.deepEqual({ ...record }, { version: 1, fingerprint: RESET.documents["pi.mcp.servers"]!.fingerprint });
		const base = db.prepare("SELECT version, content FROM chord_revisions WHERE document_id = ?").get(id)!;
		assert.equal(base.version, 1);
		assert.equal(JSON.parse(base.content as string).life, "legacy");
	});

	it("drops a leftover Chord document of Pi Roam's and keeps another plugin's", async () => {
		const gone = recordDocument(db, {
			owner: "pi.radius.sign-in",
			kind: "pi.radius.account",
			version: 1,
			fingerprint: "f",
			value: {},
		});
		const kept = recordDocument(db, {
			owner: "acme.store",
			kind: "acme.hosts",
			version: 3,
			fingerprint: "f",
			value: {},
		});
		await converted();
		assert.equal(db.prepare("SELECT 1 FROM chord_documents WHERE id = ?").get(gone), undefined);
		assert.equal(db.prepare("SELECT version FROM chord_documents WHERE id = ?").get(kept)?.version, 3);
	});

	it("drops the runs of a job the reset removed and renumbers a kept job's", async () => {
		const job = PRERESET.jobs["pi.things.place-request"]!;
		const kept = recordDocument(db, {
			owner: "pi.things.store",
			namespace: "chord.jobs",
			kind: "pi.things.place-request",
			key: "r",
			version: 1,
			fingerprint: "chord.job-run.1",
			value: { version: job.version, fingerprint: job.fingerprint, args: {} },
		});
		const gone = recordDocument(db, {
			owner: "pi.things.store",
			namespace: "chord.jobs",
			kind: "pi.things.deliver-request",
			key: "r",
			version: 1,
			fingerprint: "chord.job-run.1",
			value: { version: 3, fingerprint: PRERESET.jobs["pi.things.deliver-request"]!.fingerprint, args: {} },
		});
		await converted();
		const run = JSON.parse(
			db.prepare("SELECT content FROM chord_revisions WHERE document_id = ?").get(kept)!.content as string,
		);
		assert.deepEqual(
			{ version: run.version, fingerprint: run.fingerprint },
			{ version: 1, fingerprint: RESET.jobs["pi.things.place-request"]!.fingerprint },
		);
		assert.equal(db.prepare("SELECT 1 FROM chord_documents WHERE id = ?").get(gone), undefined);
	});
});

describe("the things layer's stamps", () => {
	it("rewrites a sign-in provider's sources, key and cell together, to plugins' named sources", async () => {
		const sql = recordTable(db, THINGS, "pi.things.persons", [
			{
				person: "p1",
				name: "a",
				owner: 0,
				madeBy: { kind: "provider", name: "enrollment/pi.radius" },
				madeByKey: "provider/enrollment/pi.radius",
			},
			{
				person: "p2",
				name: "b",
				owner: 0,
				madeBy: { kind: "provider", name: "github" },
				madeByKey: "provider/github",
			},
		]);
		assert.deepEqual((await converted()).problems, []);
		assert.deepEqual(
			rowsOf(db, sql).map(({ madeBy, madeByKey }) => ({ madeBy: JSON.parse(madeBy as string), madeByKey })),
			[
				{
					madeBy: { kind: "plugin", plugin: "pi.things", name: "enrollment/pi.radius" },
					madeByKey: "plugin/pi.things/enrollment/pi.radius",
				},
				{ madeBy: { kind: "plugin", plugin: "pi.sign-in", name: "github" }, madeByKey: "plugin/pi.sign-in/github" },
			],
		);
	});

	it("renumbers the session summary's recorded form and rows, an older row's summary migrated", async () => {
		const pre = PRERESET.workspaceKinds["pi.sessions.session"]!.summary!;
		const forms = recordTable(db, THINGS, "pi.things.kind-forms", [
			{ kind: "pi.sessions.session", version: pre.version, fingerprint: pre.fingerprint, ticks: null },
		]);
		const workspaces = recordTable(db, THINGS, "pi.things.workspaces", [
			workspaceRow("w1", { run: "idle", busy: 0, answeredAt: 1 }, 1),
			workspaceRow("w2", { run: "idle", busy: 0, answeredAt: 2, main: "7" }, 2),
		]);
		assert.deepEqual((await converted()).problems, []);
		assert.deepEqual(
			{ ...db.prepare(`SELECT version, fingerprint FROM "${forms}"`).get() },
			RESET.workspaceKinds["pi.sessions.session"]!.summary,
		);
		assert.deepEqual(
			rowsOf(db, workspaces).map(({ summary, summaryVersion }) => ({
				summary: JSON.parse(summary as string),
				summaryVersion,
			})),
			[
				{ summary: { run: "idle", busy: 0, answeredAt: 1, main: "1" }, summaryVersion: 1 },
				{ summary: { run: "idle", busy: 0, answeredAt: 2, main: "7" }, summaryVersion: 1 },
			],
		);
	});

	it("empties the outbox: its commits name pre-reset versions", async () => {
		db.prepare("INSERT INTO chord_outbox (seq, format, next_id, writes) VALUES (1, 1, 2, '[]')").run();
		db.prepare("UPDATE chord_meta SET last_seq = 9").run();
		await converted();
		assert.equal(db.prepare("SELECT count(*) n FROM chord_outbox").get()?.n, 0);
		assert.equal(db.prepare("SELECT outbox_floor FROM chord_meta").get()?.outbox_floor, 9);
	});
});

describe("Durable's records of Pi Roam's definitions", () => {
	it("renumbers a reporter task, and refuses a live one below its pre-reset version", () => {
		const tasks = recordTable(db, "pi.harness.durable", "tasks", [
			{
				id: 1,
				conversation_id: 1,
				kind: "pi.subagents.reporter",
				status: "sleeping",
				abort_requested: 0,
				background: 0,
				record: { version: 2 },
			},
		]);
		assert.throws(() => convertStore(db, manifests), /finish it with the pre-reset build first/);
		db.prepare(`UPDATE "${tasks}" SET status = 'terminal'`).run();
		convertStore(db, manifests);
		assert.equal(JSON.parse(rowsOf(db, tasks)[0]!.record as string).version, 1);
	});
});

/** A settings row of conversation `conversation` with its location cell at version `version`. */
function settingsRow(conversation: string, version: number) {
	return {
		...blankRow("pi.sessions.settings"),
		agentThing: "a",
		conversation,
		location: { machine: "m", folder: "/f" },
		location$v: version,
	};
}

/** A workspace line `workspace` of a session with `summary` at `version`. */
function workspaceRow(workspace: string, summary: unknown, version: number) {
	return {
		...blankRow("pi.things.workspaces"),
		workspace,
		kind: "pi.sessions.session",
		madeBy: { kind: "manual" },
		summary,
		summaryVersion: version,
	};
}

/** A row of pre-reset table `table` with every column blank: `null` where optional, else an empty value of its type. */
function blankRow(table: string): Record<string, unknown> {
	const row: Record<string, unknown> = {};
	for (const [column, record] of Object.entries(PRERESET.tables[table]!.columns)) {
		row[column] = record.optional ? null : record.type === "json" ? {} : record.type === "str" ? "" : 0;
	}
	return row;
}
