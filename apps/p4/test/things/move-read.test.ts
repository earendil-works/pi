// Where a workspace may be moved on the page (`move-read.ts`, `mayGo`, the dialog's and the drag's one rule, target §8
// "Moving a workspace"): Move at the destination, not where it is now, a destination kind holding workspaces, and the
// moved workspace's own kind registered (the server moves no workspace of a kind no plugin registers now).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/p4/v1/testing";
import { mayGo } from "../../src/things/move-read.ts";
import { TestArea, TestLeaf } from "./kinds.ts";

/** The page's workspace kinds: the area holds workspaces, the leaf none. */
const KINDS = { [TestArea.name]: { leaf: false }, [TestLeaf.name]: { leaf: true } };

const moved = { kind: TestArea.name, parent: ids.workspace("pi") };
const team = { workspace: ids.workspace("team"), kind: TestArea.name, move: true };

describe("mayGo", () => {
	it("takes a destination with Move, other than where it is now, of a kind holding workspaces", () => {
		assert.equal(mayGo(KINDS, moved, team), true);
		assert.equal(mayGo(KINDS, moved, { ...team, move: false }), false);
		assert.equal(mayGo(KINDS, moved, { ...team, workspace: ids.workspace("pi") }), false);
		assert.equal(mayGo(KINDS, moved, { ...team, kind: TestLeaf.name }), false);
		assert.equal(mayGo(KINDS, moved, { ...team, kind: ids.kind("test.gone") }), false);
	});

	it("offers nothing for a workspace whose own kind no plugin registers now", () => {
		assert.equal(
			mayGo(KINDS, { ...moved, kind: ids.kind("test.gone") }, team),
			false,
			"a workspace of an unregistered kind goes nowhere",
		);
	});
});
