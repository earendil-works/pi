import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { delimiter, join } from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./release-notes.mjs", import.meta.url));
const BLOB = "https://github.com/earendil-works/pi/blob/v1.0.0";

/** A repository with the coding agent, Pi Roam, two more public packages and a private one; `changelogs` by folder. */
function repository(t, changelogs) {
	const root = mkdtempSync(join(tmpdir(), "pi-release-notes-test-"));
	t.after(() => rmSync(root, { recursive: true, force: true }));
	for (const [directory, manifest] of [
		["packages/ai", { name: "@earendil-works/pi-ai" }],
		["packages/coding-agent", { name: "@earendil-works/pi-coding-agent" }],
		["packages/evals", { name: "@earendil-works/pi-evals", private: true }],
		["packages/tui", { name: "@earendil-works/pi-tui" }],
		["apps/roam", { name: "@earendil-works/pi-roam" }],
	]) {
		mkdirSync(join(root, directory), { recursive: true });
		writeFileSync(join(root, directory, "package.json"), JSON.stringify({ version: "1.0.0", ...manifest }));
	}
	for (const [directory, section] of Object.entries(changelogs)) {
		const text = `# Changelog\n\n## [Unreleased]\n\n- Not yet\n\n## [1.0.0] - 2026-01-02\n\n${section}\n\n## [0.9.0] - 2026-01-01\n\n- Old\n`;
		writeFileSync(join(root, directory, "CHANGELOG.md"), text);
	}
	return root;
}

function releaseNotes(root, args, env = process.env) {
	return spawnSync(process.execPath, [SCRIPT, ...args], { cwd: root, encoding: "utf8", env });
}

function extract(root, ...args) {
	const result = releaseNotes(root, ["extract", "--version", "1.0.0", "--tag", "v1.0.0", ...args]);
	assert.equal(result.status, 0, result.stderr);
	return result.stdout;
}

test("gives each package its section: coding agent, Pi Roam, then the others, links from each one's folder", (t) => {
	const root = repository(t, {
		"packages/ai": "### Added\n\n- Model ([docs](README.md#models))",
		"packages/coding-agent": "### Fixed\n\n- Bug ([docs](docs/usage.md), [ai](../ai/README.md))",
		"packages/evals": "### Added\n\n- Private",
		"packages/tui": "### Changed\n\n- Keys ([guide](https://example.com/guide))",
		"apps/roam": "### Added\n\n- Boards ([docs](docs/boards.md))",
	});
	assert.equal(
		extract(root),
		`## \`@earendil-works/pi-coding-agent\`

### Fixed

- Bug ([docs](${BLOB}/packages/coding-agent/docs/usage.md), [ai](${BLOB}/packages/ai/README.md))

## \`@earendil-works/pi-roam\`

### Added

- Boards ([docs](${BLOB}/apps/roam/docs/boards.md))

## \`@earendil-works/pi-ai\`

### Added

- Model ([docs](${BLOB}/packages/ai/README.md#models))

## \`@earendil-works/pi-tui\`

### Changed

- Keys ([guide](https://example.com/guide))
`,
	);
});

test("leaves out packages with no entries in the version or no changelog, Pi Roam's included", (t) => {
	const root = repository(t, {
		"packages/ai": "### Added\n\n### Fixed",
		"packages/coding-agent": "",
		"packages/tui": "- Keys",
	});
	assert.equal(extract(root), "## `@earendil-works/pi-tui`\n\n- Keys\n");
});

test("names the version alone when no package has entries", (t) => {
	assert.equal(extract(repository(t, { "packages/ai": "" })), "Release 1.0.0\n");
});

test("--changelog extracts one file without a package heading", (t) => {
	const root = repository(t, {
		"packages/ai": "- Model ([docs](README.md))",
		"packages/coding-agent": "- Bug ([docs](docs/usage.md))",
	});
	const agent = extract(root, "--changelog", "packages/coding-agent/CHANGELOG.md");
	assert.equal(agent, `- Bug ([docs](${BLOB}/packages/coding-agent/docs/usage.md))\n`);
	const ai = extract(root, "--changelog", "packages/ai/CHANGELOG.md", "--base-path", "packages/ai");
	assert.equal(ai, `- Model ([docs](${BLOB}/packages/ai/README.md))\n`);

	const missing = releaseNotes(root, ["extract", "--version", "1.0.0", "--changelog", "packages/tui/CHANGELOG.md"]);
	assert.equal(missing.status, 1);
	assert.match(missing.stderr, /Changelog does not exist/);
	const basePathAlone = releaseNotes(root, ["extract", "--version", "1.0.0", "--base-path", "packages/ai"]);
	assert.equal(basePathAlone.status, 1);
	assert.match(basePathAlone.stderr, /--base-path requires --changelog/);
});

test("shortens the longest section to GitHub's limit at whole entries, with a link to its changelog", (t) => {
	const entries = Array.from({ length: 2000 }, (_, index) => `- Entry ${index} ${"x".repeat(80)}`);
	const root = repository(t, {
		"packages/ai": `### Added\n\n${entries.join("\n")}\n\n### Fixed\n\n- Last`,
		"packages/coding-agent": "### Fixed\n\n- Bug",
		"packages/tui": "### Fixed\n\n- Keys",
	});
	const body = extract(root);
	assert.ok(body.length <= 125_000 && body.length > 124_800, `${body.length}`);
	assert.match(body, /^## `@earendil-works\/pi-coding-agent`\n\n### Fixed\n\n- Bug\n\n## `@earendil-works\/pi-ai`\n/);
	assert.match(body, /\n## `@earendil-works\/pi-tui`\n\n### Fixed\n\n- Keys\n$/);
	const cut = /(- Entry \d+ x+)\n\n_Shortened to fit this page: see the \[full changelog\]\((.*)\)\._\n\n## /.exec(body);
	assert.ok(entries.includes(cut[1]), "cut between entries, the emptied heading gone");
	assert.equal(cut[2], `${BLOB}/packages/ai/CHANGELOG.md`);
});

// A stand-in `gh` on PATH; on Windows the script runs `gh.cmd`, which Node does not start without a shell.
test("fix-github-releases leaves a release made by extract as it is", { skip: process.platform === "win32" }, (t) => {
	const root = repository(t, {
		"packages/ai": "- Model ([docs](README.md), [main](https://github.com/earendil-works/pi/blob/main/packages/ai/a.md))",
		"packages/coding-agent": "- Bug ([docs](docs/usage.md))",
		"apps/roam": "- Boards ([docs](docs/), [issue](https://github.com/earendil-works/pi/issues/1))",
	});
	const releases = [
		{ id: 1, tag_name: "v1.0.0", body: extract(root) },
		{ id: 2, tag_name: "v0.99.0", body: "- Older ([docs](docs/usage.md))" },
	];
	writeFileSync(join(root, "releases.jsonl"), releases.map((release) => JSON.stringify(release)).join("\n"));
	writeFileSync(join(root, "gh"), `#!/bin/sh\ncat "${join(root, "releases.jsonl")}"\n`);
	chmodSync(join(root, "gh"), 0o755);

	const env = { ...process.env, PATH: `${root}${delimiter}${process.env.PATH}` };
	const result = releaseNotes(root, ["fix-github-releases", "--dry-run"], env);
	assert.equal(result.status, 0, result.stderr);
	assert.doesNotMatch(result.stdout, /v1\.0\.0/);
	assert.match(result.stdout, /Would update v0\.99\.0 \(1 link\)/);
	assert.match(result.stdout, /Would update 1 release\./);
});
