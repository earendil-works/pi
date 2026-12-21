// Which names a listing hides (`hidden-names.ts`): dotted names and a desktop's junk, but a project's own dotfiles
// (exact names and a tool's settings by prefix); the rule is the name's alone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { hiddenName } from "../hidden-names.ts";

describe("hidden names", () => {
	it("hides dotted names: tool state, caches, a repository's own folder", () => {
		for (const name of [".git", ".cache", ".DS_Store", ".zsh_history", ".venv", ".", ".."])
			assert.equal(hiddenName(name), true, name);
	});

	it("hides a desktop's junk though not dotted, in any case", () => {
		for (const name of ["Thumbs.db", "thumbs.db", "desktop.ini", "Desktop.ini"])
			assert.equal(hiddenName(name), true, name);
	});

	it("shows a project's own dotfiles, by name and by a tool's prefix", () => {
		for (const name of [".gitignore", ".github", ".env", ".env.local", ".editorconfig", ".prettierrc.json", ".pi"])
			assert.equal(hiddenName(name), false, name);
	});

	it("shows every other name", () => {
		for (const name of ["src", "README.md", "a.b", "env", "x.gitignore"]) assert.equal(hiddenName(name), false, name);
	});
});
