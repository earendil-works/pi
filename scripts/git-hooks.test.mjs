import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const script = fileURLToPath(new URL("./git-hooks.mjs", import.meta.url));

test("only the main checkout sets a missing hooks path, and neither checkout replaces a configured one", (t) => {
	const root = mkdtempSync(join(tmpdir(), "pi-git-hooks-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const main = join(root, "main");
	const linked = join(root, "linked");
	const env = { PATH: process.env.PATH, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1" };
	const git = (...args) => execFileSync("git", args, { cwd: root, env, encoding: "utf8" }).trim();
	const hooks = () => git("-C", main, "config", "--get", "--default", "", "core.hooksPath");
	const setup = (cwd) => execFileSync(process.execPath, [script], { cwd, env, encoding: "utf8" });
	git("init", "--quiet", main);
	git("-C", main, "-c", "user.name=Test", "-c", "user.email=test@example.com", "commit", "--quiet", "--allow-empty", "-m", "test");
	git("-C", main, "worktree", "add", "--quiet", "--detach", linked);

	assert.match(setup(linked), /git config core\.hooksPath \.husky/);
	assert.equal(hooks(), "");
	assert.equal(setup(main), "");
	assert.equal(hooks(), ".husky");
	assert.equal(setup(linked), "");
	git("-C", main, "config", "core.hooksPath", "custom");
	for (const cwd of [linked, main]) {
		assert.equal(setup(cwd), "");
		assert.equal(hooks(), "custom");
	}
});
