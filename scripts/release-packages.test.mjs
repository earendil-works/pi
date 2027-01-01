import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getPublicWorkspacePackages, getReleasedChangelogs } from "./release-packages.mjs";

function writeManifest(directory, manifest) {
	mkdirSync(directory, { recursive: true });
	writeFileSync(join(directory, "package.json"), `${JSON.stringify(manifest)}\n`);
}

test("lists the non-private direct subfolders and ignores nested package.json files", (t) => {
	const root = mkdtempSync(join(tmpdir(), "pi-release-packages-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	writeManifest(join(root, "tui"), { name: "@test/tui", version: "1.0.0" });
	writeManifest(join(root, "ai"), { name: "@test/ai", version: "1.0.0" });
	writeManifest(join(root, "evals"), { name: "@test/evals", version: "1.0.0", private: true });
	mkdirSync(join(root, "notes"));
	// Leftover build output, as scripts/build-binaries.sh writes it, with a copy of the package's manifest.
	writeManifest(join(root, "ai", "binaries", "darwin-arm64"), { name: "@test/ai", version: "0.9.0" });

	assert.deepEqual(getPublicWorkspacePackages(root), [
		{ directory: join(root, "ai"), name: "@test/ai", version: "1.0.0" },
		{ directory: join(root, "tui"), name: "@test/tui", version: "1.0.0" },
	]);
});

// Pi Roam (apps/roam) is published by build-binaries.yml's publish-pi-roam alone, from the tarball pi-roam-release.yml
// packed: pi's publish list (scripts/publish.mjs, preview-packages.mjs) reads `packages/*` only, never `apps/`.
test("the repository's publish list holds no app, Pi Roam included", () => {
	const root = new URL("../packages", import.meta.url).pathname;
	const names = getPublicWorkspacePackages(root).map((pkg) => pkg.name);
	assert.ok(names.length > 0);
	assert.ok(!names.includes("@earendil-works/pi-roam"), names.join(", "));
	assert.ok(getPublicWorkspacePackages(root).every((pkg) => !pkg.directory.includes("/apps/")));
});

test("the changelogs of a release are the published packages' and Pi Roam's, no other app's", (t) => {
	const root = mkdtempSync(join(tmpdir(), "pi-released-changelogs-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	const packages = join(root, "packages");
	writeManifest(join(packages, "ai"), { name: "@test/ai", version: "1.0.0" });
	writeManifest(join(packages, "tui"), { name: "@test/tui", version: "1.0.0" });
	writeManifest(join(packages, "evals"), { name: "@test/evals", version: "1.0.0", private: true });
	writeManifest(join(root, "apps", "roam"), { name: "@earendil-works/pi-roam", version: "1.0.0" });
	writeManifest(join(root, "apps", "site"), { name: "@test/site", version: "1.0.0" });
	// `tui` has none.
	for (const directory of ["packages/ai", "packages/evals", "apps/roam", "apps/site"])
		writeFileSync(join(root, directory, "CHANGELOG.md"), "# Changelog\n");

	assert.deepEqual(getReleasedChangelogs(packages), [
		join(packages, "ai", "CHANGELOG.md"),
		join(root, "apps", "roam", "CHANGELOG.md"),
	]);
});

// The release inserts the next `## [Unreleased]` right below the title (release.mjs, `addUnreleasedSection`).
test("the repository's changelogs hold Pi Roam's, each one starting with its title alone", () => {
	const changelogs = getReleasedChangelogs(new URL("../packages", import.meta.url).pathname);
	assert.ok(changelogs.some((path) => path.endsWith(join("apps", "roam", "CHANGELOG.md"))));
	for (const path of changelogs) assert.match(readFileSync(path, "utf8"), /^# Changelog\n\n## \[/, path);
});
