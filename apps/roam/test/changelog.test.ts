// `changelogSince` (`/v1`, `src/api/v1/shared/changelog.ts`): What's new in a plugin since a version, the CHANGELOG's
// entries above that version's `## [x.y.z]` heading.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changelogSince } from "@earendil-works/pi-roam/v1";

const CHANGELOG = `# Changelog

All notable changes.

## [Unreleased]

## [1.3.0] - 2026-12-10

### Added

- Ranked votes.

## [1.2.0]

### Fixed

- Ties.
`;

describe("changelogSince", () => {
	it("gives the entries above the version's heading", () => {
		assert.equal(
			changelogSince(CHANGELOG, "1.2.0"),
			"## [Unreleased]\n\n## [1.3.0] - 2026-12-10\n\n### Added\n\n- Ranked votes.",
		);
	});

	it("gives null when the version has no heading", () => {
		assert.equal(changelogSince(CHANGELOG, "1.1.0"), null);
		assert.equal(changelogSince("no headings", "1.0.0"), null);
	});

	it("gives nothing when the version's heading is the first entry", () => {
		assert.equal(changelogSince("# Changelog\n\n## [1.2.0]\n\n- x\n", "1.2.0"), "");
	});
});
