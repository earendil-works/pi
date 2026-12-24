// Only default checkout built-ins can skip live watching. An edit there fails the job instead of hanging a case.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { promisify } from "node:util";
import { fixedBuiltIns, guardBuiltIns } from "../src/api/v1/testing/checkout.ts";
import { PLUGINS } from "../src/install.ts";

describe("a test job's built-ins", () => {
	it("guards only the checkout, never a copy, a restart or a recorded base", () => {
		assert.equal(fixedBuiltIns({}), PLUGINS);
		assert.equal(fixedBuiltIns({ leaveOut: ["chrome"] }), PLUGINS);
		assert.equal(fixedBuiltIns({ builtIn: PLUGINS }), undefined);
		assert.equal(fixedBuiltIns({ shipped: [tmpdir()] }), undefined);
		assert.equal(fixedBuiltIns({ plugins: [tmpdir()] }), undefined);
		assert.equal(fixedBuiltIns({ dataDir: tmpdir() }), undefined);
		assert.equal(fixedBuiltIns({ bases: "recorded" }), undefined);
	});

	it("leaves a root linking another folder to the live watcher", async (t) => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-linked-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		const root = join(dir, "plugins");
		await mkdir(root);
		await symlink(PLUGINS, join(root, "linked"), process.platform === "win32" ? "junction" : "dir");
		assert.equal(guardBuiltIns(root), false);
	});

	it("fails a process waiting for a change to the guarded tree, naming the file and what to do", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-guarded-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "one"));
		const file = join(root, "one", "server.ts");
		await writeFile(file, "original");
		// Run the guard in its own process over a throwaway tree: no test edits the checkout itself.
		const guard = new URL("../src/api/v1/testing/checkout.ts", import.meta.url);
		const script = `import { guardBuiltIns } from ${JSON.stringify(guard.href)};
import { writeFile } from "node:fs/promises";
guardBuiltIns(process.argv[1]);
await writeFile(process.argv[2], "changed");
setInterval(() => {}, 1000);`;
		await assert.rejects(
			promisify(execFile)(
				process.execPath,
				["--conditions=source", "--input-type=module", "-e", script, root, file],
				{ timeout: 10_000 },
			),
			{ code: 1, stderr: /checkout changed at .*server\.ts; edit a copy with shipped or builtIn/ },
		);
	});
});
