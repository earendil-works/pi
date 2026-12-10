// The `@` search through the machine's daemon (`file-index.ts`) over this machine's pi-env daemon, on a folder of the
// case's own: the daemon's matches answered, dotted paths last unless the query is dotted; one walk kept for every
// search of the same folder over the same connection, another folder starting a new one and ending the old; a stale
// walk refreshed in the background, a new file showing once the next walk is complete; `undefined` (the listing
// answers) where the machine has no daemon search or the folder holds Pi's data folder; `close` ending the walk.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FolderPath } from "@earendil-works/p4/v1";
import {
	Connection,
	type ExecutionEnv,
	LocalExecutionEnv,
	type MachineHost,
	NodeExecutionEnv,
	piEnvDaemons,
} from "@earendil-works/p4/v1/server";
import { eventually } from "../../../test/until.ts";
import { FileIndex } from "../file-index.ts";

let dir: string;
let connection: Connection;
let index: FileIndex;

beforeEach(async () => {
	dir = await realpath(await mkdtemp(join(tmpdir(), "p4-files-index-")));
	const daemon = piEnvDaemons().local;
	assert.ok(
		daemon !== undefined,
		"no pi-env daemon: set P4_PI_ENV_DAEMONS, or run `npm run build:daemon` in packages/env",
	);
	connection = new Connection({ command: [daemon] });
	index = new FileIndex();
});

afterEach(async () => {
	index.close();
	await connection.close();
	await rm(dir, { recursive: true, force: true });
});

/** A machine host over `env`, hiding `hidden`. */
const host = (env: ExecutionEnv, hidden: readonly string[] = []): MachineHost => ({
	env,
	hidden,
	platform: "posix",
	home: dir as FolderPath,
});

/** This machine's environment with the daemon's search, its opened and closed searches counted. */
function counted(): { readonly env: ExecutionEnv; readonly opened: string[]; closed: number } {
	const local = new LocalExecutionEnv({ cwd: dir, connection });
	const seen = { opened: [] as string[], closed: 0 };
	const env = Object.assign(Object.create(local) as ExecutionEnv, {
		openFileSearch: async (...args: Parameters<NonNullable<ExecutionEnv["openFileSearch"]>>) => {
			seen.opened.push(args[0]);
			const opened = await local.openFileSearch(...args);
			if (!opened.ok) return opened;
			const search = opened.value;
			return {
				ok: true as const,
				value: {
					query: search.query.bind(search),
					close: async (c: typeof context) => {
						seen.closed += 1;
						await search.close(c);
					},
				},
			};
		},
	});
	return Object.assign(seen, { env });
}

/** Writes empty files at `paths` (relative to the case's folder), their folders made. */
async function files(paths: readonly string[]): Promise<void> {
	for (const path of paths) {
		await mkdir(join(dir, path, ".."), { recursive: true });
		await writeFile(join(dir, path), "");
	}
}

/** The paths `index` answers for `query` in the case's folder over `at`. */
async function paths(at: MachineHost, query: string): Promise<readonly string[]> {
	const found = await index.search(at, dir, query, context);
	assert.ok(found !== undefined, "the daemon's search answered");
	return found.files.map(({ path }) => path);
}

describe("a search through the daemon", () => {
	it("answers the daemon's matches, dotted paths last unless the query is dotted", async () => {
		await files(["src/env.ts", ".env", ".config/env.json", "docs/environment.md"]);
		const at = host(counted().env);
		const plain = await paths(at, "env");
		assert.deepEqual(plain.slice(-2).toSorted(), [".config/env.json", ".env"], "dotted last");
		assert.deepEqual(plain.slice(0, -2).toSorted(), ["docs/environment.md", "src/env.ts"]);
		assert.equal((await paths(at, ".env"))[0], ".env", "a dotted query: the daemon's order");
	});

	it("keeps one walk for a folder over one connection; another folder starts a new one and ends the old", async () => {
		await files(["a/one.ts", "b/two.ts"]);
		const seen = counted();
		const at = host(seen.env);
		await paths(at, "one");
		await paths(at, "two");
		assert.deepEqual(seen.opened, [dir], "one walk for both searches");
		const other = await index.search(at, join(dir, "b"), "two", context);
		assert.deepEqual(
			other?.files.map(({ path }) => path),
			["two.ts"],
		);
		assert.deepEqual(seen.opened, [dir, join(dir, "b")], "another folder: a new walk");
		await eventually(
			() => seen.closed,
			(closed) => closed === 1,
		);
	});

	it("shows a new file once the stale walk's successor is complete", async () => {
		await files(["first.ts"]);
		const seen = counted();
		const at = host(seen.env);
		assert.deepEqual(await paths(at, "second"), []);
		await files(["second.ts"]);
		await eventually(
			() => paths(at, "second"),
			(found) => found.includes("second.ts"),
		);
		assert.ok(seen.opened.length >= 2, "walked again");
		await eventually(
			() => seen.closed,
			(closed) => closed >= 1,
		);
	});

	it("ends its walk at close", async () => {
		await files(["a.ts"]);
		const seen = counted();
		await paths(host(seen.env), "a");
		index.close();
		await eventually(
			() => seen.closed,
			(closed) => closed === 1,
		);
	});
});

describe("the listing answers instead", () => {
	it("where the machine has no daemon search, or the folder holds Pi's data folder", async () => {
		await files(["data/x.ts", "a.ts"]);
		assert.equal(await index.search(host(new NodeExecutionEnv({ cwd: dir })), dir, "a", context), undefined);
		const seen = counted();
		assert.equal(await index.search(host(seen.env, [join(dir, "data")]), dir, "a", context), undefined);
		assert.deepEqual(seen.opened, [], "no walk opened");
	});
});
