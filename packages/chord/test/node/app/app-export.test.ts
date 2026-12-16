// Tests of `startServer`'s export, import and delete per address (slice 13 §5): documents, tables and files round-trip
// with the server's records and rows belonging to the address; an existing address refused unless replaced; an export
// holds the address's worker lock.

import { existsSync } from "node:fs";
import { mkdir, readdir, stat, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { arr, local, method, obj, str } from "../../../src/contracts/index.ts";
import { ChordError } from "../../../src/data/index.ts";
import { invalid } from "../../../src/data/internal.ts";
import { addressParam, HostData } from "../../../src/node/app/data.ts";
import { rejection } from "../../support.ts";
import { writePlugin } from "../plugins/support.ts";
import { NOTES_PLUGIN, Notes, Project, tempDir, testApp, WORKER_ENTRY } from "./support.ts";

/** The meta plugin's server object (`META_PLUGIN`), declared again for the tests (contracts are data). */
const MetaStore = local("test.meta-store", {
	version: 1,
	params: {},
	members: {
		set: method(obj({ id: str(), title: str(), label: str() })),
		get: method(str(), obj({ title: str(), labels: arr(str()) })),
	},
});

/** A plugin keeping data about projects on the server: a document and table rows keyed by the project's address. */
const META_PLUGIN: Readonly<Record<string, string>> = {
	"server.ts": [
		'import { arr, defineFacet, defineDocument, defineTable, eq, host, hostKind, local, method, obj, query, str } from "@test/app/v1";',
		'const Project = hostKind("project", { id: str() });',
		'const Meta = defineDocument("test.meta", { schema: obj({ title: str() }), version: 1, initial: () => ({ title: "" }), keyed: Project, persist: true, checkpointWhen: () => false });',
		'const Labels = defineTable("test.labels", { version: 1, columns: { project: host(Project), label: str() }, key: ["project", "label"] });',
		'const MetaStore = local("test.meta-store", { version: 1, params: {}, members: { set: method(obj({ id: str(), title: str(), label: str() })), get: method(str(), obj({ title: str(), labels: arr(str()) })) } });',
		"export default defineFacet((h) => h.serve(MetaStore, (_params, self) => {",
		"	const meta = self.document(Meta);",
		"	const labels = self.table(Labels);",
		"	return {",
		"		set: async ({ id, title, label }, ctx) => { await self.tx(async (tx) => { (await tx.draft(meta, Project({ id }))).title = title; tx.put(labels, { project: Project({ id }), label }); }, ctx); return null; },",
		'		get: async (id, ctx) => ({ title: (await meta.get(Project({ id }), ctx))?.title ?? "", labels: (await labels.page(query(Labels).where((t) => eq(t.project, Project({ id }))), 10, ctx)).items.map((row) => row.label) }),',
		"	};",
		"}));",
	].join("\n"),
};

describe("export and import per address", () => {
	it('exports a running worker\'s data without stopping it: the worker packs its own store (decision "App kit naming and export")', async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		const { app } = await testApp({ root, withWorkers: true });
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		await notes.write("before", context);
		const workers = app.workers.get("project")!;
		const state = () =>
			(workers.state.value as Record<string, { status: string; pid?: number } | undefined>)["project|p1"];
		const pid = state()!.pid;
		const exporting = app.exportData(Project({ id: "p1" }), join(base, "p1.tar"), context);
		// The worker goes on meanwhile: a write during the export.
		await notes.write("during", context);
		await exporting;
		expect(state()).toMatchObject({ status: "running", pid });
		expect(notes.text.value).toBe("during");
		await notes.write("after", context);
		await app.importData(join(base, "p1.tar"), Project({ id: "p2" }), context);
		const copy = await app.host.get(Notes, { id: "p2" }, context);
		// One consistent point: before or during, never after.
		expect(["before", "during"]).toContain(copy.text.value);
		copy.release();
		notes.release();
		await app.close(context);
	});

	it("refuses the worker's data object to any principal but the server's", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		const { app } = await testApp({ root, withWorkers: true });
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		const refused = await rejection(
			app.host.root(async (ctx) => ctx.get(HostData, { address: addressParam(Project({ id: "p1" })) }), context, {
				principal: { kind: "owner" },
			}),
		);
		expect(refused).toMatchObject({ code: "forbidden" });
		notes.release();
		await app.close(context);
	});

	it("exports without a worker under its lock: a hold arriving meanwhile starts the worker after it (review M1)", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		const { app, dataDir } = await testApp({ root, withWorkers: true });
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		await notes.write("one", context);
		notes.release();
		const workers = app.workers.get("project")!;
		await workers.stop(Project({ id: "p1" }), context);
		await workers.retry(Project({ id: "p1" }), context);
		// A large file makes the pack take a while.
		const files = join(dataDir, "workers", "project", "project%7Cp1", "files");
		await mkdir(files, { recursive: true });
		await writeFile(join(files, "big.bin"), new Uint8Array(200 * 1024 * 1024));
		const status = () =>
			(workers.state.value as Record<string, { status: string } | undefined>)["project|p1"]?.status;
		expect(status()).toBeUndefined();
		const archive = join(base, "p1.tar");
		let done = false;
		const exporting = app.exportData(Project({ id: "p1" }), archive, context).then(() => {
			done = true;
		});
		await new Promise((resolve) => setTimeout(resolve, 50));
		const holder = app.host.get(Notes, { id: "p1" }, context);
		let heldWhileExporting = false;
		let ranWhileExporting = false;
		while (!done) {
			heldWhileExporting ||= status() === "starting";
			// The archive is renamed into place under the lock; the export resolves only after its cleanup, so a worker
			// running before that is fine, one running before the archive is there is not.
			ranWhileExporting ||= status() === "running" && !existsSync(archive);
			await new Promise((resolve) => setTimeout(resolve, 5));
		}
		await exporting;
		const ref = await holder;
		expect([heldWhileExporting, ranWhileExporting]).toEqual([true, false]);
		expect(ref.text.value).toBe("one");
		ref.release();
		await app.close(context);
	});

	it("leaves a failed address failed after an export (recheck N5)", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		let failing = false;
		const { app } = await testApp({
			root,
			workers: [
				{
					kind: Project,
					entry: WORKER_ENTRY,
					execArgv: ["--conditions=source", "--experimental-strip-types", "--no-warnings"],
					start: () => {
						if (failing) throw new Error("no start today");
						return {};
					},
					authorize: () => true,
				},
			],
		});
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		await notes.write("kept", context);
		notes.release();
		const workers = app.workers.get("project")!;
		await workers.stop(Project({ id: "p1" }), context);
		await workers.retry(Project({ id: "p1" }), context);
		failing = true;
		const status = () =>
			(workers.state.value as Record<string, { status: string } | undefined>)["project|p1"]?.status;
		const hold = app.host.hold(Notes, { id: "p1" }, context);
		while (status() !== "failed") await new Promise((resolve) => setTimeout(resolve, 5));
		await app.exportData(Project({ id: "p1" }), join(base, "p1.tar"), context);
		expect(status()).toBe("failed");
		hold.release();
		await app.close(context);
	});

	it("round-trips a worker's documents, tables and files; refuses an existing address", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		const { app, dataDir } = await testApp({ root, withWorkers: true });
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		await notes.write("buy milk", context);
		expect(await notes.visit("/", context)).toBe(1);
		const file = await notes.attach("a file of p1", context);
		notes.release();
		const archive = join(base, "p1.tar");
		await app.exportData(Project({ id: "p1" }), archive, context);
		expect((await stat(archive)).mode & 0o777).toBe(0o600);
		await expect(app.importData(archive, Project({ id: "p1" }), context)).rejects.toThrow(
			"has data (its worker runs)",
		);
		await app.importData(archive, Project({ id: "p2" }), context);
		const copy = await app.host.get(Notes, { id: "p2" }, context);
		expect(copy.text.value).toBe("buy milk");
		expect(await copy.visit("/", context)).toBe(2);
		expect(await copy.file(file, context)).toBe("a file of p1");
		expect(await readdir(join(dataDir, "workers", "project"))).toEqual(["project%7Cp1", "project%7Cp2"]);
		copy.release();
		// The exported address goes on: its next hold starts its worker again.
		const again = await app.host.get(Notes, { id: "p1" }, context);
		expect(again.text.value).toBe("buy milk");
		again.release();
		await app.close(context);
		// Another app refuses the archive.
		const other = await testApp({ name: "other-app", withWorkers: true });
		await expect(other.app.importData(archive, Project({ id: "p1" }), context)).rejects.toThrow(
			'an archive of "chord-test", not "other-app"',
		);
		await other.app.close(context);
	});

	it("carries the server's records and rows of the address: copied, refused, replaced and deleted with it", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		await writePlugin(root, "meta", META_PLUGIN);
		const { app, dataDir } = await testApp({ root, withWorkers: true });
		const meta = await app.host.get(MetaStore, {}, context);
		const notes = await app.host.get(Notes, { id: "p1" }, context);
		await notes.write("buy milk", context);
		notes.release();
		await meta.set({ id: "p1", title: "first", label: "red" }, context);
		const archive = join(base, "p1.tar");
		await app.exportData(Project({ id: "p1" }), archive, context);
		// A copy under p2: the worker's data and the server's, rewritten to p2.
		await app.importData(archive, Project({ id: "p2" }), context);
		expect(await meta.get("p2", context)).toEqual({ title: "first", labels: ["red"] });
		// p3 has server data only: refused by the server, no directory left.
		await meta.set({ id: "p3", title: "other", label: "blue" }, context);
		await expect(app.importData(archive, Project({ id: "p3" }), context)).rejects.toThrow(
			"project|p3 has data in this store",
		);
		expect(await readdir(join(dataDir, "workers", "project"))).toEqual(["project%7Cp1", "project%7Cp2"]);
		// Replaced explicitly: the worker's directory and the server's data.
		await meta.set({ id: "p2", title: "changed", label: "green" }, context);
		await expect(app.importData(archive, Project({ id: "p2" }), context)).rejects.toThrow("exists already");
		await app.importData(archive, Project({ id: "p2" }), context, { existing: "replace" });
		expect(await meta.get("p2", context)).toEqual({ title: "first", labels: ["red"] });
		const copy = await app.host.get(Notes, { id: "p2" }, context);
		expect(copy.text.value).toBe("buy milk");
		copy.release();
		// Deleted: refused while its worker runs; then the directory and the server's data go.
		await expect(app.deleteData(Project({ id: "p2" }), context)).rejects.toThrow("stop its worker first");
		await app.workers.get("project")!.stop(Project({ id: "p2" }), context);
		await app.deleteData(Project({ id: "p2" }), context);
		expect(await meta.get("p2", context)).toEqual({ title: "", labels: [] });
		expect(await readdir(join(dataDir, "workers", "project"))).toEqual(["project%7Cp1"]);
		expect(await meta.get("p1", context)).toEqual({ title: "first", labels: ["red"] });
		meta.release();
		await app.close(context);
	});

	it("orders an import and a delete around the server's one commit: undone before it, kept after an unknown outcome", async () => {
		const base = await tempDir();
		const root = join(base, "plugins");
		await writePlugin(root, "notes", NOTES_PLUGIN);
		await writePlugin(root, "meta", META_PLUGIN);
		const { app, dataDir } = await testApp({ root, withWorkers: true });
		const projects = join(dataDir, "workers", "project");
		const textOf = async (id: string) => {
			const notes = await app.host.get(Notes, { id }, context);
			const text = notes.text.value;
			notes.release();
			await app.workers.get("project")!.stop(Project({ id }), context);
			return text;
		};
		for (const id of ["p1", "p2"]) {
			const notes = await app.host.get(Notes, { id }, context);
			await notes.write(`notes of ${id}`, context);
			notes.release();
			await app.workers.get("project")!.stop(Project({ id }), context);
		}
		const archive = join(base, "p1.tar");
		await app.exportData(Project({ id: "p1" }), archive, context);
		const host = app.host as {
			importHostData: typeof app.host.importHostData;
			deleteHostData: typeof app.host.deleteHostData;
		};
		const importHostData = host.importHostData.bind(app.host);
		const deleteHostData = host.deleteHostData.bind(app.host);
		// The server refuses: the renames are undone, the old directory is back, nothing is left beside it.
		host.importHostData = async () => {
			throw invalid("args", "refused by the server");
		};
		await expect(app.importData(archive, Project({ id: "p2" }), context, { existing: "replace" })).rejects.toThrow(
			"refused by the server",
		);
		expect(await readdir(projects)).toEqual(["project%7Cp1", "project%7Cp2"]);
		expect(await textOf("p2")).toBe("notes of p2");
		// An unknown outcome: nothing is undone (the new directory in place, the old one aside), and it says so.
		host.importHostData = async () => {
			throw new ChordError({ code: "unavailable", reason: "storage_failed", message: "store: storage failed" });
		};
		await expect(app.importData(archive, Project({ id: "p2" }), context, { existing: "replace" })).rejects.toThrow(
			"unknown outcome; nothing was undone",
		);
		expect((await readdir(projects)).filter((name) => name.includes(".aside-"))).toHaveLength(1);
		host.importHostData = importHostData;
		expect(await textOf("p2")).toBe("notes of p1");
		// A delete commits on the server first: refused there, the directory stays.
		host.deleteHostData = async () => {
			throw invalid("args", "refused by the server");
		};
		await expect(app.deleteData(Project({ id: "p1" }), context)).rejects.toThrow("refused by the server");
		expect(await readdir(projects)).toContain("project%7Cp1");
		host.deleteHostData = deleteHostData;
		// A directory whose server part is gone already (a crash between the two): a repeated delete removes it.
		await app.host.deleteHostData(Project({ id: "p1" }), context);
		await app.deleteData(Project({ id: "p1" }), context);
		expect(await readdir(projects)).not.toContain("project%7Cp1");
		await app.close(context);
	});
});
