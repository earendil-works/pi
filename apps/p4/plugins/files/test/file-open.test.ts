// Where a file mention goes (`file-open.ts`, `file-mention.ts`'s subject, ERNDL-710): a checked subject opens the Files
// pane at its own spot, the piece its machine then its path's names; a subject whose path has `.`, `..` or empty names,
// or whose machine isn't one plain segment of the address, is refused (stored, it shows as its words and opens nothing),
// so no address normalization moves a click to another machine's pane or another folder; a search's entry becomes a
// full path that checks.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { checkValue, type MachineId } from "@earendil-works/p4/v1";
import { FILES_PANE } from "../contract.web.ts";
import { FileSubject } from "../file-mention.ts";
import { fileOpenAt, filePath } from "../file-open.ts";

const M1 = "machine-1" as MachineId;

// Opus and Astra, ERNDL-710 review: a stored `..` or a machine id with a `/` went into the pane's address, whose
// normalization could move the click to another machine.
describe("a file mention's spot", () => {
	it("opens the Files pane at its own machine and path", () => {
		assert.deepEqual(fileOpenAt({ machine: M1, path: "/home/anna/deploy.md" }), {
			kind: "side",
			part: FILES_PANE,
			piece: [M1, "home", "anna", "deploy.md"],
		});
	});

	it("is refused with dot or empty names, or a machine that isn't one plain segment: a click stays where it names", () => {
		for (const path of ["/a/../b", "/a/./b", "/a//b", "/a/", "a/b", "/.."])
			assert.notEqual(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} refused`);
		for (const machine of ["..", ".", "m/1", "m?x", "m#x", "m%2F", "a b"])
			assert.notEqual(checkValue(FileSubject, { machine, path: "/a" }), undefined, `machine ${machine} refused`);
		for (const path of ["/", "/a", "/a/b.txt", "/a/.env", "/a/..b"])
			assert.equal(checkValue(FileSubject, { machine: M1, path }), undefined, `path ${path} taken`);
	});

	it("of a search's entry is a full path that checks", () => {
		assert.equal(filePath("/a/b/", "c/d.txt"), "/a/b/c/d.txt");
		assert.equal(filePath("/", "c.txt"), "/c.txt");
		assert.equal(checkValue(FileSubject, { machine: M1, path: filePath("/a/./b//", "c.txt") }), undefined);
	});
});
