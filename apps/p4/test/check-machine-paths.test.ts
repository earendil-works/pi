// The machine-paths guard (`scripts/check-machine-paths.ts`, `npm run check:machine-paths`) on a tree of its own: it
// reports `node:path` in a file a page or worker facet loads (an entry, or one it imports), a `"/"` split of a
// path-named value, and a `FolderPath` minted outside `/v1`; it passes a server facet's `node:path`, a split of a value
// no path name holds, comments, tests, the rules' own file, and a line whose `machine-paths:` comment says why; and it
// passes p4's own code.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/check-machine-paths.ts", import.meta.url));

/** The guard's report on `root` (its exit code and lines; none for the app itself). */
function guard(root?: string): { readonly code: number | null; readonly lines: readonly string[] } {
	const ran = spawnSync(
		process.execPath,
		["--disable-warning=ExperimentalWarning", SCRIPT, ...(root === undefined ? [] : [root])],
		{ encoding: "utf8", timeout: 60_000 },
	);
	return { code: ran.status, lines: ran.stdout.split("\n").filter((line) => line !== "") };
}

/** A tree of `files` (path to text) in a temporary root; its root. */
async function tree(files: Readonly<Record<string, string>>): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "p4-machine-paths-"));
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
	await mkdir(join(root, "src"), { recursive: true });
	return root;
}

describe("the machine-paths guard", () => {
	it("reports node:path a page or worker loads, a path's split, and a FolderPath minted by hand", async (t) => {
		const root = await tree({
			"plugins/acme/web.tsx": 'import { helper } from "./helper.ts";\n',
			"plugins/acme/helper.ts": 'import { join } from "node:path";\n',
			"plugins/acme/worker.ts": 'import { win32 } from "node:path";\n',
			"plugins/acme/server.ts": [
				'import { join } from "node:path";',
				'const names = folder.split("/");',
				'const full = home.startsWith("/");',
				"const placed = typed as FolderPath;",
				"const Column = str<FolderPath>();",
			].join("\n"),
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		const { code, lines } = guard(root);
		assert.equal(code, 1);
		assert.deepEqual(
			lines
				.filter((line) => !line.startsWith("check:"))
				.map((line) => line.slice(0, line.indexOf(": ", line.indexOf(":") + 1))),
			[
				"plugins/acme/server.ts:2",
				"plugins/acme/server.ts:3",
				"plugins/acme/server.ts:4",
				"plugins/acme/server.ts:5",
				"plugins/acme/helper.ts:1",
				"plugins/acme/worker.ts:1",
			],
			"the guard's findings",
		);
	});

	it("passes a server's node:path, other strings' splits, comments, tests, the rules and a line that says why", async (t) => {
		const root = await tree({
			"plugins/acme/server.ts": [
				'import { join } from "node:path";',
				'const parts = mime.split("/");',
				'// folder.split("/") in a comment',
				"// machine-paths: a URL's path, never a machine's.",
				'const segments = path.split("/");',
			].join("\n"),
			"plugins/acme/test/server.test.ts": 'const names = folder.split("/");\nconst f = "x" as FolderPath;\n',
			"plugins/acme/worker.ts":
				'// machine-paths: the worker\'s own data folder.\nimport { join } from "node:path";\n',
			"src/api/v1/shared/full-paths.ts": 'const posix = (path) => path.startsWith("/");\n',
			"src/api/v1/shared/ids.ts": "return joined as FolderPath;\n",
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(guard(root), { code: 0, lines: [] }, "nothing reported");
	});

	it("passes p4's own code", () => {
		assert.deepEqual(guard(), { code: 0, lines: [] });
	});
});
