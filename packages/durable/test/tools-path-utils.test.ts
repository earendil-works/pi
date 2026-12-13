// How the file tools place a model's path (`src/tools/path-utils.ts`), through `read`, `edit` and `write` on a real
// directory: a name holding U+3000, U+00A0 or U+202F is read, edited and written as written, beside a sibling spelled
// with a plain space; a plain space typed for a macOS screenshot's U+202F, or a no-break space typed for a plain one,
// still finds the file; a write never rewrites the name; a read of nothing fails on the path as written.
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import type { JsonValue } from "@earendil-works/chord/json";
import type { ToolExecutionApi, ToolExecutionResult, ToolRegistration } from "@earendil-works/pi-durable";
import { afterAll, describe, expect, it } from "vitest";
import { FileError } from "../src/env/index.ts";
import { NodeExecutionEnv } from "../src/env/node.ts";
import { createEditTool, createReadTool, createWriteTool } from "../src/tools/index.ts";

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
