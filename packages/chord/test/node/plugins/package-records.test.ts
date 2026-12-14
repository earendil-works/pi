// Tests of the package records (`package-records.ts`; the file watcher's decision): a plugin asks for an install while
// its package's bytes are not the ones installed, both ways, a first `package.json` too; the bytes discovery read count
// until a reread read them, also when a save kept the file's stamp or the folder's listing had no descriptor; a
// manifest followed through links as a read follows them (a chain of links, a linked directory, a loop); and an edit
// of a manifest seen through its links; a manifest the reread found gone.

import { readFile, realpath, rm, symlink, utimes, writeFile } from "node:fs/promises";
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
