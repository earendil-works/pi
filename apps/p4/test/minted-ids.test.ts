// New ids are UUIDv7s (`uuidv7()` from `/v1*`), ids derived from a key UUIDv5s (`thingIdFor`): no code of p4's (the base,
// its plugins, tests, benches and recipes) mints one with `randomUUID`, read from the syntax tree, so a `randomUUID` a
// test writes into a string for the browser to run is none. The exceptions are listed with their reasons, each with the
// number of its uses: a new use in an excepted file fails too. The docs show no call of `randomUUID` but in a string a
// browser runs.

import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { parseAst } from "rolldown/parseAst";

/** This checkout's `apps/p4`. */
const APP = fileURLToPath(new URL("..", import.meta.url));

/** The folders of p4's code (relative to `apps/p4`): the recipes are under `docs/`. */
const CODE = ["src", "plugins", "test", "bench", "docs"];

/**
 * The files that may still call `randomUUID` (relative to `apps/p4`), each with its number of uses and why. Every other
 * file has none.
 */
const EXCEPTIONS: Readonly<Record<string, { readonly uses: number; readonly why: string }>> = {
	"plugins/shell-env/login-shell-env.ts": {
		uses: 1,
		why: "the marker around the login shell's output must be unguessable; a UUIDv7's sequence is a counter",
	},
	"plugins/radius/test/fake-relay.ts": {
		uses: 2,
		why: "it stands in for Radius's relay, whose channel ids are version 4 (`remote-protocol.ts` checks them)",
	},
	// The page's ids, ERNDL-1744's to change: the history entries' keys, a composer's request ids, its chips' ids.
	"src/api/v1/web/route.ts": { uses: 2, why: "ERNDL-1744: a history entry's key" },
	"plugins/coding/start-composer.tsx": { uses: 1, why: "ERNDL-1744: a composer's request id" },
	"plugins/transcript/session-composer.tsx": { uses: 1, why: "ERNDL-1744: a composer's request id" },
	"plugins/transcript/suggestions.tsx": { uses: 1, why: "ERNDL-1744: a chip's id" },
	"plugins/transcript/uploads.ts": { uses: 2, why: "ERNDL-1744: a chip's id" },
	"plugins/transcript/chips.tsx": { uses: 3, why: "ERNDL-1744: a chip's id" },
	"plugins/mentions/sent-value.ts": { uses: 1, why: "ERNDL-1744: a chip's id" },
	"test/plugins/held-flood/web.tsx": { uses: 1, why: "ERNDL-1744: a test page's row ids" },
};

/** Every `.ts` and `.tsx` file under `dir` (relative to `apps/p4`), `node_modules` and `dist` left out. */
function sources(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules" && entry.name !== "dist") out.push(...sources(path));
		} else if (/\.tsx?$/.test(entry.name)) out.push(path);
	}
	return out;
}

/** Every `.md` file under `dir` (relative to `apps/p4`). */
function markdown(dir: string): string[] {
	const out: string[] = [];
	for (const entry of readdirSync(join(APP, dir), { withFileTypes: true })) {
		const path = join(dir, entry.name);
		if (entry.isDirectory()) {
			if (entry.name !== "node_modules") out.push(...markdown(path));
		} else if (entry.name.endsWith(".md")) out.push(path);
	}
	return out;
}

/** A syntax tree's node, as far as this walk reads it. */
type Node = {
	readonly type?: string;
	readonly start?: number;
	readonly name?: string;
	readonly value?: unknown;
	readonly computed?: boolean;
	readonly property?: Node;
	readonly callee?: Node;
	readonly imported?: Node;
	readonly local?: Node;
	readonly key?: Node;
	readonly properties?: readonly Node[];
};

/** Whether `node` names `randomUUID`: an identifier, or a string as a computed member's key. */
function namesRandomUuid(node: Node | undefined): boolean {
	return (node?.type === "Identifier" && node.name === "randomUUID") || node?.value === "randomUUID";
}

/**
 * The 1-based lines of `text` (the source of `name`) that use `randomUUID` as code: a call of it by name, any member
 * `.randomUUID` (`crypto.randomUUID()`, `globalThis.crypto["randomUUID"]`, one read without a call), an import of it
 * under another name, and a destructuring of it. Text that merely spells it (a string, a comment) is none.
 */
function usesOf(text: string, name: string): number[] {
	const lines: number[] = [];
	const at = (node: Node) => lines.push(text.slice(0, node.start).split("\n").length);
	const visit = (node: unknown): void => {
		if (Array.isArray(node)) {
			for (const child of node) visit(child);
			return;
		}
		if (node === null || typeof node !== "object") return;
		const each = node as Node;
		if (each.type === "MemberExpression" && namesRandomUuid(each.property)) at(each);
		else if (each.type === "CallExpression" && each.callee?.type === "Identifier" && namesRandomUuid(each.callee))
			at(each);
		else if (each.type === "ImportSpecifier" && namesRandomUuid(each.imported) && !namesRandomUuid(each.local))
			at(each);
		else if (each.type === "ObjectPattern")
			for (const property of each.properties ?? []) if (namesRandomUuid(property.key)) at(property);
		for (const value of Object.values(node)) if (typeof value === "object") visit(value);
	};
	visit(parseAst(text, { lang: name.endsWith(".tsx") ? "tsx" : "ts" }, name));
	return lines;
}

describe("minted ids", () => {
	it("reads uses from the syntax tree: each form counts, a string or a comment spelling it is none", () => {
		const source = [
			'import { randomUUID } from "node:crypto";',
			'import { randomUUID as fresh } from "node:crypto";',
			"randomUUID();",
			"crypto.randomUUID();",
			'globalThis.crypto["randomUUID"]();',
			"const mint = crypto.randomUUID;",
			"const { randomUUID: other } = crypto;",
			'const page = `history.pushState({ key: crypto.randomUUID() }, "", path)`;',
			"// crypto.randomUUID()",
			"uuidv7();",
		].join("\n");
		assert.deepEqual(usesOf(source, "test.ts"), [2, 3, 4, 5, 6, 7]);
	});

	it("no code of p4's mints an id with randomUUID, but the listed exceptions, each with its number of uses", () => {
		const found: Record<string, number[]> = {};
		for (const file of CODE.flatMap(sources)) {
			const lines = usesOf(readFileSync(join(APP, file), "utf8"), file);
			if (lines.length > 0) found[file] = lines;
		}
		const wrong = Object.entries(found)
			.filter(([file, lines]) => EXCEPTIONS[file]?.uses !== lines.length)
			.map(([file, lines]) => `${file}:${lines.join(",")}`);
		assert.deepEqual(wrong, [], "use uuidv7() from /v1*, or a UUIDv5 for an id derived from a key");
		// An exception whose uses went is taken off the list.
		assert.deepEqual(
			Object.keys(EXCEPTIONS).filter((file) => found[file] === undefined),
			[],
		);
	});

	it("the docs call no randomUUID but in a string a browser runs (a history entry's key, ERNDL-1744's)", () => {
		const lines = markdown("docs").flatMap((file) =>
			readFileSync(join(APP, file), "utf8")
				.split("\n")
				.map((line, index) => ({ file, line, index }))
				.filter(
					({ line }) =>
						line.includes("randomUUID(") && !line.includes("pushState({ p4entry: crypto.randomUUID() }"),
				)
				.map(({ file, index }) => `${file}:${index + 1}`),
		);
		assert.deepEqual(lines, []);
	});
});
