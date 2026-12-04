// Tests of a Node entry's base code as a record (`node-base.ts`): the static graph scanned in the base child (conditions,
// installed packages left out, nothing written, lazy literal imports seen), a static import of a missing file recorded
// as gone while a missing package or dynamic import stays out, esbuild's failure, the child killed at the context's
// abort, and `editedSince` (an edit after the load counts, a timestamp in the future does not).

import { readdirSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, symlink, utimes, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../../src/context/index.ts";
import { contentHash } from "../../../src/node/plugins/base-inputs.ts";
import { EDITED, editedSince, GONE, nodeBaseInputs } from "../../../src/node/surfaces/node-base.ts";
import { waitFor } from "../../wait-for.ts";
import { holdPipe, readerHolds, untilHeld } from "../pipes.ts";

const made: string[] = [];

afterEach(async () => {
	for (const dir of made.splice(0)) await rm(dir, { recursive: true, force: true });
});

/** A temporary directory with `files` (relative path to contents), removed after the test. */
async function project(files: Readonly<Record<string, string>>): Promise<string> {
	const dir = await mkdtemp(join(tmpdir(), "chord-node-base-"));
	made.push(dir);
	for (const [path, contents] of Object.entries(files)) {
		await mkdir(dirname(join(dir, path)), { recursive: true });
		await writeFile(join(dir, path), contents);
	}
	return dir;
}

describe("the static graph", () => {
	it("records the entry and what it imports with the given conditions, installed packages left out, nothing written", async () => {
		const dir = await project({
			"entry.ts":
				'import { from } from "conditional";\nimport { where } from "installed";\nimport "./sub/more.ts";\nconsole.log(from, where);\n',
			"sub/more.ts": "export {};\n",
			"workspace/conditional/package.json": JSON.stringify({
				name: "conditional",
				type: "module",
				exports: { ".": { source: "./source.js", default: "./index.js" } },
			}),
			"workspace/conditional/source.js": 'export const from = "source";\n',
			"workspace/conditional/index.js": 'export const from = "default";\n',
			"node_modules/installed/package.json": '{ "name": "installed", "type": "module", "exports": "./index.js" }',
			"node_modules/installed/index.js": 'export const where = "installed";\n',
		});
		await symlink(join(dir, "workspace", "conditional"), join(dir, "node_modules", "conditional"), "dir");
		const before = readdirSync(dir).sort();
		const inputs = await nodeBaseInputs(join(dir, "entry.ts"), ["source"], context);
		expect([...inputs.keys()].sort()).toEqual(
			[
				join(dir, "entry.ts"),
				join(dir, "sub", "more.ts"),
				join(dir, "workspace", "conditional", "source.js"),
			].sort(),
		);
		expect(inputs.get(join(dir, "entry.ts"))).toBe(contentHash(await readFile(join(dir, "entry.ts"))));
		expect(readdirSync(dir).sort()).toEqual(before);
	});
	it("scans the static graph best effort: an import that does not resolve is left out; no tsconfig paths, as Node", async () => {
		const dir = await project({
			"entry.ts": [
				'import { where } from "pkg";',
				'if (process.env.NEVER === "yes") await import("./missing.mjs");',
				'if (process.env.NEVER === "yes") await import("virtual:loader-module");',
				'if (process.env.NEVER === "yes") await import("./lazy.ts");',
				"console.log(where);",
			].join("\n"),
			"lazy.ts": "export {};\n",
			"alias.ts": 'export const where = "alias";\n',
			"tsconfig.json": JSON.stringify({ compilerOptions: { baseUrl: ".", paths: { pkg: ["./alias.ts"] } } }),
			"node_modules/pkg/package.json": '{ "name": "pkg", "type": "module", "exports": "./index.js" }',
			"node_modules/pkg/index.js": 'export const where = "installed";\n',
		});
		const inputs = await nodeBaseInputs(join(dir, "entry.ts"), [], context);
		// The lazy literal import is seen (conservative); the installed package Node runs is never compared.
		expect([...inputs.keys()].sort()).toEqual([join(dir, "entry.ts"), join(dir, "lazy.ts")]);
	});

	it("records a static import of a file that does not resolve as gone; a missing package or dynamic import stays out", async () => {
		const dir = await project({
			"entry.ts": [
				'import "./present.ts";',
				'import "./missing.ts";',
				'export * from "./also-missing.ts";',
				'import "not-installed";',
				'if (process.env.NEVER === "yes") await import("./lazy-missing.ts");',
			].join("\n"),
			"present.ts": "export {};\n",
		});
		const inputs = await nodeBaseInputs(join(dir, "entry.ts"), [], context);
		expect(Object.fromEntries([...inputs].filter(([, hash]) => hash === GONE))).toEqual({
			[join(dir, "missing.ts")]: GONE,
			[join(dir, "also-missing.ts")]: GONE,
		});
		expect([...inputs.keys()].sort()).toEqual(
			[join(dir, "also-missing.ts"), join(dir, "entry.ts"), join(dir, "missing.ts"), join(dir, "present.ts")].sort(),
		);
	});

	it("rejects with esbuild's failure for a file it cannot parse", async () => {
		const dir = await project({ "entry.ts": "export const broken = ;\n" });
		await expect(nodeBaseInputs(join(dir, "entry.ts"), [], context)).rejects.toThrow(/Unexpected ";"/);
	});
});

describe("the scan's child", () => {
	it.skipIf(process.platform !== "linux")(
		"ends at its context's abort and kills its child (Astra, round 2, must 3)",
		async () => {
			const dir = await project({ "entry.ts": 'import "./held.ts";\n' });
			const held = holdPipe(join(dir, "held.ts"));
			const controller = new AbortController();
			const scanning = nodeBaseInputs(join(dir, "entry.ts"), [], withAbortSignal(controller.signal, context));
			await untilHeld(join(dir, "held.ts"));
			controller.abort(new Error("cancel Apply"));
			await expect(scanning).rejects.toThrow("cancel Apply");
			await waitFor(() => expect(readerHolds(join(dir, "held.ts"))).toBe(false));
			held.close();
		},
	);
});

describe("what changed since the code was loaded (editedSince)", () => {
	it("records a file edited after the load as changed, keeps the hash of one edited before", async () => {
		const dir = await project({ "old.ts": "export {};\n", "new.ts": "export {};\n" });
		const old = join(dir, "old.ts");
		const edited = join(dir, "new.ts");
		await new Promise((resolve) => setTimeout(resolve, 20));
		const loaded = Date.now();
		await new Promise((resolve) => setTimeout(resolve, 20));
		await writeFile(edited, "export const v = 1;\n");
		const inputs = new Map([
			[old, contentHash(await readFile(old))],
			[edited, contentHash(new TextEncoder().encode("export {};\n"))],
			[join(dir, "gone.ts"), "a hash"],
		]);
		const marked = editedSince(inputs, loaded);
		expect(marked.get(old)).toBe(inputs.get(old));
		expect(marked.get(edited)).toBe(EDITED);
		expect(marked.get(join(dir, "gone.ts"))).toBe("a hash");
	});

	it("does not count a timestamp in the future (a skewed clock or an archive) as an edit", async () => {
		const dir = await project({ "future.ts": "export {};\n" });
		const file = join(dir, "future.ts");
		const later = new Date(Date.now() + 3_600_000);
		await utimes(file, later, later);
		const hash = contentHash(await readFile(file));
		// ctime is now (the utimes): an edit since a load before it.
		expect(editedSince(new Map([[file, hash]]), Date.now() + 60_000).get(file)).toBe(hash);
	});
});
