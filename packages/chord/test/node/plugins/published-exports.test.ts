// Tests of where an import of an API's published file resolves (`published-exports.ts`), as Node resolves the package's
// own import of it: an exact key before a pattern, the most specific pattern (Node's key order: the longest part up to
// the `*`, then the longest key), every `*` of the target replaced; the target picked under the files' conditions then
// `import` and `default`, the first active key of a conditions object in its order, nested ones followed; none for a
// subpath no entry matches or a target no active condition reaches.

import { execFileSync } from "node:child_process";
import { mkdir, realpath, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { publishedExports } from "../../../src/node/plugins/published-exports.ts";
import { tempRoot } from "./support.ts";

/** An API package in a directory of its own with `exports` and `files` (path to text): its directory, a real path. */
async function apiPackage(exports: unknown, files: Readonly<Record<string, string>> = {}): Promise<string> {
	const dir = await realpath(await tempRoot());
	await writeFile(join(dir, "package.json"), JSON.stringify({ name: "@acme/app", type: "module", exports }));
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), text);
	}
	return dir;
}

/** The file Node resolves the package's own import of `@acme/app` + `subpath` (`./v3/notes`) to, in `dir`. */
function nodeResolves(dir: string, subpath: string): string {
	const script = `console.log(import.meta.resolve(${JSON.stringify(`@acme/app${subpath.slice(1)}`)}))`;
	const url = execFileSync(process.execPath, ["--input-type=module", "-e", script], {
		cwd: dir,
		encoding: "utf8",
		timeout: 10_000,
	});
	return fileURLToPath(url.trim());
}

describe("publishedExports", () => {
	it("takes an exact key before a pattern, and the longest prefix among patterns", async () => {
		const dir = await apiPackage({
			"./v1/*": "./plugins/*/contract.ts",
			"./v1/web/*": "./plugins/*/contract.web.ts",
			"./v1/web/notes": "./notes-web.ts",
		});
		const resolve = await publishedExports(dir, []);
		expect(resolve("./v1/web/notes")).toBe(join(dir, "notes-web.ts"));
		expect(resolve("./v1/web/polls")).toBe(join(dir, "plugins/polls/contract.web.ts"));
		expect(resolve("./v1/polls")).toBe(join(dir, "plugins/polls/contract.ts"));
	});

	it("takes the most specific pattern as Node does, also when a broader one comes first", async () => {
		const dir = await apiPackage(
			{ "./v3/*": "./generic.js", "./v3/*.web": "./web.js" },
			{ "generic.js": "export const label = 0;", "web.js": "export const label = 1;" },
		);
		expect((await publishedExports(dir, []))("./v3/notes.web")).toBe(nodeResolves(dir, "./v3/notes.web"));
		expect((await publishedExports(dir, []))("./v3/notes.web")).toBe(join(dir, "web.js"));
	});

	it("replaces every `*` of the target with what the pattern's `*` matched, as Node does", async () => {
		const dir = await apiPackage(
			{ "./v3/*": "./contracts/*/*.js" },
			{ "contracts/notes/notes.js": "export const label = 0;" },
		);
		expect((await publishedExports(dir, []))("./v3/notes")).toBe(nodeResolves(dir, "./v3/notes"));
		expect((await publishedExports(dir, []))("./v3/notes")).toBe(join(dir, "contracts/notes/notes.js"));
	});

	it("picks a conditions object's first active key, in its order, nested ones followed", async () => {
		const dir = await apiPackage({
			"./v1/*": {
				types: "./dist/*.d.ts",
				node: { source: "./plugins/*/node.ts", default: "./dist/*-node.js" },
				source: "./plugins/*/contract.ts",
				import: "./dist/*.js",
			},
		});
		// `source` active: the nested `node` object isn't (no `node` condition), so the next key decides.
		expect((await publishedExports(dir, ["source"]))("./v1/notes")).toBe(join(dir, "plugins/notes/contract.ts"));
		// `node` active: its nested object is followed, `source` first.
		expect((await publishedExports(dir, ["node", "source"]))("./v1/notes")).toBe(join(dir, "plugins/notes/node.ts"));
		// None of the files' conditions: `import`, as Node picks it.
		expect((await publishedExports(dir, []))("./v1/notes")).toBe(join(dir, "dist/notes.js"));
	});

	it("answers undefined for a subpath no entry matches, or a target with no active condition", async () => {
		const dir = await apiPackage({ "./v1/*": { types: "./dist/*.d.ts" }, "./v2/web": "./web.ts" });
		const resolve = await publishedExports(dir, ["source"]);
		expect(resolve("./v1/notes")).toBeUndefined();
		expect(resolve("./v2/server")).toBeUndefined();
		expect(resolve("./v3/notes")).toBeUndefined();
	});
});
