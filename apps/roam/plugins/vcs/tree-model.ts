// A range's changed files as a tree (`treeOf`), what the Changes pane's file list draws: folders holding their changed
// files and folders, a new folder of many files (`NewFolder`) as a node whose contents are asked when it opens, and a
// chain of folders that hold one folder each folded into one node (`src/plugins/vcs`, `eval/prompt-cull` for a new
// folder at the chain's end), so a deep path takes one row.
// Folders come before files, each in name order. Pure: changed files in, nodes out.

import type { ChangedFile, ChangedFiles } from "./contract.ts";

/** A node of the tree: a folder of changes, a new folder whose contents are asked on opening, or a changed file. */
export type TreeNode =
	| {
			readonly kind: "folder";
			/** Its path from the repository's root, and its name as the row shows it (a folded chain's names joined). */
			readonly path: string;
			readonly name: string;
			readonly children: readonly TreeNode[];
			/** The changed files under it, a new folder's counted whole. */
			readonly files: number;
	  }
	| { readonly kind: "new"; readonly path: string; readonly name: string; readonly files: number }
	| { readonly kind: "file"; readonly path: string; readonly name: string; readonly file: ChangedFile };

/** `changed` as a tree under folder `within` (`undefined`: the repository's root), whose paths start with it. */
export function treeOf(changed: ChangedFiles, within: string | undefined): TreeNode[] {
	const root: Draft = { kind: "draft", children: new Map(), files: 0 };
	const skip = within === undefined ? 0 : within.length + 1;
	for (const file of changed.files) place(root, file.path, skip, { kind: "file", file });
	for (const folder of changed.folders) place(root, folder.path, skip, { kind: "new", files: folder.files });
	return nodesOf(root, within);
}

/** A folder while the tree is built: its children by name, the changed files under it. */
type Draft = { readonly kind: "draft"; readonly children: Map<string, Draft | Leaf>; files: number };

/** A file or a new folder while the tree is built. */
type Leaf = { readonly kind: "file"; readonly file: ChangedFile } | { readonly kind: "new"; readonly files: number };

/** Puts `leaf` at `path` (its first `skip` characters the folder the tree is under), counting it in each folder. */
function place(root: Draft, path: string, skip: number, leaf: Leaf): void {
	// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
	const names = path.slice(skip).split("/");
	const count = leaf.kind === "file" ? 1 : leaf.files;
	let folder = root;
	folder.files += count;
	for (const name of names.slice(0, -1)) {
		let next = folder.children.get(name);
		if (next?.kind !== "draft") {
			next = { kind: "draft", children: new Map(), files: 0 };
			folder.children.set(name, next);
		}
		next.files += count;
		folder = next;
	}
	folder.children.set(names.at(-1)!, leaf);
}

/** The nodes of `draft` (the folder at `path`), folders first, each in name order, chains of one folder folded. */
function nodesOf(draft: Draft, path: string | undefined): TreeNode[] {
	const folders: TreeNode[] = [];
	const files: TreeNode[] = [];
	for (const [name, child] of [...draft.children].sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))) {
		// machine-paths: a repository's own `/`-separated path, as above.
		const childPath = path === undefined ? name : `${path}/${name}`;
		if (child.kind === "draft") folders.push(folded(child, name, childPath));
		else if (child.kind === "new") folders.push({ kind: "new", path: childPath, name, files: child.files });
		else files.push({ kind: "file", path: childPath, name, file: child.file });
	}
	return [...folders, ...files];
}

/** Folder `draft` named `name` at `path`, with the chain of folders holding one folder each below it folded in. */
function folded(draft: Draft, name: string, path: string): TreeNode {
	// machine-paths: a repository's own `/`-separated path (git's form on every system), never a machine's.
	let at = draft;
	let shown = name;
	let deep = path;
	for (;;) {
		const [only, ...more] = at.children;
		if (only === undefined || more.length > 0 || only[1].kind === "file") break;
		const [name, child] = only;
		// A folder holding nothing but a new folder is that new folder, under its joined name.
		if (child.kind === "new")
			return { kind: "new", path: `${deep}/${name}`, name: `${shown}/${name}`, files: child.files };
		at = child;
		shown = `${shown}/${name}`;
		deep = `${deep}/${name}`;
	}
	return { kind: "folder", path: deep, name: shown, children: nodesOf(at, deep), files: at.files };
}
