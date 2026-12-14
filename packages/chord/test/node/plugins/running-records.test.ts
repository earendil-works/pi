// Tests of the running records (`running-records.ts`): a facet's record compared with disk at once and at every change
// the file watcher reports, both ways (an edit differs, its revert does not); a file gone; the plugin folder's files
// (an asset added or removed anywhere in it, `node_modules` aside); the listing of a shared directory a copied file
// lies in (`shared/foo.ts` beside `shared/foo/index.ts`); a link retargeted; a record replaced keeping its files'
// states; an installed root's record never compared; a facet shipped without a record; what a dropped record let go; a
// build's view, where its start did not show a part or the part changed by its end; a copied file's folder outside
// every target (no part of the view); and a folder's files when a scan meets an asset removed between a listing and its
// stat, or a listing without a descriptor.

import { mkdir, realpath, rm, symlink, unlink, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import { FileWatcher } from "../../../src/node/files/file-watcher.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import type { BuiltFacet } from "../../../src/node/plugins/build.ts";
import type { Plugin } from "../../../src/node/plugins/discover.ts";
import { type RunningRecord, RunningRecords, viewOf } from "../../../src/node/plugins/running-records.ts";
import { tempRoot, writeFiles } from "./support.ts";

/** The hash of `text`'s bytes. */
function hashOf(text: string): string {
	return contentHash(new TextEncoder().encode(text));
}

/** A file watcher over tree `root` with running records on it, its changes passed to them. */
async function recordsOver(root: string) {
	let records: RunningRecords | undefined;
	const files = new FileWatcher({
		changed: (changes) => records?.changed(changes),
		failed: () => {},
		unread: () => {},
	});
	records = new RunningRecords(files);
	files.watchTree(root);
	await files.scannedOver(root, context);
	/** A sweep, then whether facet `key` differs. */
	const differs = async (key: string) => {
		await files.sweep(context);
		return records.differs(key);
	};
	return { files, records, differs };
}

/** Plugin `name` in `root`, a directory plugin with a worker facet. */
function pluginIn(root: string, name: string): Plugin {
	return {
		name,
		dir: join(root, name),
		root,
		repo: join(root, name),
		required: false,
		layout: "directory",
		facets: { worker: join(root, name, "worker.ts") },
		package: undefined,
	};
}

/**
 * A record of `plugin` built from `inputs` (path to text as read), copying `copied` and through `links`, as the
 * watcher's layout is now (its build's start and end alike).
 */
function recordOf(
	files: FileWatcher,
	plugin: Plugin,
	inputs: Readonly<Record<string, string>>,
	extra: { readonly copied?: readonly string[]; readonly links?: readonly string[]; readonly watched?: boolean } = {},
): RunningRecord {
	const built: BuiltFacet = {
		kind: "script",
		plugin: plugin.name,
		facet: "worker",
		source: "",
		digest: "",
		inputs: Object.entries(inputs).map(([file, text]) => ({ file, hash: hashOf(text) })),
		copied: extra.copied ?? [],
		tops: [],
		links: extra.links ?? [],
		assets: [],
	};
	return {
		plugin,
		inputs: new Map(built.inputs.map(({ file, hash }) => [file, hash])),
		copied: built.copied,
		tops: [],
		links: built.links,
		since: 1,
		view: viewOf(plugin, built, files.layout(), files.layout()),
		watched: extra.watched ?? true,
	};
}

describe("a record compared with disk", () => {
	it("differs while a file holds other bytes or is gone, and is the same again at its revert", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one" });
		const { files, records, differs } = await recordsOver(root);
		const plugin = pluginIn(root, "p");
		const file = join(root, "p", "worker.ts");
		records.set("p/worker", recordOf(files, plugin, { [file]: "one" }));
		expect(await differs("p/worker")).toBe(false);
		await writeFile(file, "two");
		expect(await differs("p/worker")).toBe(true);
		await writeFile(file, "one");
		expect(await differs("p/worker")).toBe(false);
		await rm(file);
		expect(await differs("p/worker")).toBe(true);
		await writeFile(file, "one");
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("differs while a file was added or removed anywhere in the plugin's folder (node_modules aside)", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one", "p/assets/logo.svg": "<svg/>" });
		const { files, records, differs } = await recordsOver(root);
		const file = join(root, "p", "worker.ts");
		records.set("p/worker", recordOf(files, pluginIn(root, "p"), { [file]: "one" }));
		await writeFiles(root, { "p/assets/deep/icon.png": "png" });
		expect(await differs("p/worker")).toBe(true);
		await rm(join(root, "p", "assets", "deep"), { recursive: true });
		expect(await differs("p/worker")).toBe(false);
		await rm(join(root, "p", "assets", "logo.svg"));
		expect(await differs("p/worker")).toBe(true);
		await writeFiles(root, { "p/assets/logo.svg": "<svg/>" });
		expect(await differs("p/worker")).toBe(false);
		await writeFiles(root, { "p/node_modules/x/index.js": "" });
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("differs while a directory a copied file lies in lists other entries: shared/foo.ts beside shared/foo/index.ts", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "w", "shared/foo/index.ts": "f", "shared/other.ts": "o" });
		const { files, records, differs } = await recordsOver(root);
		const index = join(root, "shared", "foo", "index.ts");
		records.set(
			"p/worker",
			recordOf(
				files,
				pluginIn(root, "p"),
				{ [join(root, "p", "worker.ts")]: "w", [index]: "f" },
				{ copied: [index] },
			),
		);
		expect(await differs("p/worker")).toBe(false);
		// The import "../shared/foo" would resolve to it now.
		await writeFile(join(root, "shared", "foo.ts"), "export {};");
		expect(await differs("p/worker")).toBe(true);
		await rm(join(root, "shared", "foo.ts"));
		expect(await differs("p/worker")).toBe(false);
		// An edit of a file it did not read beside it changes no listing.
		await writeFile(join(root, "shared", "other.ts"), "o2");
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("differs while a link its imports went through points elsewhere than when its build started", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "w", "shared/A/x.ts": "a", "shared/B/x.ts": "b" });
		await symlink("A", join(root, "shared", "current"), "dir");
		const { files, records, differs } = await recordsOver(root);
		const link = join(root, "shared", "current");
		records.set(
			"p/worker",
			recordOf(files, pluginIn(root, "p"), { [join(root, "p", "worker.ts")]: "w" }, { links: [link] }),
		);
		expect(await differs("p/worker")).toBe(false);
		await unlink(link);
		await symlink("B", link, "dir");
		expect(await differs("p/worker")).toBe(true);
		await unlink(link);
		await symlink("A", link, "dir");
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("compares a record replacing another at once, its files' states kept", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "two" });
		const { files, records } = await recordsOver(root);
		const file = join(root, "p", "worker.ts");
		const plugin = pluginIn(root, "p");
		records.set("p/worker", recordOf(files, plugin, { [file]: "one" }));
		await files.sweep(context);
		expect(records.differs("p/worker")).toBe(true);
		records.set("p/worker", recordOf(files, plugin, { [file]: "two" }));
		expect(records.differs("p/worker")).toBe(false);
		files.close();
	});

	it("differs while what runs of it is not known (a newer build failed on a host) until a record replaces it", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one" });
		const { files, records, differs } = await recordsOver(root);
		const file = join(root, "p", "worker.ts");
		const plugin = pluginIn(root, "p");
		records.set("p/worker", recordOf(files, plugin, { [file]: "one" }));
		records.unsettle("p/worker", "p");
		expect(await differs("p/worker")).toBe(true);
		records.set("p/worker", recordOf(files, plugin, { [file]: "one" }));
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("differs for a facet shipped without a record until its removal is delivered, and names its plugin as running", async () => {
		const root = await realpath(await tempRoot());
		const { files, records } = await recordsOver(root);
		records.unsettle("a/worker", "a");
		expect(records.differs("a/worker")).toBe(true);
		expect([...records.plugins()]).toEqual(["a"]);
		records.delete("a/worker");
		expect(records.differs("a/worker")).toBe(false);
		expect([...records.plugins()]).toEqual([]);
		files.close();
	});

	it("never compares a record of an installed root's plugin", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "two" });
		const { files, records, differs } = await recordsOver(root);
		const file = join(root, "p", "worker.ts");
		records.set("p/worker", recordOf(files, pluginIn(root, "p"), { [file]: "one" }, { watched: false }));
		expect(await differs("p/worker")).toBe(false);
		files.close();
	});

	it("lets go of what a dropped record named: its wants and directories", async () => {
		const root = await realpath(await tempRoot());
		await mkdir(join(root, "p"));
		await writeFiles(root, { "p/worker.ts": "one", "shared/c.ts": "c" });
		const { files, records } = await recordsOver(root);
		const tracked = files.tracked;
		const copied = join(root, "shared", "c.ts");
		records.set(
			"p/worker",
			recordOf(
				files,
				pluginIn(root, "p"),
				{ [join(root, "p", "worker.ts")]: "one", [copied]: "c" },
				{ copied: [copied] },
			),
		);
		expect(files.tracked).toBeGreaterThan(tracked);
		records.delete("p/worker");
		expect(files.tracked).toBe(tracked);
		expect([...records.records()]).toEqual([]);
		files.close();
	});
});

describe("what a build saw (round 1)", () => {
	it("differs where its start did not show a part, or the part changed by its end, a revert to the start too", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one", "shared/foo/index.ts": "f", "shared/a.ts": "a" });
		const { files, records } = await recordsOver(root);
		const plugin = pluginIn(root, "p");
		const index = join(root, "shared", "foo", "index.ts");
		const link = join(root, "shared", "foo.ts");
		const built: BuiltFacet = {
			kind: "script",
			plugin: "p",
			facet: "worker",
			source: "",
			digest: "",
			inputs: [{ file: join(root, "p", "worker.ts"), hash: hashOf("one") }],
			copied: [index],
			tops: [],
			links: [link],
			assets: [],
		};
		const start = files.layout();
		// While the build ran: a link beside the index came (the start did not show it), and went again.
		await symlink("a.ts", link);
		await files.sweep(context);
		const end = files.layout();
		await unlink(link);
		await files.sweep(context);
		const view = viewOf(plugin, built, start, end);
		expect([view.listings.get(join(root, "shared")), view.targets.get(link)]).toEqual([undefined, undefined]);
		records.set("p/worker", { ...recordOf(files, plugin, { [join(root, "p", "worker.ts")]: "one" }), view });
		expect(records.differs("p/worker")).toBe(true);
		files.close();
	});
});

describe("a copied file's folder outside every target", () => {
	it("leaves the record clean for a folder no target covers; one under a watched tree still counts when unseen", async () => {
		const root = await realpath(await tempRoot());
		const outside = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one" });
		await writeFiles(outside, { "api/contract.ts": "c" });
		const { files, records } = await recordsOver(root);
		const plugin = pluginIn(root, "p");
		const contract = join(outside, "api", "contract.ts");
		const built = (copied: readonly string[]): Extract<BuiltFacet, { kind: "script" }> => ({
			kind: "script",
			plugin: "p",
			facet: "worker",
			source: "",
			digest: "",
			inputs: [{ file: join(root, "p", "worker.ts"), hash: hashOf("one") }],
			copied,
			tops: [],
			links: [],
			assets: [],
		});
		// The app's API package elsewhere: never watched, so its listing is no part of the view.
		const start = files.layout();
		const away = viewOf(plugin, built([contract]), start, files.layout());
		expect(away.listings.has(join(outside, "api"))).toBe(false);
		records.set("p/worker", { ...recordOf(files, plugin, { [join(root, "p", "worker.ts")]: "one" }), view: away });
		expect(records.differs("p/worker")).toBe(false);
		// A folder under the watched root that came while the build ran: unseen at its start, it differs.
		await writeFiles(root, { "shared/x.ts": "x" });
		await files.sweep(context);
		const near = viewOf(plugin, built([join(root, "shared", "x.ts")]), start, files.layout());
		expect(near.listings.get(join(root, "shared"))).toBeUndefined();
		expect(near.listings.has(join(root, "shared"))).toBe(true);
		records.set("p/worker", { ...recordOf(files, plugin, { [join(root, "p", "worker.ts")]: "one" }), view: near });
		expect(records.differs("p/worker")).toBe(true);
		files.close();
	});
});

describe("a folder's files when a scan meets a race or no descriptor (round 1)", () => {
	it("differs once an asset was removed between a listing and its stat, through every verify", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one", "p/logo.png": "x" });
		const { files, records } = await recordsOver(root);
		records.set("p/worker", recordOf(files, pluginIn(root, "p"), { [join(root, "p", "worker.ts")]: "one" }));
		const asset = join(root, "p", "logo.png");
		const stat = files.reads.stat.bind(files.reads);
		files.reads.stat = async (path, ctx) => {
			if (path === asset) await unlink(path);
			return stat(path, ctx);
		};
		for (let index = 0; index < 3; index++) {
			await files.verify(context);
			expect(records.differs("p/worker")).toBe(true);
		}
		files.close();
	});

	it("is the same again once a new empty directory whose listing had no descriptor is listed", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "p/worker.ts": "one" });
		const { files, records } = await recordsOver(root);
		records.set("p/worker", recordOf(files, pluginIn(root, "p"), { [join(root, "p", "worker.ts")]: "one" }));
		const empty = join(root, "p", "empty");
		await mkdir(empty);
		const list = files.reads.list.bind(files.reads);
		files.reads.list = (path, ctx) =>
			path === empty
				? Promise.resolve({ kind: "unknown", error: Object.assign(new Error("test: EMFILE"), { code: "EMFILE" }) })
				: list(path, ctx);
		await files.verify(context);
		files.reads.list = list;
		await files.verify(context);
		expect(records.differs("p/worker")).toBe(false);
		files.close();
	});
});
