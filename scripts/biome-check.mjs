// Runs `biome check --error-on-warnings` for the biome.json in the current directory.
// Native Biome has no Android (Termux) binary. There, fall back to Biome's
// Node WASM bindings, which check one file at a time.
// With --changed, only the files changed against origin/main (their merge base, uncommitted and untracked files
// included) under the current directory: a run over every file costs ~20 CPU-seconds, a changed file milliseconds.
// Usage: node scripts/biome-check.mjs [--write] [--changed]
import { execFileSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { matchesGlob, posix } from "node:path";
import { MemoryFileSystem, main, Workspace } from "@biomejs/wasm-nodejs";

// Past this many changed files one run over everything is as cheap, and the command line stays short.
const MAX_CHANGED = 500;
const write = process.argv.includes("--write");
const changed = process.argv.includes("--changed") ? changedFiles() : undefined;
if (changed?.length === 0) process.exit(0);

/**
 * The files changed against origin/main under the current directory, relative to it; undefined (check everything)
 * without an origin/main or past MAX_CHANGED files, where one run over everything is as cheap and the command line
 * stays short.
 */
function changedFiles() {
	const git = (...args) => {
		const result = spawnSync("git", args, { encoding: "utf8" });
		return result.status === 0 ? result.stdout.split("\n").filter(Boolean) : undefined;
	};
	const [base] = git("merge-base", "origin/main", "HEAD") ?? [];
	if (base === undefined) return undefined;
	const files = new Set([
		...(git("diff", "--name-only", "--relative", "--diff-filter=d", base) ?? []),
		...(git("ls-files", "--others", "--exclude-standard") ?? []),
	]);
	return files.size > MAX_CHANGED ? undefined : [...files];
}

// Same platform table as @biomejs/biome/bin/biome.
const hasNativeBinary = ["win32", "darwin", "linux"].includes(process.platform) && ["x64", "arm64"].includes(process.arch);

if (hasNativeBinary) {
	const biomeBin = createRequire(import.meta.url).resolve("@biomejs/biome/bin/biome");
	const paths = changed === undefined ? ["."] : ["--no-errors-on-unmatched", "--files-ignore-unknown=true", ...changed];
	const args = ["check", "--error-on-warnings", ...(write ? ["--write"] : []), ...paths];
	const result = spawnSync(process.execPath, [biomeBin, ...args], { stdio: "inherit" });
	if (result.error) throw result.error;
	process.exit(result.status ?? 1);
}

// The WASM API has no CLI file scanner. Git supplies tracked and untracked
// files while respecting .gitignore; biome.json supplies the include patterns.
// A negated pattern also excludes everything below a matching directory.
const configuration = JSON.parse(readFileSync("biome.json", "utf8"));
const patterns = configuration.files?.includes ?? ["**"];
const files = execFileSync("git", ["ls-files", "--cached", "--others", "--exclude-standard", "-z"], {
	encoding: "utf8",
})
	.split("\0")
	.filter(Boolean)
	.filter((path) => {
		let included = false;
		for (const pattern of patterns) {
			if (pattern.startsWith("!")) {
				const glob = pattern.replace(/^!+/, "");
				if (matchesGlob(path, glob) || matchesGlob(path, `${glob}/**`)) included = false;
			} else if (matchesGlob(path, pattern)) {
				included = true;
			}
		}
		return included;
	})
	.filter((path) => changed === undefined || changed.includes(path));

// The WASM workspace cannot read the disk. GritQL plugins referenced by
// biome.json must be preloaded into its in-memory file system, keyed by the
// configured path relative to the project ("./a.grit" becomes "a.grit").
main();
const fileSystem = new MemoryFileSystem();
for (const plugin of configuration.plugins ?? []) {
	fileSystem.insert(posix.normalize(plugin), readFileSync(plugin));
}
const workspace = Workspace.withFileSystem(fileSystem);
const { projectKey } = workspace.openProject({ path: process.cwd(), openUninitialized: true });
workspace.updateSettings({ projectKey, configuration, workspaceDirectory: "./" });

function withFile(path, content, run) {
	workspace.openFile({ projectKey, path, content: { type: "fromClient", content, version: 0 } });
	try {
		return run();
	} finally {
		workspace.closeFile({ projectKey, path });
	}
}

/**
 * Whether Biome handles `path` at all. The CLI skips files it does not know (a Dockerfile, a shell script); the WASM
 * workspace instead throws "The file does not exist in the workspace" when asked for their diagnostics.
 */
function supported(path) {
	const { featuresSupported } = workspace.fileFeatures({ projectKey, path, features: ["lint", "format"] });
	return featuresSupported.lint === "supported" || featuresSupported.format === "supported";
}

let failures = 0;
let checked = 0;
try {
	for (const path of files) {
		if (!supported(path)) continue;
		const original = readFileSync(path, "utf8");
		const fixed = write
			? withFile(
					path,
					original,
					() =>
						workspace.fixFile({
							projectKey,
							path,
							fixFileMode: "safeFixes",
							shouldFormat: false,
							ruleCategories: ["syntax", "lint", "action"],
						}).code,
				)
			: original;
		const { diagnostics, formatted } = withFile(path, fixed, () => {
			const { diagnostics } = workspace.pullDiagnostics({
				projectKey,
				path,
				categories: ["syntax", "lint", "action"],
				pullCodeActions: false,
			});
			// Like the CLI with formatWithErrors: false, skip formatting files with syntax errors.
			const syntax = workspace.pullDiagnostics({ projectKey, path, categories: ["syntax"], pullCodeActions: false });
			const formatted = syntax.errors === 0 ? workspace.formatFile({ projectKey, path }).code : fixed;
			return { diagnostics, formatted };
		});
		if (write && formatted !== original) writeFileSync(path, formatted);
		for (const diagnostic of diagnostics) {
			if (diagnostic.severity === "hint") continue;
			// Biome's WASM build reports its version as 0.0.0. Keep the real
			// schema URL for editors, but ignore only this spurious mismatch.
			if (
				path === "biome.json" &&
				diagnostic.category === "deserialize" &&
				diagnostic.description === "The configuration schema version does not match the CLI version 0.0.0"
			)
				continue;
			console.error(`${path}: ${diagnostic.severity} ${diagnostic.category ?? ""}: ${diagnostic.description}`);
			failures++;
		}
		if (!write && formatted !== original) {
			console.error(`${path}: formatting differs (run with --write)`);
			failures++;
		}
		checked++;
	}
} finally {
	workspace.free();
}
console.log(`Biome WASM: checked ${checked} files; ${failures} diagnostics.`);
if (failures > 0) process.exitCode = 1;
