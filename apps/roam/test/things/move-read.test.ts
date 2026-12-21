// Where a workspace may be moved on the page (`move-read.ts`, `mayGo`, the dialog's rule, target §8
// "Moving a workspace"): Move at the destination, a destination holding workspaces (its row's `leaf`, from the server's
// catalog), not where it is now, never itself.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { mayGo } from "../../src/things/move-read.ts";

const moved = { workspace: ids.workspace("moved"), parent: ids.workspace("pi") };
const team = { workspace: ids.workspace("team"), leaf: false, move: true };

describe("mayGo", () => {
	it("takes a destination with Move, holding workspaces, other than where it is now and itself", () => {
		assert.equal(mayGo(moved, team), true);
		assert.equal(mayGo(moved, { ...team, move: false }), false, "no Move there");
		assert.equal(mayGo(moved, { ...team, leaf: true }), false, "a leaf holds no workspaces");
		assert.equal(mayGo(moved, { ...team, workspace: ids.workspace("pi") }), false, "where it is now");
		assert.equal(mayGo(moved, { ...team, workspace: moved.workspace }), false, "never into itself");
	});
});
