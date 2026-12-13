// The repo check of stored definitions (`src/stored-check.ts`, `p4 stored`), over a repository of two plugins: each
// declared version a plugin's `stored.json` lacks fails the check, and writing adds it; a committed version changed in
// place fails, saying how to change the entry of a version that never shipped, and writing leaves the entry; a
// definition two plugins declare (one copied through a contract's re-export, by a plugin with no stored data of its
// own) fails in both, naming both, and neither is written; a version a plugin's server and worker code declare
// differently fails, before the first write and behind an unchanged server version; a layout B plugin's file is at its
// repository's top; a plugin without stored data gets no file. `p4 stored` prints the problems and exits 1. The base
// and every built-in plugin are current on main.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { readdir, readFile } from "node:fs/promises";
import { join } from "node:path";
import { afterEach, describe, it } from "node:test";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { PLUGINS, ROOT } from "../src/install.ts";
import { baseStored, checkedStored, repositoryStored, writtenStored } from "../src/stored-check.ts";
import { pluginRoot, writeFiles } from "./stored-plugins.ts";

/** A server facet declaring `body` at its top level. */
const server = (body: string) => `import { defineFacet, evolveTable, int, plugin, str } from "@earendil-works/p4/v1";
const p = plugin("acme.marks");
${body}
export default defineFacet(() => {});
`;

const V1 = `const Rows = p.table("rows", { version: 1, columns: { n: int() }, key: ["n"] });`;

/** A repository `acme` of plugins `marks` (its table) and `plain` (no stored data). */
const REPOSITORY = {
	"acme/package.json": JSON.stringify({ chord: { plugins: ["marks", "plain"] } }),
	"acme/marks/server.ts": server(V1),
	"acme/plain/server.ts": `import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n`,
};

/**
 * The guard of a case whose work is builds: building every built-in plugin's server and worker scripts takes about 1 s
 * alone and passed 120 s at load 260 (testing.md rule 3).
 */
const BUILDS = { timeout: 600_000 };

const closes: (() => Promise<void>)[] = [];

afterEach(async () => {
	for (const close of closes.splice(0)) await close();
});

/** A root holding `files`; its repository `acme`'s path. */
async function repository(files: Readonly<Record<string, string>>): Promise<string> {
	const root = await pluginRoot(files);
	closes.push(root.close);
	return join(root.root, "acme");
}

/** The repository at `dir` checked. */
async function checked(dir: string) {
	return checkedStored(await repositoryStored(dir, context));
}

describe("the repo check", () => {
	it("fails on each version a plugin's file lacks; writing adds them, a plugin without stored data gets none", async () => {
		const dir = await repository(REPOSITORY);
		assert.deepEqual((await checked(dir)).problems, [
			`acme/marks: acme.marks.rows (table) version 1 is not in ${join(dir, "marks", "stored.json")}: p4 stored --write adds it`,
		]);
		const written = await writtenStored(await repositoryStored(dir, context));
		assert.deepEqual(written, { problems: [], written: [join(dir, "marks", "stored.json")] });
		assert.deepEqual(await readdir(join(dir, "plain")), ["server.ts"]);
		assert.deepEqual((await checked(dir)).problems, []);
	});

	it("fails on a version changed in place, saying how to change a version that never shipped; writing keeps it", async () => {
		const dir = await repository(REPOSITORY);
		await writtenStored(await repositoryStored(dir, context));
		const file = join(dir, "marks", "stored.json");
		const committed = await readFile(file, "utf8");
		await writeFiles(dir, {
			"marks/server.ts": server(
				`const Rows = p.table("rows", { version: 1, columns: { n: int(), title: str() }, key: ["n"] });`,
			),
		});
		const [problem, ...more] = (await checked(dir)).problems;
		assert.deepEqual(more, []);
		assert.match(
			problem ?? "",
			/^acme\/marks: acme\.marks\.rows \(table\) version 1 changed in place: column title added\./,
		);
		assert.ok(
			problem?.endsWith(
				`If version 1 never shipped, delete its entry in ${file} and write it again (p4 stored --write)`,
			),
		);
		assert.equal((await writtenStored(await repositoryStored(dir, context))).written.length, 0);
		assert.equal(await readFile(file, "utf8"), committed, "writing leaves the committed entry");
	});

	it("fails on a definition two plugins declare, in each, naming both, and writes neither", async () => {
		const dir = await repository({
			...REPOSITORY,
			"acme/marks/store.ts": `import { int, plugin } from "@earendil-works/p4/v1";\nexport const Rows = plugin("acme.marks").table("rows", { version: 1, columns: { n: int() }, key: ["n"] });\nexport const NONE = 0;\n`,
			"acme/marks/contract.ts": `export { NONE } from "./store.ts";\n`,
			"acme/marks/server.ts": `import { defineFacet } from "@earendil-works/p4/v1";\nimport { Rows } from "./store.ts";\nexport default defineFacet(() => void Rows);\n`,
			// A consumer with no stored data of its own: its bundle copies the table through the contract.
			"acme/plain/server.ts": `import { defineFacet } from "@earendil-works/p4/v1";\nimport { NONE } from "../marks/contract.ts";\nexport default defineFacet(() => void NONE);\n`,
		});
		const why =
			"a plugin's stored definitions are its own; a contract file re-exporting from a module that declares stored " +
			"data copies the definition into every importer's bundle (plugins.md §6)";
		const { problems } = await checked(dir);
		assert.ok(
			problems.includes(`acme/marks: acme.marks.rows (table) is declared by acme/marks and acme/plain; ${why}`),
			"the owner's line names both",
		);
		assert.ok(
			problems.includes(`acme/plain: acme.marks.rows (table) is declared by acme/plain and acme/marks; ${why}`),
			"the copier's line names both",
		);
		assert.deepEqual((await writtenStored(await repositoryStored(dir, context))).written, [], "neither written");
	});

	it("fails on one version declared differently by a plugin's server and worker code, also before any write", async () => {
		const worker = (columns: string) =>
			`import { defineFacet, int, plugin, str } from "@earendil-works/p4/v1";\nconst p = plugin("acme.marks");\nconst Rows = p.table("rows", { version: 1, columns: ${columns}, key: ["n"] });\nexport default defineFacet(() => {});\n`;
		const dir = await repository({ ...REPOSITORY, "acme/marks/worker.ts": worker("{ n: int(), title: str() }") });
		const line =
			"acme/marks: acme.marks.rows (table) version 1 is declared differently in its server and worker code: column " +
			"title added";
		assert.ok((await checked(dir)).problems.includes(line), "the facets compared before the first write");
		assert.deepEqual((await writtenStored(await repositoryStored(dir, context))).written, []);
		await writeFiles(dir, { "marks/worker.ts": worker("{ n: int() }") });
		await writtenStored(await repositoryStored(dir, context));
		await writeFiles(dir, { "marks/worker.ts": worker("{ n: int(), title: str() }") });
		assert.ok(
			(await checked(dir)).problems.some((problem) =>
				problem.startsWith("acme/marks: acme.marks.rows (table) version 1 changed in place: column title added"),
			),
			"the worker's edit against the file, behind the server's unchanged version",
		);
	});

	it("checks the file it would write: a version only one facet declares is refused, the file left as it was", async () => {
		const worker = `import { defineFacet, int, plugin } from "@earendil-works/p4/v1";\nconst p = plugin("acme.marks");\n${V1}\nexport default defineFacet(() => {});\n`;
		const dir = await repository({ ...REPOSITORY, "acme/marks/worker.ts": worker });
		await writtenStored(await repositoryStored(dir, context));
		const file = join(dir, "marks", "stored.json");
		const committed = await readFile(file, "utf8");
		await writeFiles(dir, {
			"marks/server.ts": server(
				`${V1}\nconst RowsV2 = evolveTable(Rows, (t) => t.add("title", str({ default: "" })));`,
			),
		});
		const line =
			"acme/marks: acme.marks.rows (table) version 2 is in its server code's history, not its worker code's: a " +
			"definition in several of a plugin's facets has one history, the same in each";
		const written = await writtenStored(await repositoryStored(dir, context));
		assert.ok(written.problems.includes(line), "a version only one facet declares is refused before writing");
		assert.deepEqual(written.written, []);
		assert.equal(await readFile(file, "utf8"), committed);
		const first = await repository({
			...REPOSITORY,
			"acme/marks/server.ts": server(
				`${V1}\nconst RowsV2 = evolveTable(Rows, (t) => t.add("title", str({ default: "" })));`,
			),
			"acme/marks/worker.ts": worker,
		});
		assert.ok(
			(await writtenStored(await repositoryStored(first, context))).problems.includes(line),
			"also at the first write",
		);
	});

	it("writes nothing while a plugin's code can't be read, and keeps its readable facets' claims", async () => {
		const dir = await repository({
			"acme/package.json": JSON.stringify({ chord: { plugins: ["marks", "plain", "other"] } }),
			"acme/other/server.ts": `import { defineFacet, int, plugin } from "@earendil-works/p4/v1";\nconst Own = plugin("acme.other").table("own", { version: 1, columns: { n: int() }, key: ["n"] });\nexport default defineFacet(() => void Own);\n`,
			"acme/marks/store.ts": `import { int, plugin } from "@earendil-works/p4/v1";\nexport const Rows = plugin("acme.marks").table("rows", { version: 1, columns: { n: int() }, key: ["n"] });\nexport const NONE = 0;\n`,
			"acme/marks/contract.ts": `export { NONE } from "./store.ts";\n`,
			"acme/marks/server.ts": `import { defineFacet } from "@earendil-works/p4/v1";\nimport { Rows } from "./store.ts";\nexport default defineFacet(() => void Rows);\n`,
			"acme/marks/worker.ts": `throw new Error("marks: broken worker");\nexport default {};\n`,
			"acme/plain/server.ts": `import { defineFacet } from "@earendil-works/p4/v1";\nimport { NONE } from "../marks/contract.ts";\nexport default defineFacet(() => void NONE);\n`,
		});
		const { problems, written } = await writtenStored(await repositoryStored(dir, context));
		assert.ok(problems.some((line) => line.includes("marks: broken worker")));
		assert.ok(
			problems.some((line) =>
				line.startsWith("acme/plain: acme.marks.rows (table) is declared by acme/plain and acme/marks"),
			),
			"the readable server facet's claim kept",
		);
		assert.deepEqual(written, [], "nothing written while a plugin can't be read, also another plugin's clean file");
	});

	it("keeps a layout B plugin's stored.json at its repository's top, beside package.json", async () => {
		const root = await pluginRoot({
			"acme/package.json": JSON.stringify({}),
			"acme/src/plugin.ts": `import { plugin } from "@earendil-works/p4/v1";\nexport const p = plugin("acme.marks");\n`,
			"acme/src/server.ts": server(V1),
		});
		closes.push(root.close);
		const dir = join(root.root, "acme");
		assert.deepEqual((await writtenStored(await repositoryStored(dir, context))).written, [join(dir, "stored.json")]);
	});

	it("is what p4 stored prints, exiting 1 on a problem", async () => {
		const dir = await repository(REPOSITORY);
		const run = promisify(execFile)(
			process.execPath,
			["--conditions=source", "--disable-warning=ExperimentalWarning", join(ROOT, "src", "bin.ts"), "stored", dir],
			{ timeout: 120_000 },
		);
		await assert.rejects(run, (error: { code: number; stderr: string }) => {
			assert.equal(error.code, 1);
			assert.match(error.stderr, /acme\/marks: acme\.marks\.rows \(table\) version 1 is not in/);
			return true;
		});
	});

	it("finds the base and every built-in plugin current", BUILDS, async () => {
		const items = [await baseStored(), ...(await repositoryStored(PLUGINS, context))];
		assert.deepEqual(checkedStored(items).problems, []);
	});
});
