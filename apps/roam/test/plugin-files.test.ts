// The reader of a plugin's own files (`src/plugin-files.ts`): files named by what they are, their real paths inside the
// plugin's folder (a link or a folder linking out is `outside`), opened without blocking (a FIFO answers at once),
// checked to be regular files, read within their bounds (past one `too_large` with its size; a head never), decoded
// strictly (a character cut at a head's end dropped, only when the head cut the file), and every descriptor closed in
// its own call, also on errors and a context's end; a failed close is that file's; out of descriptors is rethrown.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFileSync } from "node:fs";
import fs, {
	appendFile,
	type FileHandle,
	mkdir,
	mkdtemp,
	realpath,
	rename,
	rm,
	symlink,
	writeFile,
} from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import type { Plugin } from "@earendil-works/chord/plugins";
import { MANIFEST_BOUNDS } from "@earendil-works/pi-roam/v1";
import {
	folderLocation,
	listPluginTopics,
	PLUGIN_TEXT_MAX,
	type PluginLocation,
	pluginLocation,
	readPluginFile,
	statPluginFile,
} from "../src/plugin-files.ts";

const run = promisify(execFile);

let scratch: string;
let outside: string;

before(async () => {
	scratch = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-plugin-files-")));
	outside = join(scratch, "outside");
	await mkdir(outside);
	await writeFile(join(outside, "secret.md"), "# Not the plugin's\n");
});

after(async () => {
	await rm(scratch, { recursive: true, force: true });
});

/** A fresh plugin folder under the scratch folder, with `files` (path → text) in it. */
async function pluginDir(name: string, files: Record<string, string | Uint8Array> = {}): Promise<string> {
	const dir = join(scratch, name);
	await mkdir(dir, { recursive: true });
	for (const [path, content] of Object.entries(files)) {
		await mkdir(join(dir, path, ".."), { recursive: true });
		await writeFile(join(dir, path), content);
	}
	return dir;
}

/** A plugin as Chord's discovery records one of layout B: its real folder, its server facet at `server`. */
function chordPlugin(dir: string, server: string): Plugin {
	return {
		name: "acme",
		dir,
		root: scratch,
		repo: dir,
		required: false,
		layout: "directory",
		facets: { server },
		package: undefined,
	};
}

/** What `counting` saw: descriptors opened and closed, and reads. */
type Counts = { opened: number; closed: number; reads: number };

/**
 * Runs `run` with the reader's `open` counted (through `node:fs/promises`, synced to the reader's named import), each
 * handle given to `wrap` first; checks every descriptor opened was closed, whether `run` answered or rejected.
 */
async function counting<T>(
	run: () => Promise<T>,
	wrap: (handle: FileHandle) => void = () => {},
): Promise<{ settled: PromiseSettledResult<T>; counts: Counts }> {
	const counts: Counts = { opened: 0, closed: 0, reads: 0 };
	const open = fs.open;
	fs.open = async (...args: Parameters<typeof open>) => {
		const handle = await open(...args);
		counts.opened++;
		const close = handle.close.bind(handle);
		handle.close = async () => {
			await close();
			counts.closed++;
		};
		const read = handle.read.bind(handle) as (...read: unknown[]) => ReturnType<FileHandle["read"]>;
		handle.read = ((...args: unknown[]) => {
			counts.reads++;
			return read(...args);
		}) as FileHandle["read"];
		wrap(handle);
		return handle;
	};
	syncBuiltinESMExports();
	try {
		const [settled] = await Promise.allSettled([run()]);
		assert.equal(counts.closed, counts.opened, "every descriptor opened is closed");
		return { settled: settled!, counts };
	} finally {
		fs.open = open;
		syncBuiltinESMExports();
	}
}

/** The value `settled` holds, failing if it rejected. */
function settledValue<T>(settled: PromiseSettledResult<T>): T {
	if (settled.status === "rejected") throw settled.reason;
	return settled.value;
}

describe("paths", () => {
	it("reads each file by what it is, and a layout-B maker from its maker's folder", async () => {
		const dir = await pluginDir("named", {
			"plugin.json": "{}",
			"README.md": "# Readme\n",
			"CHANGELOG.md": "## [1.0.0]\n",
			"docs/sharing.md": "# Sharing\n",
			"src/plugin.ts": 'export const p = plugin("acme.p");\n',
		});
		const location: PluginLocation = { dir, makerDir: join(dir, "src"), layout: "directory" };
		assert.deepEqual(await readPluginFile(location, { kind: "manifest" }, context), { kind: "text", text: "{}" });
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), {
			kind: "text",
			text: "# Readme\n",
		});
		assert.deepEqual(await readPluginFile(location, { kind: "changelog" }, context), {
			kind: "text",
			text: "## [1.0.0]\n",
		});
		assert.deepEqual(await readPluginFile(location, { kind: "topic", topic: "sharing" }, context), {
			kind: "text",
			text: "# Sharing\n",
		});
		assert.deepEqual(await readPluginFile(location, { kind: "maker" }, context), {
			kind: "text",
			text: 'export const p = plugin("acme.p");\n',
		});
		const stat = await statPluginFile(location, { kind: "readme" }, context);
		assert.equal(stat.kind, "file");
		assert.equal(stat.kind === "file" && stat.size, 9);
		assert.equal(stat.kind === "file" && stat.path, join(dir, "README.md"));
	});

	it("answers none for a file not there, a folder removed, and a topic that is no topic name", async () => {
		const dir = await pluginDir("sparse");
		const location = folderLocation(dir);
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), { kind: "none" });
		assert.deepEqual(await readPluginFile(location, { kind: "topic", topic: "../plugin" }, context), {
			kind: "none",
		});
		await rm(dir, { recursive: true });
		assert.deepEqual(await statPluginFile(location, { kind: "readme" }, context), { kind: "none" });
		assert.deepEqual(await listPluginTopics(location, context), []);
	});

	it("has no files for a single-file plugin", async () => {
		const location: PluginLocation = { dir: scratch, makerDir: scratch, layout: "file" };
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), { kind: "none" });
		assert.deepEqual(await statPluginFile(location, { kind: "manifest" }, context), { kind: "none" });
		assert.deepEqual(await listPluginTopics(location, context), []);
	});

	it("never shows what lies outside the folder: a link, a folder linking out, docs/ itself linking out", async () => {
		const linked = await pluginDir("linked");
		await symlink(join(outside, "secret.md"), join(linked, "README.md"));
		const unshownOutside = { kind: "unshown", why: "outside", bytes: null };
		assert.deepEqual(await readPluginFile(folderLocation(linked), { kind: "readme" }, context), unshownOutside);
		assert.deepEqual(await statPluginFile(folderLocation(linked), { kind: "readme" }, context), unshownOutside);

		const docsOut = await pluginDir("docs-out");
		await symlink(outside, join(docsOut, "docs"));
		assert.deepEqual(
			await readPluginFile(folderLocation(docsOut), { kind: "topic", topic: "secret" }, context),
			unshownOutside,
		);
		assert.deepEqual(await listPluginTopics(folderLocation(docsOut), context), []);

		const through = await pluginDir("through", { "docs/inner.md": "# Inner\n" });
		await symlink(outside, join(through, "docs", "sub"));
		await symlink(join(through, "docs", "sub", "secret.md"), join(through, "docs", "secret.md"));
		const topics = await listPluginTopics(folderLocation(through), context);
		assert.deepEqual(
			topics.map(({ topic, stat }) => [topic, stat.kind]),
			[
				["inner", "file"],
				["secret", "unshown"],
			],
		);
	});

	it("lists only topic names of docs/, sorted, each with its stat", async () => {
		const dir = await pluginDir("topics", {
			"docs/b-two.md": "b",
			"docs/a-one.md": "aa",
			"docs/Not_A_Topic.md": "x",
			"docs/notes.txt": "x",
		});
		await mkdir(join(dir, "docs", "folder.md"));
		const topics = await listPluginTopics(folderLocation(dir), context);
		assert.deepEqual(
			topics.map(({ topic, stat }) => [topic, stat.kind === "file" ? stat.size : stat.kind]),
			[
				["a-one", 2],
				["b-two", 1],
				["folder", "unshown"],
			],
		);
	});
});

describe("what is shown", () => {
	it("tells a directory and a FIFO apart from a file, without waiting on the FIFO", async () => {
		const asFolder = await pluginDir("folder-readme");
		await mkdir(join(asFolder, "README.md"));
		const unshown = await readPluginFile(folderLocation(asFolder), { kind: "readme" }, context);
		assert.equal(unshown.kind === "unshown" && unshown.why, "not_a_file");

		const fifo = await pluginDir("fifo-readme");
		await run("mkfifo", [join(fifo, "README.md")]);
		const read = await readPluginFile(folderLocation(fifo), { kind: "readme" }, context);
		assert.deepEqual(read, { kind: "unshown", why: "not_a_file", bytes: 0 });
	});

	it("does not show text that isn't UTF-8", async () => {
		const dir = await pluginDir("latin1", { "README.md": Uint8Array.from([0x23, 0x20, 0xe9, 0x0a]) });
		assert.deepEqual(await readPluginFile(folderLocation(dir), { kind: "readme" }, context), {
			kind: "unshown",
			why: "not_utf8",
			bytes: null,
		});
	});

	it("takes each text at its bound and refuses it one past with its size", async () => {
		const dir = await pluginDir("bounds", {
			"plugin.json": "x".repeat(MANIFEST_BOUNDS.file),
			"README.md": "x".repeat(PLUGIN_TEXT_MAX),
		});
		const location = folderLocation(dir);
		const manifest = await readPluginFile(location, { kind: "manifest" }, context);
		assert.equal(manifest.kind === "text" && manifest.text.length, MANIFEST_BOUNDS.file);
		const readme = await readPluginFile(location, { kind: "readme" }, context);
		assert.equal(readme.kind === "text" && readme.text.length, PLUGIN_TEXT_MAX);
		appendFileSync(join(dir, "plugin.json"), "x");
		appendFileSync(join(dir, "README.md"), "x");
		assert.deepEqual(await readPluginFile(location, { kind: "manifest" }, context), {
			kind: "unshown",
			why: "too_large",
			bytes: MANIFEST_BOUNDS.file + 1,
		});
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), {
			kind: "unshown",
			why: "too_large",
			bytes: PLUGIN_TEXT_MAX + 1,
		});
	});

	it("reads within the bound while the file grows: its text or too_large, never more", async () => {
		const dir = await pluginDir("growing", { "plugin.json": "x".repeat(MANIFEST_BOUNDS.file - 64) });
		const path = join(dir, "plugin.json");
		const grow = setInterval(() => appendFileSync(path, "x".repeat(16)), 0);
		try {
			for (let i = 0; i < 20; i++) {
				const read = await readPluginFile(folderLocation(dir), { kind: "manifest" }, context);
				if (read.kind === "text") assert.ok(read.text.length <= MANIFEST_BOUNDS.file);
				else assert.equal(read.kind === "unshown" && read.why, "too_large");
			}
		} finally {
			clearInterval(grow);
		}
	});

	it("reads a head of a large file: its first bytes, never too_large", async () => {
		const text = "a".repeat(170 * 1024);
		const dir = await pluginDir("large", { "README.md": text });
		assert.deepEqual(await readPluginFile(folderLocation(dir), { kind: "readme" }, context, 8192), {
			kind: "text",
			text: text.slice(0, 8192),
		});
	});

	it("drops a valid character cut at a head's end, and refuses invalid UTF-8 at or before it", async () => {
		// "é" is two bytes: at bytes 8,191 and 8,192, the head of 8,192 cuts it.
		const straddling = `${"a".repeat(8191)}é${"b".repeat(100)}`;
		const dir = await pluginDir("straddle", { "README.md": straddling });
		const location = folderLocation(dir);
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context, 8192), {
			kind: "text",
			text: "a".repeat(8191),
		});
		for (const char of ["é", "€", "𐐷"])
			for (let cut = 1; cut < Buffer.byteLength(char); cut++) {
				await writeFile(join(dir, "README.md"), `ok${char} more`);
				assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context, cut + 2), {
					kind: "text",
					text: "ok",
				});
			}
		// Bytes no UTF-8 sequence starts or continues with, right at the cut: not a cut character.
		for (const end of [[0xff], [0xc0], [0xf5], [0xf4, 0x90], [0xe0, 0x80], [0xed, 0xa0], [0xf0, 0x80, 0x80]]) {
			const bytes = Buffer.concat([Buffer.alloc(8192 - end.length, 0x61), Buffer.from(end), Buffer.from("more")]);
			await writeFile(join(dir, "README.md"), bytes);
			assert.deepEqual(
				await readPluginFile(location, { kind: "readme" }, context, 8192),
				{ kind: "unshown", why: "not_utf8", bytes: null },
				Buffer.from(end).toString("hex"),
			);
		}
	});

	it("judges a file that ends within its head whole: an incomplete character there is not_utf8", async () => {
		const dir = await pluginDir("short-head", { "README.md": Uint8Array.from([0x61, 0xe2, 0x82]) });
		const location = folderLocation(dir);
		const whole = await readPluginFile(location, { kind: "readme" }, context);
		assert.deepEqual(whole, { kind: "unshown", why: "not_utf8", bytes: null });
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context, 3), whole);
	});

	it("reports the descriptor's size past the bound, never the bytes read, also when the file grew", async () => {
		const dir = await pluginDir("grown", { "README.md": "a" });
		const path = join(dir, "README.md");
		const location = folderLocation(dir);
		let bytesRead = 0;
		const { settled } = await counting(
			() => readPluginFile(location, { kind: "readme" }, context),
			(handle) => {
				const stat = handle.stat.bind(handle);
				let first = true;
				handle.stat = (async () => {
					const observed = await stat();
					// The file grows to 2 MiB between the open's `fstat` and the first read.
					if (first) await appendFile(path, Buffer.alloc(2 * 1024 * 1024 - 1));
					first = false;
					return observed;
				}) as FileHandle["stat"];
				const read = handle.read;
				handle.read = (async (...args: Parameters<FileHandle["read"]>) => {
					const result = await read(...args);
					bytesRead += result.bytesRead;
					return result;
				}) as FileHandle["read"];
			},
		);
		assert.equal(bytesRead, PLUGIN_TEXT_MAX + 1, "the bound and one byte read");
		assert.deepEqual(settledValue(settled), { kind: "unshown", why: "too_large", bytes: 2 * 1024 * 1024 });
	});
});

describe("the captured folder", () => {
	it("stays the folder the location captured when a link replaces it", async () => {
		const top = await pluginDir("versions", {
			"v1/README.md": "v1",
			"v1/docs/intro.md": "v1",
			"v2/README.md": "v2",
			"v2/docs/intro.md": "v2",
		});
		const location = folderLocation(join(top, "v1"));
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), { kind: "text", text: "v1" });
		await rename(join(top, "v1"), join(top, "old"));
		await symlink(join(top, "v2"), join(top, "v1"));
		const outside = { kind: "unshown", why: "outside", bytes: null };
		assert.deepEqual(await readPluginFile(location, { kind: "readme" }, context), outside);
		assert.deepEqual(await statPluginFile(location, { kind: "readme" }, context), outside);
		assert.deepEqual(await listPluginTopics(location, context), []);
	});

	it("resolves a maker folder that is a link once, when the location is made: inside the plugin, or as found", async () => {
		const linked = await pluginDir("linked-src", { "source/plugin.ts": 'export const p = plugin("acme.p");\n' });
		await symlink("source", join(linked, "src"), "dir");
		const location = await pluginLocation(chordPlugin(linked, join(linked, "src", "server.ts")));
		assert.equal(location.makerDir, join(linked, "source"));
		assert.deepEqual(await readPluginFile(location, { kind: "maker" }, context), {
			kind: "text",
			text: 'export const p = plugin("acme.p");\n',
		});

		const out = await pluginDir("src-out");
		await symlink(outside, join(out, "src"), "dir");
		const away = await pluginLocation(chordPlugin(out, join(out, "src", "server.ts")));
		assert.equal(away.makerDir, join(out, "src"));
		await writeFile(join(outside, "plugin.ts"), 'export const p = plugin("acme.p");\n');
		assert.deepEqual(await readPluginFile(away, { kind: "maker" }, context), {
			kind: "unshown",
			why: "outside",
			bytes: null,
		});
		await rm(join(outside, "plugin.ts"));
	});
});

describe("descriptors", () => {
	it("closes every descriptor it opens, on every path", async () => {
		const dir = await pluginDir("closing", {
			"README.md": "# Closing\n",
			"plugin.json": "x".repeat(MANIFEST_BOUNDS.file + 1),
			"CHANGELOG.md": Uint8Array.from([0xff]),
			"docs/a.md": "a",
		});
		await mkdir(join(dir, "docs", "b.md"));
		const location = folderLocation(dir);
		const { settled, counts } = await counting(async () => {
			await readPluginFile(location, { kind: "readme" }, context);
			await readPluginFile(location, { kind: "manifest" }, context);
			await readPluginFile(location, { kind: "changelog" }, context);
			await readPluginFile(location, { kind: "readme" }, context, 4);
			await statPluginFile(location, { kind: "topic", topic: "b" }, context);
			await listPluginTopics(location, context);
		});
		settledValue(settled);
		assert.equal(counts.opened, 7);
	});

	it("reads a small file in one read", async () => {
		const dir = await pluginDir("small", { "README.md": "# Title\n" });
		const location = folderLocation(dir);
		const { settled, counts } = await counting(() => readPluginFile(location, { kind: "readme" }, context));
		assert.deepEqual(settledValue(settled), { kind: "text", text: "# Title\n" });
		assert.equal(counts.reads, 1);
	});

	it("takes a failed close as that file's: unreadable, the other topics listed", async () => {
		const dir = await pluginDir("bad-close", { "README.md": "x", "docs/a.md": "a", "docs/b.md": "b" });
		const location = folderLocation(dir);
		const failingClose = (handle: FileHandle) => {
			const close = handle.close.bind(handle);
			handle.close = async () => {
				await close();
				throw Object.assign(new Error("I/O error"), { code: "EIO" });
			};
		};
		const read = await counting(() => readPluginFile(location, { kind: "readme" }, context), failingClose);
		assert.deepEqual(settledValue(read.settled), { kind: "unshown", why: "unreadable", bytes: null });
		let first = true;
		const listed = await counting(
			() => listPluginTopics(location, context),
			(handle) => {
				if (first) failingClose(handle);
				first = false;
			},
		);
		assert.deepEqual(
			settledValue(listed.settled).map(({ topic, stat }) => [topic, stat.kind]),
			[
				["a", "unshown"],
				["b", "file"],
			],
		);
	});

	it("ends between reads when the context ends: closes its descriptor, rejects with its reason", async () => {
		const dir = await pluginDir("ending", { "README.md": "x".repeat(PLUGIN_TEXT_MAX) });
		const location = folderLocation(dir);
		const { context: ending, cancel } = withCancel(context);
		const end = new Error("ended");
		const { settled, counts } = await counting(
			() => readPluginFile(location, { kind: "readme" }, ending),
			(handle) => {
				const read = handle.read;
				handle.read = (async (...args: Parameters<FileHandle["read"]>) => {
					const result = await read(...args);
					// The first read ends the context: no second read starts.
					cancel(end);
					return result;
				}) as FileHandle["read"];
			},
		);
		assert.deepEqual(settled, { status: "rejected", reason: end });
		assert.equal(counts.reads, 1);
		const { context: ended, cancel: cancelled } = withCancel(context);
		cancelled(end);
		await assert.rejects(readPluginFile(location, { kind: "readme" }, ended), end);
	});

	it("rethrows when the process is out of descriptors", async () => {
		const dir = await pluginDir("exhausted", { "README.md": "# Exhausted\n" });
		const reader = pathToFileURL(join(import.meta.dirname, "../src/plugin-files.ts")).href;
		const script = `
			import { openSync, writeSync } from "node:fs";
			import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
			import { folderLocation, readPluginFile } from ${JSON.stringify(reader)};
			const location = folderLocation(${JSON.stringify(dir)});
			const held = [];
			try { for (;;) held.push(openSync("/dev/null", "r")); } catch {}
			// Write to fd 1 directly: on macOS even initializing console stdout can require another descriptor.
			await readPluginFile(location, { kind: "readme" }, BACKGROUND_CONTEXT).then(
				(read) => writeSync(1, "answered " + JSON.stringify(read)),
				(error) => writeSync(1, "rethrown " + error.code),
			);
		`;
		const { stdout } = await run(
			"sh",
			["-c", `ulimit -n 64 && exec "${process.execPath}" --conditions=source --input-type=module -e '${script}'`],
			{ cwd: join(import.meta.dirname, ".."), timeout: 60_000 },
		);
		assert.equal(stdout.trim(), "rethrown EMFILE");
	});
});
