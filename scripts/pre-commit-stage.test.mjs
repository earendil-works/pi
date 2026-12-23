import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { devNull, tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const hook = fileURLToPath(new URL("../.husky/pre-commit", import.meta.url));
const helper = fileURLToPath(new URL("./pre-commit-stage.mjs", import.meta.url));
const lockfileCheck = fileURLToPath(new URL("./check-lockfile-commit.mjs", import.meta.url));
const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");

const FORMATTED = "export const a = 1;\n";
const UNFORMATTED = "export  const a = 1;\n";

/**
 * A repository with the real hook and helper, whose `npm run check` formats every .ts file with Biome, writes the files
 * listed in `make-on-check` and fails while a file `red` exists.
 */
function repo(t) {
	const dir = mkdtempSync(join(tmpdir(), "pi-pre-commit-"));
	t.after(() => rmSync(dir, { recursive: true, force: true }));
	const env = { PATH: process.env.PATH, HOME: dir, GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: "1" };
	const git = (...args) => execFileSync("git", args, { cwd: dir, env, encoding: "utf8", maxBuffer: Infinity });
	const write = (path, text) => writeFileSync(join(dir, path), text);
	git("init", "--quiet");
	git("config", "user.name", "Test");
	git("config", "user.email", "test@example.com");
	write("README.md", "readme\n");
	write("CONTRIBUTING.md", "contributing\n");
	write(".gitignore", "node_modules\n");
	git("add", ".");
	git("commit", "--quiet", "-m", "base");
	mkdirSync(join(dir, "hooks"));
	copyFileSync(hook, join(dir, "hooks", "pre-commit"));
	mkdirSync(join(dir, "scripts"));
	write("scripts/pre-commit-stage.mjs", `import ${JSON.stringify(helper)};\n`);
	write("scripts/check-lockfile-commit.mjs", `import ${JSON.stringify(lockfileCheck)};\n`);
	write("biome.json", JSON.stringify({ files: { includes: ["**/*.ts"] }, linter: { enabled: false } }));
	write(
		"check.mjs",
		[
			'import { execFileSync } from "node:child_process";',
			'import { existsSync, readFileSync, writeFileSync } from "node:fs";',
			`execFileSync(process.execPath, [${JSON.stringify(biome)}, "check", "--write", "--no-errors-on-unmatched", "."], { stdio: "inherit" });`,
			'if (existsSync("make-on-check")) for (const path of readFileSync("make-on-check", "utf8").split("\\n").filter(Boolean)) writeFileSync(path, "made by the check\\n");',
			'process.exit(existsSync("red") ? 1 : 0);',
		].join("\n"),
	);
	write("package.json", JSON.stringify({ scripts: { check: "node check.mjs" } }));
	git("config", "core.hooksPath", "hooks");
	const commit = () => spawnSync("git", ["commit", "--quiet", "-m", "change"], { cwd: dir, env, encoding: "utf8" });
	const committed = (...args) => {
		const result = commit();
		assert.equal(result.status, 0, result.stdout + result.stderr);
		return result;
	};
	return {
		dir,
		git,
		write,
		commit,
		committed,
		head: (path) => git("show", `HEAD:${path}`),
		headFiles: () => git("ls-tree", "-r", "--name-only", "-z", "HEAD").split("\0").filter(Boolean),
		staged: () => git("diff", "--cached", "--name-only", "-z").split("\0").filter(Boolean),
	};
}

test("a file staged whole that a check failing elsewhere formatted is committed formatted at the next try", (t) => {
	const { dir, git, write, commit, committed, head } = repo(t);
	write("a.ts", UNFORMATTED);
	write("red", "");
	git("add", "a.ts");
	assert.notEqual(commit().status, 0);
	rmSync(join(dir, "red"));
	committed();
	assert.equal(head("a.ts"), FORMATTED);
});

test("a partly staged file the check changed stops the commit, staging nothing", (t) => {
	const { git, write, commit, staged } = repo(t);
	write("whole.ts", UNFORMATTED);
	write("partial file.ts", FORMATTED);
	git("add", "whole.ts", "partial file.ts");
	write("partial file.ts", `${FORMATTED}export  const b = 2;\n`);
	const result = commit();
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /The check changed partial file\.ts, which is only partly staged/);
	assert.equal(git("show", ":partial file.ts"), FORMATTED);
	assert.equal(git("show", ":whole.ts"), UNFORMATTED);
	assert.deepEqual(staged().sort(), ["partial file.ts", "whole.ts"]);
});

test("a partly staged file whose staged text is unformatted stops every try, not only the first", (t) => {
	const { git, write, commit } = repo(t);
	write("partial file.ts", UNFORMATTED);
	git("add", "partial file.ts");
	write("partial file.ts", `${UNFORMATTED}export const b = 2;\n`);
	assert.notEqual(commit().status, 0);
	const second = commit();
	assert.notEqual(second.status, 0);
	assert.match(second.stderr, /The staged text of partial file\.ts is not formatted/);
	git("add", "partial file.ts");
	const third = commit();
	assert.equal(third.status, 0, third.stdout + third.stderr);
	assert.equal(git("show", "HEAD:partial file.ts"), `${FORMATTED}export const b = 2;\n`);
});

test("a renamed file with a space in its name is staged as one path, not as the words of it", (t) => {
	const { git, write, committed, head, headFiles } = repo(t);
	git("mv", "README.md", "my notes.ts");
	write("my notes.ts", UNFORMATTED);
	git("add", "my notes.ts");
	write("my", "untracked\n");
	write("notes.ts", UNFORMATTED);
	committed();
	assert.equal(head("my notes.ts"), FORMATTED);
	assert.deepEqual(headFiles().sort(), [".gitignore", "CONTRIBUTING.md", "my notes.ts"]);
});

test("a staged deletion is never added back", (t) => {
	const { dir, git, committed, headFiles } = repo(t);
	git("rm", "--cached", "--quiet", "CONTRIBUTING.md");
	committed();
	assert.ok(!headFiles().includes("CONTRIBUTING.md"));
	assert.ok(existsSync(join(dir, "CONTRIBUTING.md")));
});

test("a path is staged literally: [ab].ts stages no a.ts", (t) => {
	const { git, write, committed, head, headFiles } = repo(t);
	write("[ab].ts", UNFORMATTED);
	git("add", "--", "[ab].ts");
	write("a.ts", UNFORMATTED);
	committed();
	assert.equal(head("[ab].ts"), FORMATTED);
	assert.ok(!headFiles().includes("a.ts"));
});

test("a path starting with a dash is staged as a path, not an option", (t) => {
	const { git, write, committed, head } = repo(t);
	write("-notes.ts", UNFORMATTED);
	git("add", "--", "-notes.ts");
	committed();
	assert.equal(head("-notes.ts"), FORMATTED);
});

test("a staged file missing from the working copy is not staged again when the check makes it", (t) => {
	const { dir, git, write, committed, head } = repo(t);
	write("gone.ts", FORMATTED);
	git("add", "gone.ts");
	rmSync(join(dir, "gone.ts"));
	write("make-on-check", "gone.ts\n");
	committed();
	assert.equal(head("gone.ts"), FORMATTED);
	assert.equal(readFileSync(join(dir, "gone.ts"), "utf8"), "made by the check\n");
});

test("the staged text of a staged file missing from the working copy is checked", (t) => {
	const { dir, git, write, commit } = repo(t);
	write("gone.ts", UNFORMATTED);
	git("add", "gone.ts");
	rmSync(join(dir, "gone.ts"));
	const result = commit();
	assert.notEqual(result.status, 0);
	assert.match(result.stderr, /The staged text of gone\.ts is not formatted/);
});

test("the staged text of a partly staged file over 1 MB is checked", (t) => {
	const { git, write, committed, head } = repo(t);
	// One line past execFileSync's default 1 MB output buffer, formatted as Biome leaves it.
	const big = `export const a = "${"x".repeat(1024 * 1024)}";\n`;
	write("big.ts", big);
	git("add", "big.ts");
	write("big.ts", `${big}export const b = 2;\n`);
	committed();
	assert.equal(head("big.ts"), big);
});

test("the staged text of a partly staged file is formatted as the check formats it: a ✖ stays a ✖", (t) => {
	const { git, write, committed, head } = repo(t);
	const signs = 'export const signs = "✖ ⚠ ℹ ✔";\n';
	write("signs.ts", signs);
	git("add", "signs.ts");
	write("signs.ts", `${signs}export const b = 2;\n`);
	committed();
	assert.equal(head("signs.ts"), signs);
});
