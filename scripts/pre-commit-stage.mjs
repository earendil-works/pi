// The pre-commit hook's staging around `npm run check`, which formats files in place: `record` before the check notes
// which staged files the check may stage again, `restage` after it stages those again. Several sessions share one
// checkout, so only a file staged whole is staged again whole: a partly staged file's unstaged hunks are someone else's.
// Usage: node scripts/pre-commit-stage.mjs record|restage
//   record: exits 1 when the staged text of a file that is not staged whole is not what Biome would leave.
//   restage: exits 1, staging nothing, when the check changed a partly staged file; else stages the files staged whole.
import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
	closeSync,
	copyFileSync,
	lstatSync,
	mkdirSync,
	mkdtempSync,
	openSync,
	readFileSync,
	rmSync,
	writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

// The folders `scripts/check.mjs` runs Biome in, the deepest first: a file is checked with the first one it is under.
const BIOME_FOLDERS = ["apps/roam/", ""];
const BIOME_CHECK = fileURLToPath(new URL("./biome-check.mjs", import.meta.url));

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
	const unformatted = unformattedEntries(notWhole);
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
	// No output limit: a commit of many files lists more names than execFileSync's default 1 MB buffer.
	return execFileSync("git", args, { encoding: "utf8", maxBuffer: Infinity, stdio: ["ignore", "pipe", "inherit"] })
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
 * The staged files whose staged text Biome would change. Each is written, its blob streamed by git (a file may exceed
 * any pipe buffer), at its path in a temporary copy of the folder it is checked in, beside that folder's biome.json,
 * and `biome-check.mjs --write` runs there: the check's own code path, on files, since Biome's stdin output passes
 * through its console's ASCII fallback (a staged "✖" comes back "×"). A file outside the includes stays as it
 * is. Lint errors that need no fix are the check's to report, in the working copy, so the run's status counts only
 * when it crashed.
 */
function unformattedEntries(entries) {
	const unformatted = [];
	for (const folder of BIOME_FOLDERS) {
		const inFolder = entries.filter((entry) => BIOME_FOLDERS.find((prefix) => entry.path.startsWith(prefix)) === folder);
		if (inFolder.length === 0) continue;
		const root = mkdtempSync(join(tmpdir(), "pi-pre-commit-biome-"));
		try {
			copyFileSync(join(folder, "biome.json"), join(root, "biome.json"));
			const files = inFolder.map((entry) => {
				const relative = entry.path.slice(folder.length);
				const file = join(root, relative);
				mkdirSync(dirname(file), { recursive: true });
				const fd = openSync(file, "w");
				try {
					execFileSync("git", ["cat-file", "blob", entry.blob], { stdio: ["ignore", fd, "inherit"] });
				} finally {
					closeSync(fd);
				}
				return { entry, relative, file, text: readFileSync(file) };
			});
			const result = spawnSync(
				process.execPath,
				[BIOME_CHECK, "--write", "--", ...files.map(({ relative }) => relative)],
				// Its diagnostics name the temporary copies, and the check reports them for the working copy.
				{ cwd: root, stdio: "ignore" },
			);
			if (result.error) throw result.error;
			if (result.signal !== null) throw new Error(`biome-check.mjs ended by ${result.signal}`);
			for (const { entry, file, text } of files) if (!readFileSync(file).equals(text)) unformatted.push(entry);
		} finally {
			rmSync(root, { recursive: true, force: true });
		}
	}
	return unformatted;
}
