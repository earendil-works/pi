// A file's language from its name (`src/api/v1/web/code-language.ts`): its extension as Shiki names it, a whole name
// where it names one, a Windows path's last part, none for a name without an extension that names none.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { codeLanguage } from "../src/api/v1/web/code-language.ts";

describe("codeLanguage", () => {
	it("reads a file's language from its extension, as Shiki names it", () => {
		assert.equal(codeLanguage("src/app.ts"), "ts");
		assert.equal(codeLanguage("Component.TSX"), "tsx");
		assert.equal(codeLanguage("/srv/a.b/config.yml"), "yml");
		assert.equal(codeLanguage("index.htm"), "html");
		assert.equal(codeLanguage("vector.h"), "c");
		assert.equal(codeLanguage("notes.txt"), "txt", "a language Shiki doesn't know stays plain");
	});

	it("reads a whole name where it names one, none for a name without an extension", () => {
		assert.equal(codeLanguage("deploy/Dockerfile"), "docker");
		assert.equal(codeLanguage("Makefile"), "make");
		assert.equal(codeLanguage(".env"), "dotenv");
		assert.equal(codeLanguage("LICENSE"), undefined);
		assert.equal(codeLanguage(".hidden"), undefined);
		assert.equal(codeLanguage(""), undefined);
	});

	it("reads a Windows path's last part", () => {
		assert.equal(codeLanguage("C:\\src\\Dockerfile"), "docker");
		assert.equal(codeLanguage("C:\\a.b\\Makefile"), "make");
		assert.equal(codeLanguage("C:\\a.b\\notes"), undefined);
		assert.equal(codeLanguage("C:\\src\\main.rs"), "rs");
	});
});
