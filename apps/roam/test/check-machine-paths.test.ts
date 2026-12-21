// The machine-paths guard (`scripts/check-machine-paths.ts`, `npm run check:machine-paths`) on a tree of its own: it
// reports `node:path` in a file a page or worker facet loads (an entry, or one it imports; a re-export too), a
// separator's split of a path-named value (`"/"`, `"\\"`, a regular expression of separators; through `!`, line
// breaks and more arguments), a template joining one with a separator, and a `FolderPath` minted outside `/v1` (a cast
// across lines too); it passes a type's import of `node:path`, a server facet's `node:path`, a split of a value no path
// name holds, comments and strings, a route constant's template, tests, the rules' own file, and a line whose
// `machine-paths:` comment says why; it reads TSX as the parser does (an element inside an expression or a type
// argument hides nothing; a split appended to any of Pi Roam's TSX files is found); it checks a plugin root or one
// plugin named (no `src/`); and it passes Pi Roam's own code.

import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("../scripts/check-machine-paths.ts", import.meta.url));

/** The guard's report on the folders `roots` (its exit code and lines; none: the app itself). */
function guard(...roots: string[]): { readonly code: number | null; readonly lines: readonly string[] } {
	const ran = spawnSync(process.execPath, ["--disable-warning=ExperimentalWarning", SCRIPT, ...roots], {
		encoding: "utf8",
		timeout: 60_000,
	});
	return { code: ran.status, lines: ran.stdout.split("\n").filter((line) => line !== "") };
}

/** The places of `lines`' findings (`file:line`), the summary left out. */
function places(lines: readonly string[]): string[] {
	return lines
		.filter((line) => !line.startsWith("check:"))
		.map((line) => line.slice(0, line.indexOf(": ", line.indexOf(":") + 1)));
}

/** A tree of `files` (path to text) in a temporary root; its root. */
async function tree(files: Readonly<Record<string, string>>): Promise<string> {
	const root = await mkdtemp(join(tmpdir(), "pi-roam-machine-paths-"));
	for (const [path, text] of Object.entries(files)) {
		await mkdir(dirname(join(root, path)), { recursive: true });
		await writeFile(join(root, path), text);
	}
	await mkdir(join(root, "src"), { recursive: true });
	return root;
}

describe("the machine-paths guard", () => {
	it("reports node:path a page or worker loads, a path's split, and a FolderPath minted by hand", async (t) => {
		const root = await tree({
			"plugins/acme/web.tsx": 'import { helper } from "./helper.ts";\n',
			"plugins/acme/helper.ts": 'import { join } from "node:path";\n',
			"plugins/acme/worker.ts": 'import { win32 } from "node:path";\n',
			"plugins/acme/server.ts": [
				'import { join } from "node:path";',
				'const names = folder.split("/");',
				'const full = home.startsWith("/");',
				"const placed = typed as FolderPath;",
				"const Column = str<FolderPath>();",
			].join("\n"),
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		const { code, lines } = guard(root);
		assert.equal(code, 1);
		assert.deepEqual(
			places(lines),
			[
				"plugins/acme/server.ts:2",
				"plugins/acme/server.ts:3",
				"plugins/acme/server.ts:4",
				"plugins/acme/server.ts:5",
				"plugins/acme/helper.ts:1",
				"plugins/acme/worker.ts:1",
			],
			"the guard's findings",
		);
	});

	it("reads code, not lines: splits across lines, through `!` and with more arguments, joins, casts, re-exports", async (t) => {
		// Astra B, round 1: each of these passed the line-based guard.
		const root = await tree({
			"plugins/acme/server.ts": [
				"const a = folder",
				'\t.split("/");',
				'const b = a.folder!.split("/");',
				'const c = path.split("/", 2);',
				'const d = path.lastIndexOf("/", offset);',
				"const e = path.split(/[\\\\/]/);",
				'const f = home().endsWith("\\\\");',
				// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture's own template, as source text.
				"const g = `${folder}/${name}`;",
				"const h = arg as",
				"\tFolderPath;",
				'const i = str<FolderPath | "">();',
			].join("\n"),
			"plugins/acme/worker.ts": 'export { join } from "node:path";\n',
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		const { code, lines } = guard(root);
		assert.equal(code, 1);
		assert.deepEqual(
			places(lines),
			[
				"plugins/acme/server.ts:2",
				"plugins/acme/server.ts:3",
				"plugins/acme/server.ts:4",
				"plugins/acme/server.ts:5",
				"plugins/acme/server.ts:6",
				"plugins/acme/server.ts:7",
				"plugins/acme/server.ts:8",
				"plugins/acme/server.ts:9",
				"plugins/acme/server.ts:11",
				"plugins/acme/worker.ts:1",
			],
			"every form found",
		);
	});

	it("reads a TSX element's expressions as code and its text as none; repeated separators and an aliased import", async (t) => {
		// Astra B, ERNDL-1769 round 2: an apostrophe in an element's text hid the split after it, its words were reported.
		const root = await tree({
			"plugins/acme/web.tsx": [
				'const a = <span>Don\'t open {folder.split("/")[0]}</span>;',
				'const b = <span>Try folder.split("/")</span>;',
				'const c = <A x="it\'s" y={1}><B /></A>;',
				'const d = dir.split("/");',
				"const id = <T,>(x: T) => x;",
				'const e = path.split("/");',
				"const f = folder.split(/[\\\\/]+/);",
				"const g = path.split(/\\/+/);",
				'const h = (folder).split("/");',
			].join("\n"),
			"plugins/acme/worker.ts": 'import { join as get } from "node:path";\n',
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(
			places(guard(root).lines),
			[
				"plugins/acme/web.tsx:1",
				"plugins/acme/web.tsx:4",
				"plugins/acme/web.tsx:6",
				"plugins/acme/web.tsx:7",
				"plugins/acme/web.tsx:8",
				"plugins/acme/web.tsx:9",
				"plugins/acme/worker.ts:1",
			],
			"TSX read as TSX",
		);
	});

	it("reads elements inside expressions and type arguments as the parser does: nested TSX hides no code", async (t) => {
		// Astra B, ERNDL-1769 round 3: an element inside an expression ended the lexer's reading of the rest of the file.
		const bad = 'folder.split("/")';
		const after = 'export const probe = (folder: string) => folder.split("/");';
		const root = await tree({
			"plugins/acme/web.tsx": [
				`const a = <div>{ok ? <A /> : ${bad}}</div>;`,
				`const b = <Row title={ok ? <A>Text</A> : ${bad}} />;`,
				"const c = <Row title={<A>Text</A>} />;",
				"const d = <Row<Item> icon={icon} />;",
				`const e = <Row icon={<A />}>Try ${bad}</Row>;`,
				`const f = <><A />{${bad}}</>;`,
				'const g = <div>{entries.map((e) => <span>{e.folder.split("/")}</span>)}</div>;',
				after,
			].join("\n"),
			"plugins/acme/worker.ts": 'import { type ParsedPath as Paths, join as read } from "node:path";\n',
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(
			places(guard(root).lines),
			[
				"plugins/acme/web.tsx:1",
				"plugins/acme/web.tsx:2",
				"plugins/acme/web.tsx:6",
				"plugins/acme/web.tsx:7",
				"plugins/acme/web.tsx:8",
				"plugins/acme/worker.ts:1",
			],
			"nested TSX read whole",
		);
	});

	it("finds a split appended to any of Pi Roam's own TSX files", async (t) => {
		// Astra B, round 3: appended to each plugin's TSX file, the lexer missed 148 of 255.
		const plugins = fileURLToPath(new URL("../plugins/", import.meta.url));
		const files = (await readdir(plugins, { recursive: true })).filter(
			(file) => file.endsWith(".tsx") && !/(?:^|[\\/])(?:test|vendor)[\\/]/.test(file),
		);
		const after = '\nexport const probe = (folder: string) => folder.split("/");\n';
		const copies: Record<string, string> = {};
		for (const [at, file] of files.entries())
			copies[`plugins/acme/f${at}.tsx`] = (await readFile(join(plugins, file), "utf8")) + after;
		const root = await tree(copies);
		t.after(() => rm(root, { recursive: true, force: true }));
		const found = new Set(
			guard(root)
				.lines.filter((line) => line.endsWith(after.trim()))
				.map((line) => line.split(":")[0]),
		);
		const missed = files.filter((_, at) => !found.has(`plugins/acme/f${at}.tsx`));
		assert.ok(files.length > 200, "Pi Roam's TSX files found");
		assert.deepEqual(missed, [], "every appended split found");
	});

	it("reports a namespace's FolderPath minted and a private field's split; passes a namespace's type annotation", async (t) => {
		// Astra B, ERNDL-1769 round 4: `p4.FolderPath` and `p4.str<…>` passed the node rules; `this.#folder` did too.
		const root = await tree({
			"plugins/acme/server.ts": [
				'import * as p4 from "@earendil-works/pi-roam/v1";',
				"export const guess = (s: string) => s as p4.FolderPath;",
				"export const column = p4.str<p4.FolderPath>();",
				"export const plain = p4.str<FolderPath>();",
				"export function byFolder(path: p4.FolderPath) { return path; }",
				'class Pick { #folder = ""; names() { return this.#folder.split("/"); } }',
			].join("\n"),
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(
			places(guard(root).lines),
			[
				"plugins/acme/server.ts:2",
				"plugins/acme/server.ts:3",
				"plugins/acme/server.ts:4",
				"plugins/acme/server.ts:6",
			],
			"qualified names read",
		);
	});

	it("follows a plugin's facets into shared code outside the one plugin named", async (t) => {
		// Astra B, round 4: named alone, a plugin's import of `../shared/vote.ts` was left unread.
		const root = await tree({
			"suite/polls/web.tsx":
				'import { folder } from "../shared/vote.ts";\nexport const view = <div>{folder("a", "b")}</div>;\n',
			"suite/shared/vote.ts": 'export { join as folder } from "node:path";\n',
			"suite/shared/types.ts": 'import { join } from "node:path";\nexport type Vote = string;\n',
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(
			places(guard(join(root, "suite", "polls")).lines),
			["../shared/vote.ts:1"],
			"the shared file read",
		);
		assert.deepEqual(places(guard(join(root, "suite")).lines), ["shared/vote.ts:1"], "the same from the root");
	});

	it("says once that a facet's import outside the folder named can't be read, and ends", async (t) => {
		// Astra B, ERNDL-1769 round 5: a directory where a shared source was expected was asked for again forever.
		const root = await tree({ "suite/polls/web.tsx": 'import "../shared/paths.ts";\n' });
		t.after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "suite", "shared", "paths.ts"), { recursive: true });
		assert.deepEqual(
			guard(join(root, "suite", "polls")),
			{
				code: 1,
				lines: ["check:machine-paths: ../shared/paths.ts: can't be read, yet a page or worker facet imports it"],
			},
			"one error, no retry",
		);
	});

	it("passes comments, strings, a type's import and a route constant's template", async (t) => {
		const root = await tree({
			"plugins/acme/worker.ts": [
				'// import { join } from "node:path";',
				'import { type ParsedPath } from "node:path";',
				'import type { FormatInputPathObject } from "node:path";',
				"const help = 'Do not use path.split(\"/\")';",
				'const text = `folder.split("/") as FolderPath`;',
				// biome-ignore lint/suspicious/noTemplateCurlyInString: the fixture's own template, as source text.
				"const route = `${DOWNLOAD_PATH}/:workspace`;",
				"const ratio = width / height; const re = /a/.test(path);",
			].join("\n"),
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(guard(root), { code: 0, lines: [] }, "code alone read");
	});

	it("checks a plugin root or one plugin named, with no `src/`", async (t) => {
		const root = await mkdtemp(join(tmpdir(), "pi-roam-machine-paths-"));
		t.after(() => rm(root, { recursive: true, force: true }));
		await mkdir(join(root, "acme"));
		await writeFile(join(root, "acme", "web.tsx"), 'import { join } from "node:path";\nconst n = dir.split("/");\n');
		assert.deepEqual(places(guard(root).lines), ["acme/web.tsx:2", "acme/web.tsx:1"], "a plugin root");
		assert.deepEqual(places(guard(join(root, "acme")).lines), ["web.tsx:2", "web.tsx:1"], "one plugin");
	});

	it("passes a server's node:path, other strings' splits, comments, tests, the rules and a line that says why", async (t) => {
		const root = await tree({
			"plugins/acme/server.ts": [
				'import { join } from "node:path";',
				'const parts = mime.split("/");',
				'// folder.split("/") in a comment',
				"// machine-paths: a URL's path, never a machine's.",
				'const segments = path.split("/");',
			].join("\n"),
			"plugins/acme/test/server.test.ts": 'const names = folder.split("/");\nconst f = "x" as FolderPath;\n',
			"plugins/acme/worker.ts":
				'// machine-paths: the worker\'s own data folder.\nimport { join } from "node:path";\n',
			"src/api/v1/shared/full-paths.ts": 'const posix = (path) => path.startsWith("/");\n',
			"src/api/v1/shared/ids.ts": "return joined as FolderPath;\n",
		});
		t.after(() => rm(root, { recursive: true, force: true }));
		assert.deepEqual(guard(root), { code: 0, lines: [] }, "nothing reported");
	});

	it("passes Pi Roam's own code", () => {
		assert.deepEqual(guard(), { code: 0, lines: [] });
	});
});
