// The folders a range made, found from its changed files (`new-folders.ts`): the candidates are the folders holding at
// least `NEW_FOLDER_FILES` added files and no other change, by depth from the folder asked about; a grouping leaves the
// files under the chosen folders out and lists the folders instead; a folder holding nothing but one folder stands as
// that folder.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ChangedFile, NEW_FOLDER_FILES } from "@earendil-works/pi-roam/v1/vcs";
import { grouped, innermostOf, newFolderCandidates, underAny } from "../new-folders.ts";

/** `count` added files in folder `folder`. */
function added(folder: string, count: number): ChangedFile[] {
	return Array.from({ length: count }, (_, at) => ({
		path: `${folder}/f${at}.json`,
		status: "added",
		additions: 1,
		deletions: 0,
		binary: false,
	}));
}

const EDIT: ChangedFile = { path: "src/a.ts", status: "modified", additions: 1, deletions: 1, binary: false };

describe("new folders", () => {
	it("offers the folders with enough added files and no other change, by depth", () => {
		const files = [...added("eval/out/run1", NEW_FOLDER_FILES), ...added("src/new", 3), EDIT];
		const byDepth = newFolderCandidates(files, undefined);
		assert.deepEqual(
			byDepth.map((candidates) => [...candidates]),
			[[["eval", NEW_FOLDER_FILES]], [["eval/out", NEW_FOLDER_FILES]], [["eval/out/run1", NEW_FOLDER_FILES]]],
		);
	});

	it("offers no folder with a change other than an addition under it", () => {
		const files = [...added("eval", NEW_FOLDER_FILES), { ...EDIT, path: "eval/README.md" }];
		assert.deepEqual(newFolderCandidates(files, undefined), []);
	});

	it("offers only folders below the one asked about, depth counted from it", () => {
		const files = [...added("eval/out/run1", NEW_FOLDER_FILES), ...added("eval/out/run2", NEW_FOLDER_FILES)];
		const byDepth = newFolderCandidates(files, "eval/out");
		assert.deepEqual(
			byDepth.map((candidates) => [...candidates.keys()]),
			[["eval/out/run1", "eval/out/run2"]],
		);
	});

	it("leaves out the files under the chosen folders and lists the folders", () => {
		const files = [...added("eval/out", NEW_FOLDER_FILES), EDIT];
		const shown = grouped(files, new Map([["eval", NEW_FOLDER_FILES]]));
		assert.deepEqual(shown.files, [EDIT]);
		assert.deepEqual(shown.folders, [{ path: "eval", files: NEW_FOLDER_FILES }]);
	});

	it("stands a folder holding only one folder as that folder, the innermost of a chain", () => {
		const files = [...added("eval/prompt-cull/out/a", NEW_FOLDER_FILES), ...added("eval/prompt-cull/out/b", 3)];
		const byDepth = newFolderCandidates(files, undefined);
		const count = NEW_FOLDER_FILES + 3;
		assert.deepEqual([...innermostOf(new Map([["eval", count]]), byDepth)], [["eval/prompt-cull/out", count]]);
	});

	it("tells a path under a folder from one beside it", () => {
		const folders = new Set(["eval"]);
		assert.equal(underAny("eval/a.json", folders), true);
		assert.equal(underAny("evaluate/a.json", folders), false);
		assert.equal(underAny("eval", folders), false);
	});
});
