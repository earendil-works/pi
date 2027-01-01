// The base's docs agents read (`src/shipped-docs.ts`, `pi:<topic>`) ship and stand alone: on the file list
// `npm pack --dry-run` gives, each `SHIPPED_DOCS` file (the changelog among them) and `docs/recipes/` are packed, the developers' own docs
// (`process.md`, `things-decisions.md`) aren't; in each shipped doc every relative link names a packed file (another
// shipped doc or a recipe's file), every other link is a web address. Links are read outside fenced code and code
// spans. A doc answered whole keeps within a plugin text's bound; a section-only one (the API reference, past it) is
// read as large as it is. A topic not in the list reads nothing; a listed one reads through the plugin-file reader, whole or its head,
// at Pi Roam's root as resolved at the start: a failure resolving the root when the first topic is read sticks to
// nothing.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import fs, { readFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { dirname, join, normalize } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ROOT } from "../src/install.ts";
import { PLUGIN_TEXT_MAX } from "../src/plugin-files.ts";
import { readShippedDoc, SHIPPED_DOCS, statShippedDoc } from "../src/shipped-docs.ts";

const run = promisify(execFile);

/** This checkout's `apps/roam`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The relative targets of `text`'s Markdown links, outside fenced code and code spans. */
function relativeLinks(text: string): string[] {
	const prose = text.replace(/^ *(```|~~~)[^\n]*\n[\s\S]*?^ *\1[^\n]*$/gm, "").replace(/(`+)[\s\S]*?\1/g, "");
	const links: string[] = [];
	for (const match of prose.matchAll(/\]\(([^)#\s]+)(#[^)]*)?\)/g))
		if (!/^[a-z][a-z0-9+.-]*:/i.test(match[1]!)) links.push(match[1]!);
	return links;
}

/** The files `npm pack` would ship, relative to `apps/roam`. */
async function packed(): Promise<ReadonlySet<string>> {
	const { stdout } = await run("npm", ["pack", "--dry-run", "--json", "--ignore-scripts"], {
		cwd: APP,
		timeout: 120_000,
		maxBuffer: 64 * 1024 * 1024,
	});
	const [pack] = JSON.parse(stdout) as [{ files: { path: string }[] }];
	return new Set(pack.files.map(({ path }) => path));
}

describe("the links' reading", () => {
	it("skips fenced code and code spans, and web addresses", () => {
		const text = [
			"[a](a.md) and `[b](b.md)` and [c](https://x.dev/c.md)",
			"```md",
			"[d](d.md)",
			"```",
			"~~~",
			"[e](e.md)",
			"~~~",
			"[f](recipes/f.ts#L1)",
		].join("\n");
		assert.deepEqual(relativeLinks(text), ["a.md", "recipes/f.ts"]);
	});
});

describe("the shipped docs", () => {
	// The first read of a listed topic in this process: Pi Roam's root failing to resolve then leaves no failure behind.
	it("read a topic after Pi Roam's root failed to resolve at the first read of another", async () => {
		const realpath = fs.realpath;
		fs.realpath = (async (path: Parameters<typeof realpath>[0], ...rest: unknown[]) => {
			if (path === ROOT) throw Object.assign(new Error("an I/O failure"), { code: "EIO" });
			return (realpath as (...args: unknown[]) => Promise<string>)(path, ...rest);
		}) as typeof realpath;
		syncBuiltinESMExports();
		try {
			await Promise.allSettled([statShippedDoc("pi-roam", context)]);
		} finally {
			fs.realpath = realpath;
			syncBuiltinESMExports();
		}
		assert.equal((await readShippedDoc("names", context)).kind, "text");
	});

	it("are packed with the recipes, the developers' docs not, and each relative link names a packed file", async () => {
		const files = await packed();
		for (const { file } of SHIPPED_DOCS) assert.ok(files.has(file), `${file} is packed`);
		assert.ok(
			[...files].some((file) => file.startsWith("docs/recipes/")),
			"docs/recipes is packed",
		);
		for (const developers of ["docs/process.md", "docs/things-decisions.md"])
			assert.ok(!files.has(developers), `${developers} is not packed`);
		for (const { file } of SHIPPED_DOCS) {
			const text = await readFile(join(APP, file), "utf8");
			for (const link of relativeLinks(text)) {
				const target = normalize(join(dirname(file), link)).replace(/\/$/, "");
				const found = files.has(target) || [...files].some((packedFile) => packedFile.startsWith(`${target}/`));
				assert.ok(found, `${file} links ${link}, which is not packed: link its repository address instead`);
			}
		}
	});

	it("answered whole, keep within a plugin text's bound; read by section, are read as large as they are", async () => {
		for (const { file, whole } of SHIPPED_DOCS) {
			const bytes = (await readFile(join(APP, file))).length;
			if (whole)
				assert.ok(
					bytes <= PLUGIN_TEXT_MAX,
					`${file} (${bytes} bytes) is answered whole: split it or read it by section`,
				);
		}
	});

	it("read a listed topic through the reader, whole or its head, and nothing for any other", async () => {
		const whole = await readShippedDoc("pi-roam", context);
		assert.equal(whole.kind, "text");
		assert.equal(whole.kind === "text" && whole.text, await readFile(join(APP, "docs/pi-roam.md"), "utf8"));
		const head = await readShippedDoc("target-api", context, 100);
		assert.ok(head.kind === "text" && head.text.length <= 100 && head.text.startsWith("# "));
		// The one outside `docs/`.
		const changelog = await readShippedDoc("changelog", context);
		assert.equal(changelog.kind === "text" && changelog.text, await readFile(join(APP, "CHANGELOG.md"), "utf8"));
		const stat = await statShippedDoc("recipes", context);
		assert.equal(stat.kind === "file" && stat.size, (await readFile(join(APP, "docs/recipes.md"))).length);
		const reference = await readShippedDoc("target-api", context);
		assert.equal(
			reference.kind === "text" && reference.text,
			await readFile(join(APP, "docs/target-api.md"), "utf8"),
		);
		for (const topic of ["process", "things-decisions", "README", "../src/app"]) {
			assert.deepEqual(await readShippedDoc(topic, context), { kind: "none" }, `${topic} reads nothing`);
			assert.deepEqual(await statShippedDoc(topic, context), { kind: "none" }, `${topic} stats nothing`);
		}
	});
});
