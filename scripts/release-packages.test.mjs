import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import test from "node:test";
import { getPublicWorkspacePackages } from "./release-packages.mjs";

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

// p4 (apps/p4) is published by build-binaries.yml's publish-p4 alone, from the tarball its release test checked: pi's
// publish list (scripts/publish.mjs, preview-packages.mjs) reads `packages/*` only, never `apps/`.
test("the repository's publish list holds no app, p4 included", () => {
	const root = new URL("../packages", import.meta.url).pathname;
	const names = getPublicWorkspacePackages(root).map((pkg) => pkg.name);
	assert.ok(names.length > 0);
	assert.ok(!names.includes("@earendil-works/p4"), names.join(", "));
	assert.ok(getPublicWorkspacePackages(root).every((pkg) => !pkg.directory.includes("/apps/")));
});
