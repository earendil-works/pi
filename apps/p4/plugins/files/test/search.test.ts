// A search for files by name below a folder (`search.ts`, `Files.search`, ERNDL-710) over a real environment on a
// folder of the case's own (Durable's `NodeExecutionEnv`, which has no `listFiles`: the walk), and over one with
// `listFiles` (a stand-in recording what it is asked): the best entries by `rankLabel` on their paths relative to the
// folder, at most `SEARCH_MAX`, files and folders, dotted paths after the rest unless the query is dotted; Pi's data
// folder pruned as the folder is listed (never opened, so a large one ahead of a match uses up nothing; a folder
// holding it is walked, as `listFiles` can't leave out a path); `listFiles` asked within the bounds (entries, time,
// `node_modules` left out) where the machine has it, and the walk where its daemon is older; the walk's cost within the
// same bounds: no more entries read than the bound, skipped ones counted, and stopped at its one deadline, also by a
// batch that never comes, the answer saying it was cut; the caller's cancellation stops it, also when a folder fails to
// open.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath, withAbortSignal } from "@earendil-works/p4/v1";
import { type ExecutionEnv, FileError, type MachineHost, NodeExecutionEnv } from "@earendil-works/p4/v1/server";
import { SEARCH_BOUNDS, SEARCH_MAX, searchFiles } from "../search.ts";

let dir: string;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-search-")));
});

afterEach(async () => {
	await rm(dir, { recursive: true, force: true });
});

/** A machine host over `env`, hiding `hidden`. */
const host = (env: ExecutionEnv, hidden: readonly string[] = []): MachineHost => ({
	env,
	hidden,
	platform: "posix",
	home: dir as FolderPath,
});

/** Writes empty files at `paths` (relative to the case's folder), their folders made. */
async function files(paths: readonly string[]): Promise<void> {
	for (const path of paths) {
		await mkdir(join(dir, path, ".."), { recursive: true });
		await writeFile(join(dir, path), "");
	}
}

describe("a search", () => {
	it("answers the best entries by their paths relative to the folder, files and folders, at most SEARCH_MAX", async () => {
		await files(["src/deploy.ts", "docs/deploy.md", "deploy", "src/other.ts", "node_modules/deploy.js"]);
		await mkdir(join(dir, "deploys"));
		const found = await searchFiles(host(new NodeExecutionEnv({ cwd: dir })), dir, "deploy", context);
		assert.deepEqual(
			found.files.map(({ path, kind }) => `${kind}:${path}`),
			["file:deploy", "directory:deploys", "file:docs/deploy.md", "file:src/deploy.ts"],
		);
		assert.equal(found.partial, false);
		await files(Array.from({ length: SEARCH_MAX + 5 }, (_, n) => `many/a${n}.txt`));
		assert.equal(
			(await searchFiles(host(new NodeExecutionEnv({ cwd: dir })), dir, "a", context)).files.length,
			SEARCH_MAX,
		);
	});

	it("leaves out Pi's data folder", async () => {
		await files(["data/secret.txt", "work/secret.txt"]);
		const found = await searchFiles(
			host(new NodeExecutionEnv({ cwd: dir }), [join(dir, "data")]),
			dir,
			"secret",
			context,
		);
		assert.deepEqual(
			found.files.map(({ path }) => path),
			["work/secret.txt"],
			"the data folder left out",
		);
	});
});

describe("dotted paths", () => {
	it("come after the rest, even when better ranked, unless the query is dotted", async () => {
		await files([
			".env",
			".config/env.ts",
			"src/.env.local",
			"src/environment.ts",
			"docs/setup-env.md",
			"docs/e-n-v.md",
		]);
		const at = host(new NodeExecutionEnv({ cwd: dir }));
		assert.deepEqual(
			(await searchFiles(at, dir, "env", context)).files.map(({ path }) => path),
			["docs/setup-env.md", "src/environment.ts", "docs/e-n-v.md", ".config/env.ts", ".env", "src/.env.local"],
			"dotted paths last, each part by rank",
		);
		assert.deepEqual(
			(await searchFiles(at, dir, ".env", context)).files.map(({ path }) => path)[0],
			".env",
			"a dotted query: by rank alone",
		);
	});
});

// Opus and Astra, ERNDL-710 review: the data folder was filtered after the listing, so it could use up the bounds.
describe("Pi's data folder", () => {
	it(
		"is pruned as the folder is walked: a large one ahead of a match uses up nothing",
		{ timeout: 120_000 },
		async () => {
			await mkdir(join(dir, "aaa-data"));
			await Promise.all(
				Array.from({ length: SEARCH_BOUNDS.entries + 50 }, (_, n) => writeFile(join(dir, "aaa-data", `f${n}`), "")),
			);
			await files(["zzz/match.txt"]);
			const opened: string[] = [];
			const env = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
				openDirReader: (path: string, ctx: typeof context) => {
					opened.push(path);
					return new NodeExecutionEnv({ cwd: dir }).openDirReader(path, ctx);
				},
			});
			const found = await searchFiles(host(env, [join(dir, "aaa-data")]), dir, "match", context);
			assert.deepEqual(
				found.files.map(({ path }) => path),
				["zzz/match.txt"],
				"the match found past the data folder",
			);
			assert.equal(found.partial, false);
			assert.ok(!opened.includes(join(dir, "aaa-data")), "the data folder never opened");
		},
	);

	it("held below the folder, makes the search walk instead of listFiles, which can't leave a path out", async () => {
		await files(["data/secret.txt", "work/secret.txt"]);
		let listings = 0;
		const env = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
			listFiles: async () => {
				listings += 1;
				return { ok: true as const, value: { entries: [], truncated: false } };
			},
		});
		const found = await searchFiles(host(env, [join(dir, "data")]), dir, "secret", context);
		assert.equal(listings, 0, "listFiles not asked");
		assert.deepEqual(
			found.files.map(({ path }) => path),
			["work/secret.txt"],
		);
	});
});

describe("listing", () => {
	it("asks the machine's listFiles within the bounds, node_modules left out, where it has one", async () => {
		const asked: unknown[] = [];
		const env = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
			listFiles: async (path: string, options: unknown) => {
				asked.push({ path, options });
				return {
					ok: true as const,
					value: { entries: [{ path: "src/a.ts", kind: "file" as const }], truncated: true },
				};
			},
		});
		const found = await searchFiles(host(env), dir, "a", context);
		assert.deepEqual(
			asked,
			[
				{
					path: dir,
					options: { exclude: ["node_modules"], maxEntries: SEARCH_BOUNDS.entries, timeoutMs: SEARCH_BOUNDS.ms },
				},
			],
			"asked within the bounds",
		);
		assert.deepEqual(found, {
			files: [{ path: "src/a.ts", kind: "file", score: found.files[0]!.score }],
			partial: true,
		});
	});

	it("walks where the machine's daemon is older than listFiles", async () => {
		await files(["src/a.ts"]);
		const env = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
			listFiles: async () => ({ ok: false as const, error: new FileError("not_supported", "no listFiles") }),
		});
		assert.deepEqual(
			(await searchFiles(host(env), dir, "a.ts", context)).files.map(({ path }) => path),
			["src/a.ts"],
		);
	});
});

/** `env` with each folder entry its readers give counted in `read.entries`, and each read delayed by `delayMs`. */
function counted(env: ExecutionEnv, read: { entries: number }, delayMs = 0): ExecutionEnv {
	return Object.assign(Object.create(env) as ExecutionEnv, {
		openDirReader: async (path: string, ctx: typeof context) => {
			const opened = await env.openDirReader(path, ctx);
			if (!opened.ok) return opened;
			const reader = opened.value;
			return {
				ok: true as const,
				value: {
					next: async (max: number, c: typeof context) => {
						if (delayMs > 0) await new Promise((resolve) => setTimeout(resolve, delayMs));
						const batch = await reader.next(max, c);
						if (batch.ok) read.entries += batch.value.entries.length;
						return batch;
					},
					close: (c: typeof context) => reader.close(c),
				},
			};
		},
	});
}

/** A stand-in machine whose one folder gives the batches `batches` makes, the last `stall`ing forever when asked. */
function stubbed(batches: (index: number) => { names: readonly string[]; done: boolean } | "stall"): ExecutionEnv {
	return Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
		openDirReader: async () => {
			let index = 0;
			return {
				ok: true as const,
				value: {
					next: async () => {
						const batch = batches(index++);
						// Never answers, whatever its context: the deadline must end the wait on it.
						if (batch === "stall") return new Promise(() => undefined);
						const entries = batch.names.map((name) => ({
							name,
							path: join(dir, name),
							kind: "directory" as const,
							size: 0,
							mtimeMs: 0,
						}));
						return { ok: true as const, value: { entries, done: batch.done } };
					},
					close: async () => undefined,
				},
			};
		},
	});
}

describe("the walk's cost", () => {
	// Opus and Astra, ERNDL-710 review: a batch that never came held the search past its time bound.
	it("ends at its one deadline when a batch never comes, cut", async () => {
		const env = stubbed((index) => (index === 0 ? { names: ["src"], done: false } : "stall"));
		const started = Date.now();
		const found = await searchFiles(host(env), dir, "src", context);
		const took = Date.now() - started;
		assert.ok(took < SEARCH_BOUNDS.ms + 1_000, `took ${took} ms, its deadline ${SEARCH_BOUNDS.ms} ms`);
		assert.equal(found.partial, true, "cut by the stalled batch's deadline");
		assert.deepEqual(
			found.files.map(({ path }) => path),
			["src"],
		);
	});

	// Opus and Astra, ERNDL-710 review: skipped entries weren't counted, so a folder of them was read without end.
	it("counts skipped entries towards its bound", async () => {
		let read = 0;
		const env = stubbed(() => {
			read += 1000;
			return { names: Array.from({ length: 1000 }, () => "node_modules"), done: false };
		});
		const started = Date.now();
		const found = await searchFiles(host(env), dir, "x", context);
		assert.ok(read <= SEARCH_BOUNDS.entries, `${read} entries read, at most ${SEARCH_BOUNDS.entries}`);
		assert.ok(Date.now() - started < SEARCH_BOUNDS.ms, "stopped by the count, not the time");
		assert.equal(found.partial, true, "cut at the count of skipped entries");
	});

	it("stops at the caller's cancellation, also when a folder fails to open", async () => {
		const caller = new AbortController();
		const env = Object.assign(Object.create(new NodeExecutionEnv({ cwd: dir })) as ExecutionEnv, {
			openDirReader: async () => {
				caller.abort(new Error("the composer moved on"));
				return { ok: false as const, error: new FileError("aborted", "aborted") };
			},
		});
		await assert.rejects(
			searchFiles(host(env), dir, "x", withAbortSignal(caller.signal, context)),
			/the composer moved on/,
			"the cancellation thrown",
		);
	});

	it("reads no more entries than its bound, and says the listing was cut", { timeout: 120_000 }, async () => {
		const over = SEARCH_BOUNDS.entries + 50;
		await mkdir(join(dir, "big"));
		await Promise.all(Array.from({ length: over }, (_, n) => writeFile(join(dir, "big", `f${n}`), "")));
		const read = { entries: 0 };
		const found = await searchFiles(host(counted(new NodeExecutionEnv({ cwd: dir }), read)), dir, "f1", context);
		assert.ok(
			read.entries <= SEARCH_BOUNDS.entries,
			`${read.entries} entries read, at most ${SEARCH_BOUNDS.entries}`,
		);
		assert.equal(found.partial, true, "cut at the entry bound");
	});

	it("stops at its time bound, and says the listing was cut", async () => {
		await files(Array.from({ length: 40 }, (_, n) => `d${n}/x.txt`));
		const read = { entries: 0 };
		const started = Date.now();
		const found = await searchFiles(host(counted(new NodeExecutionEnv({ cwd: dir }), read, 200)), dir, "x", context);
		const took = Date.now() - started;
		assert.ok(took < SEARCH_BOUNDS.ms + 1_000, `took ${took} ms, the bound ${SEARCH_BOUNDS.ms} ms and one read`);
		assert.equal(found.partial, true, "cut at the time bound");
	});
});
