// What git prints, read (`git-parse.ts`): log records, `--name-status -z` and `--numstat -z` with renames and binary
// files, merged into changed files in path order.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { changedFiles, logRevisions, nameStatus, numStats } from "../git-parse.ts";

describe("git's output read", () => {
	it("reads log records, newest first as printed", () => {
		const out = "aaa\0a1\0Ann\x001700000000\0First line\x1e\nbbb\0b1\0Bo\x001700000100\0Second\x1e\n";
		assert.deepEqual(
			logRevisions(out).map(({ revision, short, author, at, title, kind }) => [
				revision,
				short,
				author,
				at,
				title,
				kind,
			]),
			[
				["aaa", "a1", "Ann", 1_700_000_000_000, "First line", "commit"],
				["bbb", "b1", "Bo", 1_700_000_100_000, "Second", "commit"],
			],
		);
	});

	it("reads statuses with a rename's two paths", () => {
		assert.deepEqual(nameStatus("M\0src/a.ts\0R087\0old.md\0new.md\0A\0b.ts\0D\0c.ts\0"), [
			{ status: "modified", path: "src/a.ts" },
			{ status: "renamed", path: "new.md", previous: "old.md" },
			{ status: "added", path: "b.ts" },
			{ status: "deleted", path: "c.ts" },
		]);
	});

	it("reads counts, a rename's under its new path and a binary file's as none", () => {
		const counts = numStats("3\t1\tsrc/a.ts\0" + "0\t0\t\0old.md\0new.md\0" + "-\t-\tlogo.png\0");
		assert.deepEqual(counts.get("src/a.ts"), { additions: 3, deletions: 1 });
		assert.deepEqual(counts.get("new.md"), { additions: 0, deletions: 0 });
		assert.deepEqual(counts.get("logo.png"), { additions: undefined, deletions: undefined });
	});

	it("merges them into files in path order", () => {
		const files = changedFiles(
			[
				{ status: "modified", path: "z.ts" },
				{ status: "added", path: "logo.png" },
				{ status: "renamed", path: "b.md", previous: "a.md" },
			],
			numStats("2\t2\tz.ts\0-\t-\tlogo.png\0"),
		);
		assert.deepEqual(files, [
			{ path: "b.md", status: "renamed", additions: 0, deletions: 0, binary: false, previous: "a.md" },
			{ path: "logo.png", status: "added", additions: 0, deletions: 0, binary: true },
			{ path: "z.ts", status: "modified", additions: 2, deletions: 2, binary: false },
		]);
	});
});
