// Tests of the package records (`package-records.ts`; the file watcher's decision): a plugin asks for an install while
// its package's bytes are not the ones installed, both ways, a first `package.json` too; the bytes discovery read count
// until a reread read them, also when a save kept the file's stamp or the folder's listing had no descriptor; a
// manifest followed through links as a read follows them (a chain of links, a linked directory, a loop); and an edit
// of a manifest seen through its links; a manifest the reread found gone; what is installed kept per physical plugin
// (another directory under a name is another copy, ERNDL-1839).

import { readFile, realpath, rename, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../../src/context/index.ts";
import type { FileChanges } from "../../../src/node/files/file-snapshot.ts";
import { FileWatcher } from "../../../src/node/files/file-watcher.ts";
import { discoverPlugins, type Plugin } from "../../../src/node/plugins/discover.ts";
import { PackageRecords } from "../../../src/node/plugins/package-records.ts";
import { KINDS, tempRoot, writeFiles, writePlugin } from "./support.ts";

/**
 * Package records over `root` on a file watcher of it: `discover` hands them a discovery, `install` the plugins that
 * ask, after a verify; `edits` counts the edits `changed` reported.
 */
async function recordsOver(root: string) {
	let records: PackageRecords | undefined;
	let edits = 0;
	const files = new FileWatcher({
		changed: (changes: FileChanges) => {
			if (records?.changed(changes) === true) edits++;
		},
		failed: () => {},
		unread: () => {},
	});
	let reread = Promise.withResolvers<void>();
	records = new PackageRecords(files, new Set(), context, () => reread.resolve());
	files.watchTree(root);
	await files.scannedOver(root, context);
	let plugins: readonly Plugin[] = [];
	/** Discovers `root` again and hands the plugins over, until the reread it asks for landed. */
	const discover = async () => {
		plugins = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		reread = Promise.withResolvers<void>();
		records.know(plugins);
		await reread.promise;
	};
	/** The plugins that ask for an install after a verify. */
	const install = async () => {
		await files.verify(context);
		return plugins.filter((plugin) => records.asksInstall(plugin)).map(({ name }) => name);
	};
	return { files, records, discover, install, edits: () => edits };
}

describe("installs computed", () => {
	it("asks for an install while the package's bytes are not the ones installed, both ways; a first package.json too", async () => {
		const root = await realpath(await tempRoot());
		await writePlugin(root, "a", { "worker.ts": "" }, { dependencies: {} });
		await writeFiles(root, { "b/worker.ts": "" });
		const { files, discover, install } = await recordsOver(root);
		await discover();
		const manifest = join(root, "a", "package.json");
		const bytes = await readFile(manifest, "utf8");
		await writeFile(manifest, JSON.stringify({ dependencies: { x: "1" } }));
		expect(await install()).toEqual(["a"]);
		await writeFile(manifest, bytes);
		expect(await install()).toEqual([]);
		await writeFile(join(root, "b", "package.json"), JSON.stringify({ dependencies: {} }));
		await discover();
		expect(await install()).toEqual(["b"]);
		files.close();
	});

	it("counts discovery's bytes until a reread read the manifest, also one a save left with its old stamp", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/package.json": '{"v":0}' });
		const manifest = join(root, "a", "package.json");
		const old = new Date(Date.now() - 3_600_000);
		await utimes(manifest, old, old);
		const { files, records, discover } = await recordsOver(root);
		await discover();
		await files.verify(context);
		await writeFile(manifest, '{"v":1}');
		await utimes(manifest, old, old);
		await discover();
		const [plugin] = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		// A sweep would trust the old stamp: the reread read the new bytes.
		expect(records.asksInstall(plugin!)).toBe(true);
		files.close();
	});

	it("keeps discovery's bytes while the reread could not reach the manifest (its folder's listing had no descriptor)", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/package.json": '{"v":0}' });
		const { files, records, discover } = await recordsOver(root);
		await discover();
		await files.verify(context);
		const list = files.reads.list.bind(files.reads);
		files.reads.list = (path, ctx) =>
			path === join(root, "a")
				? Promise.resolve({ kind: "unknown", error: Object.assign(new Error("test: EMFILE"), { code: "EMFILE" }) })
				: list(path, ctx);
		await writeFile(join(root, "a", "package.json"), '{"v":1}');
		await discover();
		const [plugin] = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		expect(records.asksInstall(plugin!)).toBe(true);
		files.close();
	});
});

describe("a manifest removed before the reread (round 4)", () => {
	it("follows disk once the reread found the manifest gone: written again, it asks for an install", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/package.json": "{}" });
		const { files, records, discover } = await recordsOver(root);
		await discover();
		const [plugin] = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		await rm(join(root, "a", "package.json"));
		await files.verify(context);
		// The plugin as discovery found it, with its manifest: the reread finds it gone.
		records.know([plugin!]);
		await files.verify(context);
		await writeFile(join(root, "a", "package.json"), '{"version":"1"}');
		await files.verify(context);
		expect(records.asksInstall(plugin!)).toBe(true);
		files.close();
	});
});

describe("manifests through links", () => {
	it("follows a chain of links and a linked directory as a read does: nothing to install at the start, an edit and its undo", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/meta.json": "{}", "b/worker.ts": "", "b/v1/meta.json": "{}" });
		await symlink("meta.json", join(root, "a", "current.json"));
		await symlink("current.json", join(root, "a", "package.json"));
		await symlink("v1", join(root, "b", "current"), "dir");
		await symlink(join("current", "meta.json"), join(root, "b", "package.json"));
		const { files, discover, install, edits } = await recordsOver(root);
		await discover();
		expect(await install()).toEqual([]);
		await writeFile(join(root, "a", "meta.json"), '{"v":1}');
		await writeFile(join(root, "b", "v1", "meta.json"), '{"v":1}');
		expect(await install()).toEqual(["a", "b"]);
		expect(edits()).toBeGreaterThan(0);
		await writeFile(join(root, "a", "meta.json"), "{}");
		await writeFile(join(root, "b", "v1", "meta.json"), "{}");
		expect(await install()).toEqual([]);
		files.close();
	});

	it("asks for nothing new for a manifest whose links loop: its bytes stay discovery's", async () => {
		const root = await realpath(await tempRoot());
		await writeFiles(root, { "a/worker.ts": "", "a/package.json": "{}" });
		const { files, records, discover } = await recordsOver(root);
		await discover();
		const [plugin] = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		await rm(join(root, "a", "package.json"));
		await symlink("loop.json", join(root, "a", "package.json"));
		await symlink("package.json", join(root, "a", "loop.json"));
		await files.verify(context);
		// The plugin as discovery last found it: its way through the links never ends.
		expect(records.asksInstall(plugin!)).toBe(false);
		files.close();
	});
});

describe("what is installed, per physical plugin (ERNDL-1839)", () => {
	/** A repository `name` with a package of version `version` and a server facet, in `dir`. */
	const copy = (dir: string, version: string) =>
		writeFiles(dir, { "server.ts": "", "package.json": JSON.stringify({ version, dependencies: { x: version } }) });

	it("counts a package at another directory under a name as installed as found, a link flipped both ways", async () => {
		const root = await realpath(await tempRoot());
		const copies = await realpath(await tempRoot());
		await copy(join(copies, "1"), "1.0.0");
		await copy(join(copies, "2"), "2.0.0");
		await symlink(join(copies, "1"), join(root, "a"));
		const { files, discover, install } = await recordsOver(root);
		await discover();
		expect(await install()).toEqual([]);
		// Flipped as an update flips it: a new link renamed over the old one.
		await symlink(join(copies, "2"), join(root, "a.next"));
		await rename(join(root, "a.next"), join(root, "a"));
		await discover();
		expect(await install()).toEqual([]);
		// A later edit at the new directory asks again.
		await writeFile(join(copies, "2", "package.json"), JSON.stringify({ dependencies: { x: "3" } }));
		expect(await install()).toEqual(["a"]);
		files.close();
	});

	it("clears what is installed for a name whose new copy has no package; a first package.json added in place asks", async () => {
		const root = await realpath(await tempRoot());
		const copies = await realpath(await tempRoot());
		await copy(join(copies, "1"), "1.0.0");
		await writeFiles(join(copies, "bare"), { "server.ts": "" });
		await symlink(join(copies, "1"), join(root, "a"));
		const { files, records, discover, install } = await recordsOver(root);
		await discover();
		await rm(join(root, "a"));
		await symlink(join(copies, "bare"), join(root, "a"));
		// No package to reread: handed over without waiting for one.
		records.know((await discoverPlugins([root], { kinds: KINDS }, context)).plugins);
		await writeFile(join(copies, "bare", "package.json"), JSON.stringify({ dependencies: { x: "1" } }));
		await discover();
		expect(await install()).toEqual(["a"]);
		files.close();
	});

	it("credits an install only at the directory it ran in: a copy found elsewhere since keeps its own record", async () => {
		const root = await realpath(await tempRoot());
		const copies = await realpath(await tempRoot());
		await copy(join(copies, "1"), "1.0.0");
		await copy(join(copies, "2"), "2.0.0");
		await symlink(join(copies, "1"), join(root, "a"));
		const { files, records, discover, install } = await recordsOver(root);
		await discover();
		const [old] = (await discoverPlugins([root], { kinds: KINDS }, context)).plugins;
		await rm(join(root, "a"));
		await symlink(join(copies, "2"), join(root, "a"));
		await discover();
		await writeFile(join(copies, "2", "package.json"), JSON.stringify({ dependencies: { x: "3" } }));
		expect(await install()).toEqual(["a"]);
		// The old directory's install ends late: it writes nothing for the copy at the new one.
		records.installed([old!]);
		expect(await install()).toEqual(["a"]);
		await discover();
		expect(await install()).toEqual(["a"]);
		files.close();
	});
});
