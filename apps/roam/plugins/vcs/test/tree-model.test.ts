// A range's changed files as a tree (`tree-model.ts`): folders before files in name order with their counts, a chain
// of folders holding one folder each folded into one node (a new folder at its end too), and a tree under a folder
// naming its nodes from there.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ChangedFile } from "../contract.ts";
import { type TreeNode, treeOf } from "../tree-model.ts";

/** A changed file at `path`. */
const file = (path: string): ChangedFile => ({ path, status: "modified", additions: 1, deletions: 0, binary: false });

/** `nodes` as `[name, kind, files or children]`, for comparing. */
function shape(nodes: readonly TreeNode[]): unknown[] {
	return nodes.map((node) =>
		node.kind === "folder"
			? [node.name, node.files, shape(node.children)]
			: node.kind === "new"
				? [node.name, "new", node.files]
				: node.name,
	);
}

describe("the file tree", () => {
	it("puts folders before files, each in name order, with the files under each folder", () => {
		const tree = treeOf(
			{ files: [file("b.ts"), file("src/z.ts"), file("src/a.ts"), file("a.ts")], folders: [], cut: false },
			undefined,
		);
		assert.deepEqual(shape(tree), [["src", 2, ["a.ts", "z.ts"]], "a.ts", "b.ts"]);
	});

	it("folds a chain of folders holding one folder each, a new folder at its end too", () => {
		const tree = treeOf(
			{
				files: [file("apps/roam/plugins/vcs/a.ts"), file("apps/roam/plugins/git/b.ts")],
				folders: [{ path: "eval/prompt-cull", files: 4260 }],
				cut: false,
			},
			undefined,
		);
		assert.deepEqual(shape(tree), [
			[
				"apps/roam/plugins",
				2,
				[
					["git", 1, ["b.ts"]],
					["vcs", 1, ["a.ts"]],
				],
			],
			["eval/prompt-cull", "new", 4260],
		]);
		assert.equal(tree[1]!.path, "eval/prompt-cull");
	});

	it("names the nodes of a tree under a folder from there, keeping their paths whole", () => {
		const tree = treeOf(
			{ files: [file("out/README.md")], folders: [{ path: "out/run", files: 100 }], cut: false },
			"out",
		);
		assert.deepEqual(shape(tree), [["run", "new", 100], "README.md"]);
		assert.deepEqual(
			tree.map((node) => node.path),
			["out/run", "out/README.md"],
		);
	});
});
