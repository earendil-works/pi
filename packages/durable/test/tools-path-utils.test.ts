// How the file tools place a model's path (`src/tools/path-utils.ts`), through `read`, `edit` and `write` on a real
// directory: a name holding U+3000, U+00A0 or U+202F is read, edited and written as written, beside a sibling spelled
// with a plain space; a plain space typed for a macOS screenshot's U+202F, or a no-break space typed for a plain one,
// still finds the file; a write never rewrites the name; a read of nothing fails on the path as written. Only the given
// spelling is varied, each placed only once the ones before it named nothing, in order and once; an entry named as
// written wins even when it can't be opened; an edit found by another spelling names that spelling.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, win32 } from "node:path";
import { pathToFileURL } from "node:url";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ToolExecutionApi, ToolExecutionResult, ToolRegistration } from "@earendil-works/pi-durable";
import { afterAll, describe, expect, it } from "vitest";
import { type ExecutionEnv, err, FileError, ok } from "../src/env/index.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";
import { createEditTool, createReadTool, createWriteTool } from "../src/tools/index.ts";
import { resolveReadToolPath } from "../src/tools/path-utils.ts";

const CJK = "会議\u3000メモ.md";
const CJK_PLAIN = "会議 メモ.md";
const NBSP = "my\u00A0notes.md";
const NBSP_PLAIN = "my notes.md";
const SCREENSHOT = "Screenshot 2024-01-01 at 10.00.00\u202FAM.png";
const SCREENSHOT_PLAIN = "Screenshot 2024-01-01 at 10.00.00 AM.png";

/** Each name holding a Unicode space: what a test calls it, the name, and the name with a plain space instead. */
const NAMES = [
	["a CJK name with U+3000", CJK, CJK_PLAIN],
	["a name with U+00A0", NBSP, NBSP_PLAIN],
	["a macOS screenshot name with U+202F", SCREENSHOT, SCREENSHOT_PLAIN],
] as const;

const dirs: string[] = [];

afterAll(() => {
	for (const dir of dirs) rmSync(dir, { recursive: true, force: true });
});

/** A fresh directory holding `files` (name to text). */
function folder(files: Record<string, string>): string {
	const dir = join(tmpdir(), `pi-durable-paths-${Date.now()}-${Math.random().toString(36).slice(2)}`);
	mkdirSync(dir, { recursive: true });
	dirs.push(dir);
	for (const [name, text] of Object.entries(files)) writeFileSync(join(dir, name), text);
	return dir;
}

/** Runs `tool` with `args` in `dir`, with only an environment (the coding tools need nothing else here). */
async function run(tool: ToolRegistration, args: JsonValue, dir: string): Promise<ToolExecutionResult> {
	const api = {
		env: new NodeExecutionEnv({ cwd: dir }),
		diagnostic: () => {},
		agent: async () => ({}),
	} as unknown as ToolExecutionApi;
	return (await tool.execute(args, api, BACKGROUND_CONTEXT)) as ToolExecutionResult;
}

async function read(dir: string, path: string): Promise<string> {
	const result = await run(createReadTool(), { path }, dir);
	return (result.output ?? []).flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
}

async function edit(dir: string, path: string): Promise<void> {
	await run(createEditTool(), { path, edits: [{ oldText: "before", newText: "after" }] }, dir);
}

describe("a name holding a Unicode space, read as written", () => {
	for (const [label, name, plain] of NAMES) {
		it(`reads and edits ${label}, not its plain-space sibling`, async () => {
			const dir = folder({ [name]: "before: real", [plain]: "before: sibling" });
			expect(await read(dir, name)).toBe("before: real");
			await edit(dir, name);
			expect(readFileSync(join(dir, name), "utf8")).toBe("after: real");
			expect(readFileSync(join(dir, plain), "utf8")).toBe("before: sibling");
		});

		it(`reads ${label} alone`, async () => {
			expect(await read(folder({ [name]: "only" }), name)).toBe("only");
		});
	}

	it("fails on the path as written when nothing matches", async () => {
		const dir = folder({});
		const failure = await run(createReadTool(), { path: CJK }, dir).catch((error: unknown) => error);
		expect(failure).toBeInstanceOf(FileError);
		expect((failure as FileError).path).toBe(join(dir, CJK));
	});
});

describe("a spelling a model gets wrong, read through the fallbacks", () => {
	it("finds a macOS screenshot's U+202F name from a plain space", async () => {
		const dir = folder({ [SCREENSHOT]: "before: shot" });
		expect(await read(dir, SCREENSHOT_PLAIN)).toBe("before: shot");
		await edit(dir, SCREENSHOT_PLAIN);
		expect(readdirSync(dir)).toEqual([SCREENSHOT]);
		expect(readFileSync(join(dir, SCREENSHOT), "utf8")).toBe("after: shot");
	});

	it("finds a plain-space name from a no-break or ideographic space", async () => {
		const dir = folder({ [NBSP_PLAIN]: "notes", [CJK_PLAIN]: "memo" });
		expect(await read(dir, NBSP)).toBe("notes");
		expect(await read(dir, CJK)).toBe("memo");
	});

	it("finds a plain-space name's variant from a no-break space", async () => {
		const name = "Capture d\u2019écran 2024-01-01.png";
		const dir = folder({ [name]: "capture" });
		expect(await read(dir, "Capture d'écran\u00A02024-01-01.png")).toBe("capture");
	});
});

describe("a write", () => {
	for (const [label, name, plain] of NAMES) {
		it(`creates ${label} exactly, leaving its plain-space sibling alone`, async () => {
			const dir = folder({ [plain]: "sibling" });
			await run(createWriteTool(), { path: name, content: "written" }, dir);
			expect(readdirSync(dir).sort()).toEqual([name, plain].sort());
			expect(readFileSync(join(dir, name), "utf8")).toBe("written");
			expect(readFileSync(join(dir, plain), "utf8")).toBe("sibling");
		});
	}

	it("never rewrites the name to an existing variant", async () => {
		const dir = folder({ [SCREENSHOT]: "shot" });
		await run(createWriteTool(), { path: SCREENSHOT_PLAIN, content: "new" }, dir);
		expect(readdirSync(dir).sort()).toEqual([SCREENSHOT, SCREENSHOT_PLAIN].sort());
		expect(readFileSync(join(dir, SCREENSHOT), "utf8")).toBe("shot");
	});
});

describe("the spellings tried", () => {
	/** `path`'s forms in the order tried: as given, U+202F before AM, NFD, a curly apostrophe, NFD and curly. */
	function forms(path: string): string[] {
		const decomposed = path.normalize("NFD");
		return [
			path,
			path.replace(" AM.", "\u202FAM."),
			decomposed,
			path.replace("'", "\u2019"),
			decomposed.replace("'", "\u2019"),
		];
	}

	/** An environment placing paths with `place` and answering `exists` with `answer`, recording both. */
	function fakeEnv(place: (path: string) => string, answer: (path: string) => boolean | Error) {
		const placed: string[] = [];
		const asked: string[] = [];
		const env = {
			absolutePath: async (path: string) => {
				placed.push(path);
				return ok(place(path));
			},
			exists: async (path: string) => {
				asked.push(path);
				const found = answer(path);
				return found instanceof Error ? err(found) : ok(found);
			},
		} as unknown as ExecutionEnv;
		return { env, placed, asked };
	}

	for (const [platform, place] of [
		["POSIX", (path: string) => join("/work", path)],
		["Windows", (path: string) => win32.resolve("C:\\work", path)],
	] as const) {
		it(`tries each place in order and once, stopping at the first that exists (${platform})`, async () => {
			const path = "d'\u00e9\u3000 AM.txt";
			const expected = [...new Set([...forms(path), ...forms("d'\u00e9  AM.txt")].map(place))];
			for (let hit = 0; hit <= expected.length; hit++) {
				const { env, asked } = fakeEnv(place, () => asked.length === hit + 1);
				const found = await resolveReadToolPath(env, path, BACKGROUND_CONTEXT);
				expect(found.absolutePath).toBe(expected[hit] ?? expected[0]);
				expect(asked).toEqual(expected.slice(0, hit + 1));
			}
		});
	}

	it("places each spelling only once the ones before it named nothing", async () => {
		const { env, placed, asked } = fakeEnv(
			(path) => join("/work", path),
			() => true,
		);
		expect(await resolveReadToolPath(env, NBSP, BACKGROUND_CONTEXT)).toEqual({
			spelling: NBSP,
			absolutePath: join("/work", NBSP),
		});
		expect(placed).toEqual([NBSP]);
		expect(asked).toEqual([join("/work", NBSP)]);
	});

	it("finds the first spelling a normalization-insensitive store holds", async () => {
		const key = (path: string) => path.normalize("NFD");
		const files = new Set<string>();
		const { env } = fakeEnv(
			(path) => join("/work", path),
			(path) => files.has(key(path)),
		);
		const path = "10 AM.d'\u00e9\u2000memo";
		const names = [...new Set([...forms(path), ...forms(path.replace("\u2000", " "))])];
		for (const name of names) files.add(key(join("/work", name)));
		const held = (name: string) => files.has(key(join("/work", name)));
		for (let next = names.find(held); next !== undefined; next = names.find(held)) {
			expect((await resolveReadToolPath(env, path, BACKGROUND_CONTEXT)).absolutePath).toBe(join("/work", next));
			files.delete(key(join("/work", next)));
		}
	});

	// A file URL's forms are written back name by name, percent-encoded: a `%`, `\`, tab or `#` in a name stays in it.
	for (const [given, wrong] of [
		["Q%20A\u3000B.md", "Q A\u3000B.md"],
		["Q\\A\u3000B.md", "Q/A\u3000B.md"],
		["Q\tA\u3000B.md", "QA\u3000B.md"],
		["Q#A\u3000B.md", "Q/A\u3000B.md"],
	]) {
		it.skipIf(process.platform === "win32")(
			`edits only the plain-space spelling of ${JSON.stringify(given)}'s URL`,
			async () => {
				const dir = folder({});
				const expected = join(dir, given.replace("\u3000", " "));
				const sibling = join(dir, wrong);
				mkdirSync(dirname(sibling), { recursive: true });
				writeFileSync(expected, "before");
				writeFileSync(sibling, "before");
				await edit(dir, pathToFileURL(join(dir, given)).href);
				expect([readFileSync(expected, "utf8"), readFileSync(sibling, "utf8")]).toEqual(["after", "before"]);
			},
		);
	}

	for (const name of ["100%.md", "100%\u3000done.md"]) {
		it(`edits ${JSON.stringify(name)} through its own URL`, async () => {
			const dir = folder({ [name]: "before" });
			await edit(dir, pathToFileURL(join(dir, name)).href);
			expect(readFileSync(join(dir, name), "utf8")).toBe("after");
		});
	}

	it("keeps a file URL's host and drive in its forms", async () => {
		for (const prefix of ["file:///C:/notes", "file://server/share"]) {
			const { env, placed } = fakeEnv(
				(path) => path,
				() => false,
			);
			await resolveReadToolPath(env, `${prefix}/10%20AM.txt`, BACKGROUND_CONTEXT);
			expect(placed.slice(0, 2)).toEqual([`${prefix}/10%20AM.txt`, `${prefix}/10%E2%80%AFAM.txt`]);
		}
	});

	it("varies a file URL's decoded path, the URL as given first", async () => {
		const dir = folder({ "10\u202FAM.txt": "needle" });
		expect(await read(dir, pathToFileURL(join(dir, "10 AM.txt")).href)).toBe("needle");
		const { env, placed } = fakeEnv(
			(path) => path,
			() => false,
		);
		const url = pathToFileURL("/work/caf\u00e9 10 AM.txt").href;
		await resolveReadToolPath(env, url, BACKGROUND_CONTEXT);
		expect(placed[0]).toBe(url);
		expect(placed).toContain(pathToFileURL("/work/caf\u00e9 10\u202FAM.txt").href);
	});

	it("stops on a file where a folder was expected (ENOTDIR), never editing a sibling folder's file", async () => {
		const dir = folder({ "my\u3000dir": "a file" });
		mkdirSync(join(dir, "my dir"));
		writeFileSync(join(dir, "my dir", "file.md"), "before");
		await expect(edit(dir, "my\u3000dir/file.md")).rejects.toThrow();
		expect(readFileSync(join(dir, "my dir", "file.md"), "utf8")).toBe("before");
	});

	it("asks nothing about a path with one spelling", async () => {
		const { env, asked } = fakeEnv(
			(path) => join("/work", path),
			() => true,
		);
		expect(await resolveReadToolPath(env, "plan.md", BACKGROUND_CONTEXT)).toEqual({
			spelling: "plan.md",
			absolutePath: "/work/plan.md",
		});
		expect(asked).toEqual([]);
	});

	for (const prefix of ["C:\\work", "\\\\server\\share\\a"]) {
		it(`ends the lookup on a failing check, on ${prefix}`, async () => {
			const place = (path: string) => win32.resolve(prefix, path);
			const missing = fakeEnv(place, () => false);
			const input = "10\u202FAM.txt";
			expect((await resolveReadToolPath(missing.env, input, BACKGROUND_CONTEXT)).absolutePath).toBe(place(input));
			expect(missing.asked).toEqual([place(input), place("10 AM.txt")]);
			const failing = fakeEnv(place, () => new FileError("unknown", "offline"));
			await expect(resolveReadToolPath(failing.env, input, BACKGROUND_CONTEXT)).rejects.toThrow("offline");
			expect(failing.asked).toHaveLength(1);
		});
	}

	it("varies only the given spelling, never the working folder", async () => {
		const root = folder({});
		const cwd = join(root, "O'Brien");
		mkdirSync(cwd);
		mkdirSync(join(root, "O\u2019Brien"));
		writeFileSync(join(root, "O\u2019Brien", "plan.md"), "before");
		await expect(edit(cwd, "plan.md")).rejects.toThrow();
		expect(readFileSync(join(root, "O\u2019Brien", "plan.md"), "utf8")).toBe("before");
	});

	// A store that treats NFC and NFD as one name (APFS) removes both forms at once: each step expects the first spelling
	// still on disk. Distinct forms' order is the fake store's test above.
	it("finds the first spelling still on disk, for every Unicode space", async () => {
		const spaces = [0xa0, ...Array.from({ length: 11 }, (_, i) => 0x2000 + i), 0x202f, 0x205f, 0x3000];
		for (const code of spaces) {
			const dir = folder({});
			const env = new NodeExecutionEnv({ cwd: dir });
			const space = String.fromCodePoint(code);
			const path = `10 AM.d'\u00e9${space}memo`;
			const names = [...new Set([...forms(path), ...forms(path.replace(space, " "))])];
			for (const name of names) writeFileSync(join(dir, name), "x");
			const onDisk = (name: string) => existsSync(join(dir, name));
			for (let next = names.find(onDisk); next !== undefined; next = names.find(onDisk)) {
				expect((await resolveReadToolPath(env, path, BACKGROUND_CONTEXT)).absolutePath).toBe(join(dir, next));
				rmSync(join(dir, next));
			}
			expect((await resolveReadToolPath(env, path, BACKGROUND_CONTEXT)).absolutePath).toBe(join(dir, path));
		}
	});
});

describe("an entry named as written wins over other spellings", () => {
	it("is a folder: read and edit fail on it, the sibling stays", async () => {
		const dir = folder({ [CJK_PLAIN]: "before" });
		mkdirSync(join(dir, CJK));
		await expect(read(dir, CJK)).rejects.toThrow();
		await expect(edit(dir, CJK)).rejects.toThrow();
		expect(readFileSync(join(dir, CJK_PLAIN), "utf8")).toBe("before");
	});

	it("is a link to a file: edit changes the file it links to, the sibling stays", async () => {
		const dir = folder({ target: "before", [CJK_PLAIN]: "before" });
		symlinkSync("target", join(dir, CJK));
		await edit(dir, CJK);
		expect(readFileSync(join(dir, "target"), "utf8")).toBe("after");
		expect(readFileSync(join(dir, CJK_PLAIN), "utf8")).toBe("before");
	});
});

describe("an edit found by another spelling", () => {
	it("names that spelling in its message and patch", async () => {
		const dir = folder({ [CJK_PLAIN]: "before" });
		const result = await run(createEditTool(), { path: CJK, edits: [{ oldText: "before", newText: "after" }] }, dir);
		const text = (result.output ?? []).flatMap((part) => (part.type === "text" ? [part.text] : [])).join("");
		expect(text).toBe(`Successfully replaced 1 block(s) in ${CJK_PLAIN}.`);
		const { patch } = result.details as { patch: string };
		expect(patch).toContain(CJK_PLAIN);
		expect(patch).not.toContain(CJK);
	});
});
