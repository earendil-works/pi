// The pre-commit hook's staging around `npm run check`, which formats files in place: `record` before the check notes
// which staged files the check may stage again, `restage` after it stages those again. Several sessions share one
// checkout, so only a file staged whole is staged again whole: a partly staged file's unstaged hunks are someone else's.
// Usage: node scripts/pre-commit-stage.mjs record|restage
//   record: exits 1 when the staged text of a file that is not staged whole is not what Biome would leave.
//   restage: exits 1, staging nothing, when the check changed a partly staged file; else stages the files staged whole.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { lstatSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";

// The folders `scripts/check.mjs` runs Biome in, the deepest first: a file is checked with the first one it is under.
const BIOME_FOLDERS = ["apps/roam/", ""];
// Same platform table as @biomejs/biome/bin/biome; without a native binary (Android) the staged text goes unchecked.
const hasNativeBiome =
	["win32", "darwin", "linux"].includes(process.platform) && ["x64", "arm64"].includes(process.arch);

const command = process.argv[2];
if (command === "record") record();
else if (command === "restage") restage();
else throw new Error(`usage: pre-commit-stage.mjs record|restage (got ${command})`);

/**
 * Notes the staged files the check may stage again: each staged, a regular file in the working copy and identical to
 * its index version. A staged deletion, a file missing from the working copy (also when the check makes it again) and a
 * partly staged file are never staged again. Checks the staged text of every other staged file with Biome.
 */
function record() {
	const unstaged = new Set(gitNames(["diff", "--name-only", "-z", "--no-renames"]));
	const whole = [];
	const partial = [];
	const notWhole = [];
	for (const entry of stagedEntries()) {
		const present = isFile(entry.path);
		if (present && !unstaged.has(entry.path)) whole.push(entry.path);
		else {
			if (present) partial.push({ path: entry.path, hash: hashOf(entry.path) });
			if (entry.mode === "100644" || entry.mode === "100755") notWhole.push(entry);
		}
	}
	const unformatted = notWhole.filter((entry) => !stagedTextIsClean(entry));
	for (const { path } of unformatted) {
		console.error(
			`❌ The staged text of ${path} is not formatted (Biome would change it): stage its formatting (git add -p -- '${path}') and commit again.`,
		);
	}
	if (unformatted.length > 0) process.exit(1);
	writeFileSync(statePath(), JSON.stringify({ whole, partial }));
}

/**
 * Stages again the files `record` found staged whole that are still regular files; first stops the commit, staging
 * nothing, when the check changed a partly staged file. Runs before the hook acts on the check's result, so a check
 * that failed elsewhere leaves no formatted file staged whole looking partly staged at the next try.
 */
function restage() {
	const state = statePath();
	const { whole, partial } = JSON.parse(readFileSync(state, "utf8"));
	rmSync(state);
	const changed = partial.filter(({ path, hash }) => !isFile(path) || hashOf(path) !== hash);
	for (const { path } of changed) {
		console.error(
			`❌ The check changed ${path}, which is only partly staged: stage its formatting yourself (git add -p -- '${path}') and commit again.`,
		);
	}
	if (changed.length > 0) process.exit(1);
	const present = whole.filter(isFile);
	if (present.length === 0) return;
	execFileSync("git", ["--literal-pathspecs", "add", "--pathspec-from-file=-", "--pathspec-file-nul"], {
		input: present.map((path) => `${path}\0`).join(""),
		stdio: ["pipe", "inherit", "inherit"],
	});
}

/** The staged files that are not deletions, each with its index mode and blob, from `git diff --cached --raw -z`. */
function stagedEntries() {
	// -z --raw: ":<old mode> <new mode> <old blob> <new blob> <status>" NUL "<path>" NUL, per file (no renames, so one
	// path each).
	const fields = gitNames(["diff", "--cached", "--raw", "-z", "--no-renames", "--diff-filter=d"]);
	const entries = [];
	for (let i = 0; i < fields.length; i += 2) {
		const [, mode, , blob] = fields[i].split(" ");
		entries.push({ path: fields[i + 1], mode, blob });
	}
	return entries;
}

function gitNames(args) {
	return execFileSync("git", args, { encoding: "utf8", stdio: ["ignore", "pipe", "inherit"] })
		.split("\0")
		.filter((field) => field !== "");
}

function hashOf(path) {
	return createHash("sha256").update(readFileSync(path)).digest("hex");
}

function isFile(path) {
	return lstatSync(path, { throwIfNoEntry: false })?.isFile() === true;
}

/** Where `record` hands its notes to `restage`: in this worktree's git folder, which a commit holds the index lock of. */
function statePath() {
	return execFileSync("git", ["rev-parse", "--git-path", "pi-pre-commit-stage.json"], { encoding: "utf8" }).trim();
}

/**
 * Whether Biome leaves the staged text of a file as it is (`check --write` on stdin prints the text it would leave, the
 * text unchanged for a file outside its includes). Lint errors that need no fix are the check's to report, in the
 * working copy.
 */
function stagedTextIsClean({ path, blob }) {
	if (!hasNativeBiome) return true;
	const folder = BIOME_FOLDERS.find((prefix) => path.startsWith(prefix));
	const text = execFileSync("git", ["cat-file", "blob", blob], { stdio: ["ignore", "pipe", "inherit"] });
	const biome = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
	const result = spawnSync(
		process.execPath,
		[biome, "check", "--write", `--stdin-file-path=${path.slice(folder.length)}`],
		{ cwd: folder === "" ? "." : folder, input: text, stdio: ["pipe", "pipe", "inherit"] },
	);
	if (result.error) throw result.error;
	return result.status === 0 && text.equals(result.stdout);
}
