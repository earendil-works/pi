// One step of the `@` path completion (`complete.ts`, `Files.complete`, ERNDL-710) over a real environment on a folder
// of the case's own: a folder's entries whose names best match the start typed (all for none), dotted names last unless
// the start typed is dotted, then by rank, folders first among equals, at most `COMPLETE_MAX`; a link to a folder offered as a folder, one
// leading nowhere left out; the folder read once within `COMPLETE_ENTRIES` entries, a cut one answered `partial`, one
// of exactly that many not; entries the machine skips itself (FIFOs) bounded by the deadline, a read that never ends
// cut there.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, realpath, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { checkValue, BACKGROUND_CONTEXT as context, type FolderPath } from "@earendil-works/p4/v1";
import { type ExecutionEnv, NodeExecutionEnv } from "@earendil-works/p4/v1/server";
import type { MachineHost } from "@earendil-works/p4/v1/server/environments";
import { COMPLETE_ENTRIES, COMPLETE_MAX, COMPLETE_MS, completeIn } from "../complete.ts";
import { FilesCompleted } from "../contract.ts";

let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-complete-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** A machine host over `env`. */
const host = (env: ExecutionEnv): MachineHost => ({
	env,
	hidden: [],
	platform: "posix",
	uploads: `${dir}/uploads`,
	fetch,
	home: dir as FolderPath,
});

describe("a completion step", () => {
	it("answers the folder's entries matching the start typed, by rank, folders first among equals, at most COMPLETE_MAX", async () => {
		await mkdir(join(dir, "Development"));
		await mkdir(join(dir, "Documents"));
		await writeFile(join(dir, "Dev.txt"), "");
		await writeFile(join(dir, "notes.md"), "");
		const env = new NodeExecutionEnv({ cwd: dir });
		const dev = await completeIn(host(env), dir, "Dev", context);
		assert.deepEqual(
			dev.entries,
			[
				{ name: "Development", kind: "directory" },
				{ name: "Dev.txt", kind: "file" },
			],
			"equally ranked: folders first",
		);
		const all = await completeIn(host(env), dir, "", context);
		assert.deepEqual(
			all.entries.map(({ name }) => name),
			["Development", "Documents", "Dev.txt", "notes.md"],
			"no start typed: every entry",
		);
		await mkdir(join(dir, "kind-data"));
		await writeFile(join(dir, "index.ts"), "");
		assert.deepEqual(
			(await completeIn(host(env), dir, "ind", context)).entries,
			[
				{ name: "index.ts", kind: "file" },
				{ name: "kind-data", kind: "directory" },
			],
			"a file the start names goes before a folder holding it inside its name",
		);
		await Promise.all(Array.from({ length: COMPLETE_MAX + 5 }, (_, n) => writeFile(join(dir, `x${n}`), "")));
		assert.equal((await completeIn(host(env), dir, "x", context)).entries.length, COMPLETE_MAX);
	});

	it(
		`reads the folder once, at most COMPLETE_ENTRIES entries, and says when it was cut`,
		{ timeout: 120_000 },
		async () => {
			await Promise.all(Array.from({ length: COMPLETE_ENTRIES + 50 }, (_, n) => writeFile(join(dir, `f${n}`), "")));
			let read = 0;
			let opened = 0;
			const node = new NodeExecutionEnv({ cwd: dir });
			const env = Object.assign(Object.create(node) as ExecutionEnv, {
				openDirReader: async (path: string, ctx: typeof context) => {
					opened += 1;
					const reader = await node.openDirReader(path, ctx);
					if (!reader.ok) return reader;
					const inner = reader.value;
					return {
						ok: true as const,
						value: {
							next: async (max: number, c: typeof context) => {
								const batch = await inner.next(max, c);
								if (batch.ok) read += batch.value.entries.length;
								return batch;
							},
							close: (c: typeof context) => inner.close(c),
						},
					};
				},
			});
			const found = await completeIn(host(env), dir, "f1", context);
			assert.equal(opened, 1, "one read of the folder");
			assert.ok(read <= COMPLETE_ENTRIES + 1, `${read} entries read, at most ${COMPLETE_ENTRIES} and one to tell`);
			assert.equal(found.partial, true, "cut at the entry bound");
		},
	);

	it("of a folder of exactly COMPLETE_ENTRIES entries, nothing more, is not cut", { timeout: 120_000 }, async () => {
		await Promise.all(Array.from({ length: COMPLETE_ENTRIES }, (_, n) => writeFile(join(dir, `f${n}`), "")));
		const found = await completeIn(host(new NodeExecutionEnv({ cwd: dir })), dir, "f1", context);
		assert.equal(found.partial, false, "exactly at the bound: whole");
	});
});

describe("dotted names in a step", () => {
	it("come after the rest, dotted folders too, unless the start typed is dotted", async () => {
		await mkdir(join(dir, ".github"));
		await mkdir(join(dir, "src"));
		await writeFile(join(dir, ".env"), "");
		await writeFile(join(dir, "README.md"), "");
		const at = host(new NodeExecutionEnv({ cwd: dir }));
		assert.deepEqual(
			(await completeIn(at, dir, "", context)).entries.map(({ name }) => name),
			["src", "README.md", ".github", ".env"],
			"dotted last, each part folders first",
		);
		await writeFile(join(dir, "a.env"), "");
		assert.deepEqual(
			(await completeIn(at, dir, ".e", context)).entries.map(({ name }) => name),
			[".env", "a.env"],
			"a dotted start: by rank alone",
		);
	});
});

// Opus and Astra, ERNDL-710 path completion review: links were offered as files, unresolved.
describe("a link in a step", () => {
	it("to a folder is offered as a folder, with what it leads to as placed; one leading nowhere is not offered", async () => {
		await mkdir(join(dir, "real-folder"));
		await symlink(join(dir, "real-folder"), join(dir, "linked-folder"));
		await symlink(join(dir, "missing"), join(dir, "dangling"));
		await writeFile(join(dir, "file.txt"), "");
		await symlink(join(dir, "file.txt"), join(dir, "linked-file"));
		const found = await completeIn(host(new NodeExecutionEnv({ cwd: dir })), dir, "", context);
		assert.ok(!found.entries.some(({ name }) => name === "dangling"), "no link leading nowhere");
		assert.deepEqual(
			found.entries.find(({ name }) => name === "linked-folder"),
			{ name: "linked-folder", kind: "directory", placed: join(dir, "real-folder") },
			"a link to a folder is a folder",
		);
		assert.deepEqual(
			found.entries.find(({ name }) => name === "linked-file"),
			{ name: "linked-file", kind: "file", placed: join(dir, "file.txt") },
		);
	});
});

// Page audit round 2 (M6): the links were resolved only after the best were taken, so a link to a folder that ranks
// first among equals once resolved was cut.
describe("a link among equals", () => {
	it("is resolved before the best are taken: a link to a folder goes before the files it ties", async () => {
		for (let n = 1; n <= COMPLETE_MAX; n++) await writeFile(join(dir, `a${String(n).padStart(2, "0")}`), "");
		await mkdir(join(dir, "target"));
		const outside = await realpath(await mkdtemp(join(tmpdir(), "p4-files-complete-out-")));
		try {
			await symlink(outside, join(dir, "z"));
			const found = await completeIn(host(new NodeExecutionEnv({ cwd: dir })), dir, "", context);
			assert.equal(found.entries.length, COMPLETE_MAX);
			assert.deepEqual(
				found.entries.slice(0, 2),
				[
					{ name: "target", kind: "directory" },
					{ name: "z", kind: "directory", placed: outside },
				],
				"the folders first among equals, the linked one too",
			);
		} finally {
			await rm(outside, { recursive: true, force: true });
		}
	});
});

// Page audit round 2 (M6): the deadline didn't cover opening the folder, so a machine slow to open it held the step.
describe("a folder slow to open", () => {
	it("is cut at the deadline, and a reader that opens later is closed", async () => {
		let closed = false;
		let open: () => void = () => {};
		const slow = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
			openDirReader: () =>
				new Promise((resolve) => {
					open = () =>
						resolve({
							ok: true as const,
							value: {
								next: async () => ({ ok: true as const, value: { entries: [], unreadable: [], done: true } }),
								close: async () => {
									closed = true;
								},
							},
						});
				}),
		});
		const started = Date.now();
		const cut = await completeIn(host(slow), dir, "", context);
		assert.ok(Date.now() - started < COMPLETE_MS + 1_000, "ended at the deadline");
		assert.deepEqual(cut, { entries: [], partial: true });
		open();
		await new Promise((turn) => setTimeout(turn, 20));
		assert.equal(closed, true, "the late reader closed");
	});
});

// Astra A and B, ERNDL-1769 round 2: a short link to a path past 4,096 characters made the whole answer invalid.
describe("a link no answer can carry", () => {
	it("is left out, as a link leading nowhere: the step answers its other entries, valid", async () => {
		const ok = <T>(value: T) => ({ ok: true, value });
		const long = `C:\\${"projects\\".repeat(500)}file.txt`;
		const entries = [
			{ name: "a.md", path: "C:\\a.md", kind: "file" },
			{ name: "link", path: "C:\\link", kind: "symlink" },
		];
		const env = {
			openDirReader: async () =>
				ok({ next: async () => ok({ done: true, entries, unreadable: [] }), close: async () => {} }),
			canonicalPath: async () => ok(long),
			fileInfo: async () => ok({ kind: "file" }),
		} as unknown as ExecutionEnv;
		const found = await completeIn(host(env), "C:\\", "", context);
		assert.deepEqual(found.entries, [{ name: "a.md", kind: "file" }], "the long link left out");
		assert.equal(checkValue(FilesCompleted, { folder: "C:\\", ...found }), undefined, "a valid answer");
	});
});

// Opus and Astra, ERNDL-710 path completion review: entries the reader skips itself (FIFOs) weren't bounded.
describe("entries the machine skips", () => {
	it(
		"aren't offered, and a read of them that never ends is cut at the deadline",
		{ skip: process.platform === "win32" },
		async () => {
			const fifos = Array.from({ length: 30 }, (_, n) => join(dir, `fifo${n}`));
			await new Promise<void>((resolve, reject) =>
				execFile("mkfifo", fifos, (error) => (error ? reject(error) : resolve())),
			);
			await writeFile(join(dir, "plain.txt"), "");
			const real = await completeIn(host(new NodeExecutionEnv({ cwd: dir })), dir, "", context);
			assert.deepEqual(real, { entries: [{ name: "plain.txt", kind: "file" }], partial: false });
			// A reader still skipping when the deadline comes: as a folder of endless FIFOs reads.
			const endless = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
				openDirReader: async () => ({
					ok: true as const,
					value: { next: () => new Promise(() => undefined), close: async () => undefined },
				}),
			});
			const started = Date.now();
			const cut = await completeIn(host(endless), dir, "", context);
			assert.ok(Date.now() - started < COMPLETE_MS + 1_000, "ended at the deadline");
			assert.deepEqual(cut, { entries: [], partial: true }, "cut by the deadline");
		},
	);
});
