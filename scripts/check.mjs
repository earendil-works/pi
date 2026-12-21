// `npm run check`: the repository's checks, side by side instead of one after another, for the packages and for
// Pi Roam. Each step is a Node command (no shell), so it runs the same on Linux, macOS and Windows. A step's output
// is printed in one piece once it ends, under its name; the run fails if any step failed.
// Biome checks only the files changed against origin/main (`biome-check.mjs --changed`); CI and `--all` check every
// file.
// Usage: node scripts/check.mjs [--all]
import { spawn } from "node:child_process";
import { createRequire } from "node:module";
import { dirname, join } from "node:path";

// typescript's exports leave out its bin: found through its package.json, which they include.
const require = createRequire(import.meta.url);
const TSC = join(dirname(require.resolve("typescript/package.json")), "bin", "tsc");
const ROOT = process.cwd();
const ROAM = join(ROOT, "apps", "roam");

// tsc keeps what it checked in a build info file and rechecks only what an edit affects (5-6 s down to 1-2 s). The
// files live in the worktree's own node_modules/.cache (gitignored, one per worktree), so they never travel in git.
const CACHE = join(ROOT, "node_modules", ".cache", "check");
const BIOME_SCOPE = process.env.CI || process.argv.includes("--all") ? [] : ["--changed"];
const incremental = (name) => ["--incremental", "--tsBuildInfoFile", join(CACHE, `${name}.tsbuildinfo`)];

/** Each step: a name, its folder and its arguments to Node. */
const STEPS = [
	["biome", ROOT, ["scripts/biome-check.mjs", "--write", ...BIOME_SCOPE]],
	["model type comparisons", ROOT, ["scripts/check-model-type-comparison.mjs"]],
	["pinned deps", ROOT, ["scripts/check-pinned-deps.mjs"]],
	["runtime deps", ROOT, ["scripts/check-runtime-deps.mjs"]],
	["ts imports", ROOT, ["scripts/check-ts-relative-imports.mjs"]],
	["entry graphs", ROOT, ["scripts/check-entry-graphs.mjs"]],
	["coding-agent install lock", ROOT, ["scripts/generate-coding-agent-install-lock.mjs", "--check"]],
	["tsc", ROOT, [TSC, "--noEmit", ...incremental("root")]],
	[
		"tsc coding-agent examples",
		ROOT,
		[TSC, "--noEmit", "-p", "packages/coding-agent/examples/tsconfig.json", ...incremental("examples")],
	],
	["browser smoke", ROOT, ["scripts/check-browser-smoke.mjs"]],
	["roam biome", ROAM, ["../../scripts/biome-check.mjs", "--write", ...BIOME_SCOPE]],
	["roam tsc", ROAM, [TSC, "--noEmit", ...incremental("roam")]],
	["roam machine paths", ROAM, ["--disable-warning=ExperimentalWarning", "scripts/check-machine-paths.ts"]],
	// Every mutation rule's line still in its file, so whoever edits a guarded line updates its rule in that commit.
	[
		"roam mutation paths",
		ROAM,
		["--conditions=source", "--disable-warning=ExperimentalWarning", "--test", "test/mutation-paths.test.ts"],
	],
];

const results = await Promise.all(STEPS.map(([name, cwd, args]) => run(name, cwd, args)));
const failed = results.filter((result) => result.code !== 0);
for (const { name, code } of failed) console.error(`check failed: ${name} (exit ${code})`);
process.exit(failed.length === 0 ? 0 : 1);

/** Runs one step, printing its output in one piece when it ends. */
function run(name, cwd, args) {
	const started = performance.now();
	return new Promise((done) => {
		const child = spawn(process.execPath, args, { cwd, stdio: ["ignore", "pipe", "pipe"] });
		const output = [];
		child.stdout.on("data", (chunk) => output.push(chunk));
		child.stderr.on("data", (chunk) => output.push(chunk));
		child.on("close", (code) => {
			const seconds = ((performance.now() - started) / 1000).toFixed(1);
			const text = Buffer.concat(output).toString().trimEnd();
			console.log(`── ${name} (${seconds} s)${code === 0 ? "" : `: exit ${code}`}${text === "" ? "" : `\n${text}`}`);
			done({ name, code: code ?? 1 });
		});
	});
}
