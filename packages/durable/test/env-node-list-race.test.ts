import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import type * as FsPromises from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { afterEach, describe, expect, it, vi } from "vitest";
import { getOrThrow } from "../src/env/index.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";

const race = vi.hoisted(() => ({
	path: undefined as string | undefined,
	beforeLstat: undefined as (() => Promise<void>) | undefined,
}));

// Run a one-shot callback right before the lstat of `race.path`, as another process would between readdir and lstat;
// a callback that throws fails that lstat.
vi.mock("node:fs/promises", async (importOriginal) => {
	const actual = await importOriginal<typeof FsPromises>();
	return {
		...actual,
		lstat: (async (path: string, ...rest: unknown[]) => {
			const callback = race.beforeLstat;
			if (callback !== undefined && path === race.path) {
				race.beforeLstat = undefined;
				await callback();
			}
			return Reflect.apply(actual.lstat, undefined, [path, ...rest]);
		}) as typeof actual.lstat,
	};
});

const tempDirs: string[] = [];

afterEach(() => {
	race.path = undefined;
	race.beforeLstat = undefined;
	for (const dir of tempDirs.splice(0)) rmSync(dir, { recursive: true, force: true });
});

describe("NodeExecutionEnv.listDir under concurrent changes", () => {
	it("leaves out an entry removed between enumeration and lstat", async () => {
		const dir = join(tmpdir(), `pi-durable-list-race-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
		tempDirs.push(dir);
		writeFileSync(join(dir, "doc-1.jsonl"), "kept\n");
		writeFileSync(join(dir, "doc-2.jsonl.reclaim"), "replacement\n");
		// A writer replaces a sidecar: the reclaim file is renamed over its target after the reader enumerated it.
		race.path = join(dir, "doc-2.jsonl.reclaim");
		race.beforeLstat = async () => {
			const { rename } = await vi.importActual<typeof FsPromises>("node:fs/promises");
			await rename(join(dir, "doc-2.jsonl.reclaim"), join(dir, "doc-2.jsonl"));
		};

		const env = new NodeExecutionEnv({ cwd: dir });
		const entries = getOrThrow(await env.listDir(".", BACKGROUND_CONTEXT));

		expect(race.beforeLstat).toBeUndefined();
		expect(entries.map((entry) => entry.name)).toEqual(["doc-1.jsonl"]);
	});
});

/** An error as Node's lstat throws it, with `code`. */
function lstatError(code: string, path: string): NodeJS.ErrnoException {
	return Object.assign(new Error(`${code}: lstat '${path}'`), { code, syscall: "lstat", path });
}

describe("NodeExecutionEnv listings with entries whose metadata can't be read", () => {
	// Windows refuses lstat of the files it holds (C:\DumpStack.log.tmp: EPERM).
	it("reports such an entry in the reader's page and reads the rest of the directory", async () => {
		const dir = join(tmpdir(), `pi-durable-list-held-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
		tempDirs.push(dir);
		writeFileSync(join(dir, "a.txt"), "a");
		writeFileSync(join(dir, "held.tmp"), "held");
		race.path = join(dir, "held.tmp");
		race.beforeLstat = async () => {
			throw lstatError("EPERM", join(dir, "held.tmp"));
		};

		const reader = getOrThrow(await new NodeExecutionEnv({ cwd: dir }).openDirReader(".", BACKGROUND_CONTEXT));
		try {
			const page = getOrThrow(await reader.next(10, BACKGROUND_CONTEXT));
			expect(page.entries.map((entry) => entry.name)).toEqual(["a.txt"]);
			expect(page.unreadable.map(({ name, path, error }) => ({ name, path, code: error.code }))).toEqual([
				{ name: "held.tmp", path: join(dir, "held.tmp"), code: "permission_denied" },
			]);
			expect(page.done).toBe(true);
		} finally {
			await reader.close(BACKGROUND_CONTEXT);
		}
	});

	it("counts reported entries towards a page's maxEntries", async () => {
		const dir = join(tmpdir(), `pi-durable-list-held-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
		tempDirs.push(dir);
		writeFileSync(join(dir, "held.tmp"), "held");
		race.path = join(dir, "held.tmp");
		race.beforeLstat = async () => {
			throw lstatError("EBUSY", join(dir, "held.tmp"));
		};

		const reader = getOrThrow(await new NodeExecutionEnv({ cwd: dir }).openDirReader(".", BACKGROUND_CONTEXT));
		try {
			const page = getOrThrow(await reader.next(1, BACKGROUND_CONTEXT));
			expect([page.entries.length, page.unreadable.length, page.done]).toEqual([0, 1, false]);
			expect(getOrThrow(await reader.next(1, BACKGROUND_CONTEXT))).toEqual({
				entries: [],
				unreadable: [],
				done: true,
			});
		} finally {
			await reader.close(BACKGROUND_CONTEXT);
		}
	});

	it("fails listDir, whose listing must be complete", async () => {
		const dir = join(tmpdir(), `pi-durable-list-held-${Date.now()}-${Math.random().toString(36).slice(2)}`);
		mkdirSync(dir, { recursive: true });
		tempDirs.push(dir);
		writeFileSync(join(dir, "held.tmp"), "held");
		race.path = join(dir, "held.tmp");
		race.beforeLstat = async () => {
			throw lstatError("EPERM", join(dir, "held.tmp"));
		};

		const result = await new NodeExecutionEnv({ cwd: dir }).listDir(".", BACKGROUND_CONTEXT);

		expect(result.ok ? undefined : result.error.code).toBe("permission_denied");
	});
});
