#!/usr/bin/env node
/**
 * Release script for pi-mono
 *
 * Usage:
 *   node scripts/release.mjs <major|minor|patch>
 *   node scripts/release.mjs <x.y.z>
 *
 * Steps:
 * 1. Check the npm version, for uncommitted changes, and that CI passed for main
 * 2. Verify every public workspace package is registered on npm,
 *    pin the newest model catalog for Nix, and build with it
 * 3. Bump version via npm run version:xxx or set an explicit version
 * 4. Update CHANGELOG.md files: [Unreleased] -> [version] - date
 * 5. Regenerate release artifacts
 * 6. Run checks
 * 7. Commit and tag the release
 * 8. Add new [Unreleased] section to changelogs
 * 9. Commit next-cycle changelog updates
 * 10. Push main and the tag to trigger CI publication and verified pi.dev announcement
 */

import { execSync, spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { waitForCi } from "./release-ci.mjs";
import { getPublicWorkspacePackages, getReleasedChangelogs } from "./release-packages.mjs";
import { hydrateModelCatalogBytes, updateModelCatalogPin } from "./update-model-catalog-pin.mjs";

const RELEASE_TARGET = process.argv[2];
const BUMP_TYPES = new Set(["major", "minor", "patch"]);
const SEMVER_RE = /^\d+\.\d+\.\d+$/;

if (!RELEASE_TARGET || (!BUMP_TYPES.has(RELEASE_TARGET) && !SEMVER_RE.test(RELEASE_TARGET))) {
	console.error("Usage: node scripts/release.mjs <major|minor|patch|x.y.z>");
	process.exit(1);
}

function run(cmd, options = {}) {
	console.log(`$ ${cmd}`);
	try {
		return execSync(cmd, { encoding: "utf-8", stdio: options.silent ? "pipe" : "inherit", ...options });
	} catch (e) {
		if (!options.ignoreError) {
			console.error(`Command failed: ${cmd}`);
			process.exit(1);
		}
		return null;
	}
}

function getVersion() {
	const pkg = JSON.parse(readFileSync("packages/ai/package.json", "utf-8"));
	return pkg.version;
}

function assertPackagesAreRegisteredWithNpm() {
	const packageNames = getPublicWorkspacePackages().map((pkg) => pkg.name);
	const unregisteredPackages = [];

	console.log("Checking npm package registration...");
	for (const packageName of packageNames) {
		const result = spawnSync(process.platform === "win32" ? "npm.cmd" : "npm", ["view", packageName, "version", "--json"], {
			encoding: "utf8",
			stdio: ["ignore", "pipe", "pipe"],
		});

		if (result.status === 0 && result.stdout.trim()) {
			console.log(`  ${packageName}`);
			continue;
		}

		const output = [result.stdout, result.stderr, result.error?.message].filter(Boolean).join("\n");
		if (output.includes("E404") || output.includes("404 Not Found")) {
			unregisteredPackages.push(packageName);
			continue;
		}

		throw new Error(output ? `Failed to query npm registration for ${packageName}\n${output}` : `Failed to query npm registration for ${packageName}`);
	}

	if (unregisteredPackages.length > 0) {
		throw new Error(`The following public workspace packages are not registered on npm:\n${unregisteredPackages.map((packageName) => `  ${packageName}`).join("\n")}\nRegister them before running a release.`);
	}

	console.log("  All public workspace packages are registered on npm\n");
}

const MODEL_CATALOG_PIN = "nix/model-catalog.json";

// Release tags are immutable, so the tagged Nix pin must already build the
// release. Pin the newest catalog unconditionally (`--if-stale` only avoids pin
// churn on main), then run the Nix build's steps: hydrate the checkout's model
// data from it and build offline. This catches e.g. source that references a
// model the catalog lacks. On failure, restore the committed pin so the
// worktree is clean for a rerun.
async function pinAndBuildWithNewestModelCatalog() {
	const root = process.cwd();
	const committedPin = readFileSync(MODEL_CATALOG_PIN, "utf8");
	const restored = `${MODEL_CATALOG_PIN} was restored. Run \`npm run generate:models\` to restore local model data, then rerun the release.`;
	let revision;
	let result;
	try {
		const pin = await updateModelCatalogPin(root);
		revision = pin.revision;
		console.log(`  Pinned model catalog ${revision}`);
		hydrateModelCatalogBytes(root, pin.bytes);
		console.log("$ npm run build:offline");
		const npm = process.platform === "win32" ? "npm.cmd" : "npm";
		result = spawnSync(npm, ["run", "build:offline"], { stdio: "inherit" });
	} finally {
		if (result?.status !== 0) writeFileSync(MODEL_CATALOG_PIN, committedPin);
	}
	// Only a build that ran and exited non-zero says anything about the catalog.
	if (result.error || result.signal) {
		const cause = result.error ? result.error.message : `it was stopped by ${result.signal}`;
		console.error(`Error: npm run build:offline did not complete: ${cause}.\n${restored}`);
		process.exit(1);
	}
	if (result.status !== 0) {
		console.error(
			`Error: the build with the newest published model catalog ${revision} failed; the Nix build of the release tag would fail too.\n` +
				"If the errors concern model IDs, types, or APIs, the catalog predates main: publish one from main (Publish Model Catalog workflow).\n" +
				"Otherwise fix the build (e.g. run `npm ci --ignore-scripts` if node_modules is out of date).\n" +
				restored,
		);
		process.exit(1);
	}
}

function compareVersions(a, b) {
	const aParts = a.split(".").map(Number);
	const bParts = b.split(".").map(Number);

	for (let i = 0; i < 3; i++) {
		const diff = (aParts[i] || 0) - (bParts[i] || 0);
		if (diff !== 0) {
			return diff;
		}
	}

	return 0;
}

function shellQuote(value) {
	return `'${value.replace(/'/g, `'\\''`)}'`;
}

function removeStaleWorkspaceLockEntries() {
	const workspaceVersions = new Map(
		getPublicWorkspacePackages().map((pkg) => [pkg.name, pkg.version]),
	);
	const lockPath = "package-lock.json";
	const lock = JSON.parse(readFileSync(lockPath, "utf8"));
	let removed = 0;

	for (const [path, pkg] of Object.entries(lock.packages)) {
		if (!path.startsWith("packages/") || pkg.link === true) {
			continue;
		}
		for (const [name, version] of workspaceVersions) {
			if (path.endsWith(`/node_modules/${name}`) && pkg.version !== version) {
				delete lock.packages[path];
				removed++;
				break;
			}
		}
	}

	if (removed > 0) {
		writeFileSync(lockPath, `${JSON.stringify(lock, null, "\t")}\n`);
		console.log(`Removed ${removed} stale workspace package lock ${removed === 1 ? "entry" : "entries"}.`);
	}
}

function stageChangedFiles() {
	const output = run("git ls-files -m -o -d --exclude-standard", { silent: true });
	const paths = [...new Set((output || "").split("\n").map((line) => line.trim()).filter(Boolean))];
	if (paths.length === 0) {
		return;
	}

	run(`git add -- ${paths.map(shellQuote).join(" ")}`);
}

function bumpOrSetVersion(target) {
	const currentVersion = getVersion();

	if (BUMP_TYPES.has(target)) {
		console.log(`Bumping version (${target})...`);
		run(`npm run version:${target}`);
	} else {
		if (compareVersions(target, currentVersion) <= 0) {
			console.error(`Error: explicit version ${target} must be greater than current version ${currentVersion}.`);
			process.exit(1);
		}

		console.log(`Setting explicit version (${target})...`);
		run(`npm version ${target} --workspace packages --no-git-tag-version --no-workspaces-update && node scripts/sync-versions.js && npm install --package-lock-only --ignore-scripts`);
	}

	// npm version can temporarily install the previous workspace versions before
	// sync-versions updates inter-package ranges. Remove those stale lock entries,
	// refresh the lockfile, then hydrate from the final dependency graph.
	removeStaleWorkspaceLockEntries();
	run("npm install --package-lock-only --ignore-scripts");
	run("npm ci --ignore-scripts");
	// sync-versions gave Pi Roam the new version: its example plugin (the scaffold's output) pins it.
	run("npm run examples:write --workspace apps/roam");
	return getVersion();
}

function updateChangelogsForRelease(version) {
	const date = new Date().toISOString().split("T")[0];
	const changelogs = getReleasedChangelogs();

	for (const changelog of changelogs) {
		const content = readFileSync(changelog, "utf-8");

		if (!content.includes("## [Unreleased]")) {
			console.log(`  Skipping ${changelog}: no [Unreleased] section`);
			continue;
		}

		const updated = content.replace(
			"## [Unreleased]",
			`## [${version}] - ${date}`
		);
		writeFileSync(changelog, updated);
		console.log(`  Updated ${changelog}`);
	}
}

function addUnreleasedSection() {
	const changelogs = getReleasedChangelogs();
	const unreleasedSection = "## [Unreleased]\n\n";

	for (const changelog of changelogs) {
		const content = readFileSync(changelog, "utf-8");

		// Insert after "# Changelog\n\n"
		const updated = content.replace(
			/^(# Changelog\n\n)/,
			`$1${unreleasedSection}`
		);
		writeFileSync(changelog, updated);
		console.log(`  Added [Unreleased] to ${changelog}`);
	}
}

// Main flow
console.log("\n=== Release Script ===\n");

// 1. Check the npm version, for uncommitted changes, and that CI passed for main
// The release rewrites package-lock.json. npm 10 (bundled with Node 22) drops the `libc`
// fields that tell npm which native packages are glibc and which are musl builds.
console.log("Checking npm version...");
const npmVersion = run("npm --version", { silent: true }).trim();
if (Number(npmVersion.split(".")[0]) < 11) {
	console.error(`Error: the release needs npm 11 or newer to write package-lock.json; found npm ${npmVersion}.`);
	console.error("Run `npm install -g npm@11` or use a Node version that bundles npm 11 or newer.");
	process.exit(1);
}
console.log(`  npm ${npmVersion}\n`);

console.log("Checking for uncommitted changes...");
const status = run("git status --porcelain", { silent: true });
if (status && status.trim()) {
	console.error("Error: Uncommitted changes detected. Commit or stash first.");
	console.error(status);
	process.exit(1);
}
console.log("  Working directory clean\n");

// The tests are CI's: the release commit only changes versions, changelogs and generated files on top of main.
// PI_RELEASE_SKIP_CI=1 skips the wait, e.g. when main's newest commit has no run (a workflow pushed it). Nothing is
// published untested either way: the tag's own CI run must pass first (ci-passed.yml).
if (process.env.PI_RELEASE_SKIP_CI === "1") {
	console.log("Skipping the check of main's CI (PI_RELEASE_SKIP_CI=1)\n");
} else {
	console.log("Checking that CI passed for main...");
	run("git fetch --quiet origin main");
	const head = run("git rev-parse HEAD", { silent: true }).trim();
	if (head !== run("git rev-parse FETCH_HEAD", { silent: true }).trim()) {
		console.error("Error: HEAD is not origin/main's newest commit. Pull and push first.");
		process.exit(1);
	}
	try {
		await waitForCi(head);
	} catch (error) {
		console.error(`Error: ${error.message}`);
		process.exit(1);
	}
	console.log(`  CI passed for ${head}\n`);
}

// 2. Verify npm package registration before modifying the worktree.
assertPackagesAreRegisteredWithNpm();

// Pin and verify the Nix model catalog before modifying versions, so the pin
// lands in the release commit and a failure leaves the worktree clean.
console.log("Pinning and building with the newest model catalog for Nix...");
await pinAndBuildWithNewestModelCatalog();
console.log();

// 3. Bump or set version
const version = bumpOrSetVersion(RELEASE_TARGET);
console.log(`  New version: ${version}\n`);

// 4. Update changelogs
console.log("Updating CHANGELOG.md files...");
updateChangelogsForRelease(version);
console.log();

// 5. Regenerate release artifacts
console.log("Regenerating release artifacts...");
run("npm run generate:models");
run("npm run check:model-data");
run("npm run install-lock:coding-agent");
console.log();

// 6. Run checks
console.log("Running checks...");
run("npm run check");
console.log();

console.log("Building packages...");
run("npm run build:offline");
console.log();

// What plugins are built against from this release on: later changes are held to it (test/released-contracts.test.ts).
console.log("Writing down what Pi Roam's plugins are built against...");
run("npm run contracts:write --workspace apps/roam");
console.log();

console.log("Checking the packed coding-agent consumer install...");
run("npm run check:package-install");
console.log();

// 7. Commit and tag
console.log("Committing and tagging...");
stageChangedFiles();
run(`git commit -m "Release v${version}"`);
run(`git tag v${version}`);
console.log();

// 8. Add new [Unreleased] sections
console.log("Adding [Unreleased] sections for next cycle...");
addUnreleasedSection();
console.log();

// 9. Commit
console.log("Committing changelog updates...");
stageChangedFiles();
run(`git commit -m "Add [Unreleased] section for next cycle"`);
console.log();

// 10. Push
console.log("Pushing to remote...");
run("git push origin main");
run(`git push origin v${version}`);
console.log();

console.log(`=== Prepared release v${version}; CI publication and pi.dev announcement start after the tag push ===`);
