// The reader of a plugin's own files (`src/plugin-files.ts`): files named by what they are, their real paths inside the
// plugin's folder (a link or a folder linking out is `outside`), opened without blocking (a FIFO answers at once),
// checked to be regular files, read within their bounds (past one `too_large` with its size; a head never), decoded
// strictly (a character cut at a head's end dropped), and every descriptor closed in its own call, also on errors and a
// context's end; out of descriptors is rethrown.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { appendFileSync, readdirSync } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { pathToFileURL } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context, withCancel } from "@earendil-works/chord/context";
import { MANIFEST_BOUNDS } from "@earendil-works/p4/v1";
import {
	folderLocation,
	listPluginTopics,
	type PluginLocation,
	readPluginFile,
	statPluginFile,
} from "../src/plugin-files.ts";

const run = promisify(execFile);

/** The bound of a README, CHANGELOG or topic. */
const TEXT_MAX = 1024 * 1024;

let scratch: string;
let outside: string;

before(async () => {
	scratch = await mkdtemp(join(tmpdir(), "p4-plugin-files-"));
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

/** How many descriptors this process holds open. */
function openDescriptors(): number {
	return readdirSync("/proc/self/fd").length;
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
			"README.md": "x".repeat(TEXT_MAX),
		});
		const location = folderLocation(dir);
		const manifest = await readPluginFile(location, { kind: "manifest" }, context);
		assert.equal(manifest.kind === "text" && manifest.text.length, MANIFEST_BOUNDS.file);
		const readme = await readPluginFile(location, { kind: "readme" }, context);
		assert.equal(readme.kind === "text" && readme.text.length, TEXT_MAX);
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
			bytes: TEXT_MAX + 1,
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

	it("drops a character cut at a head's end, and refuses invalid UTF-8 before it", async () => {
		// "é" is two bytes: at bytes 8,191 and 8,192, the head of 8,192 cuts it.
		const straddling = `${"a".repeat(8191)}é${"b".repeat(100)}`;
		const dir = await pluginDir("straddle", { "README.md": straddling });
		assert.deepEqual(await readPluginFile(folderLocation(dir), { kind: "readme" }, context, 8192), {
			kind: "text",
			text: "a".repeat(8191),
		});
		const bad = Buffer.concat([Buffer.from("a".repeat(100)), Buffer.from([0xff]), Buffer.from("a".repeat(9000))]);
		const invalid = await pluginDir("invalid-head", { "README.md": bad });
		assert.deepEqual(await readPluginFile(folderLocation(invalid), { kind: "readme" }, context, 8192), {
			kind: "unshown",
			why: "not_utf8",
			bytes: null,
		});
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
		const before = openDescriptors();
		for (let i = 0; i < 50; i++) {
			await readPluginFile(location, { kind: "readme" }, context);
			await readPluginFile(location, { kind: "manifest" }, context);
			await readPluginFile(location, { kind: "changelog" }, context);
			await readPluginFile(location, { kind: "readme" }, context, 4);
			await statPluginFile(location, { kind: "topic", topic: "b" }, context);
			await listPluginTopics(location, context);
		}
		assert.equal(openDescriptors(), before);
	});

	it("closes its descriptor when the context ends, rejecting with its reason", async () => {
		const dir = await pluginDir("ending", { "README.md": "x".repeat(TEXT_MAX) });
		const before = openDescriptors();
		for (let i = 0; i < 20; i++) {
			const { context: ending, cancel } = withCancel(context);
			const read = readPluginFile(folderLocation(dir), { kind: "readme" }, ending);
			setImmediate(() => cancel(new Error("ended")));
			const outcome = await read.then(
				(text) => text.kind,
				(error: Error) => error.message,
			);
			// Ended before the read finished, or finished before it ended: either way nothing is left open.
			assert.ok(outcome === "ended" || outcome === "text", outcome);
		}
		const { context: ended, cancel } = withCancel(context);
		cancel(new Error("ended"));
		await assert.rejects(readPluginFile(folderLocation(dir), { kind: "readme" }, ended), /ended/);
		assert.equal(openDescriptors(), before);
	});

	it("rethrows when the process is out of descriptors", async () => {
		const dir = await pluginDir("exhausted", { "README.md": "# Exhausted\n" });
		const reader = pathToFileURL(join(import.meta.dirname, "../src/plugin-files.ts")).href;
		const script = `
			import { openSync } from "node:fs";
			import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
			import { folderLocation, readPluginFile } from ${JSON.stringify(reader)};
			const held = [];
			try { for (;;) held.push(openSync("/dev/null", "r")); } catch {}
			await readPluginFile(folderLocation(${JSON.stringify(dir)}), { kind: "readme" }, BACKGROUND_CONTEXT).then(
				(read) => console.log("answered", JSON.stringify(read)),
				(error) => console.log("rethrown", error.code),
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
