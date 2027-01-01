// How a type is read as data for the contracts' gate (`src/plugin-kit/contracts/type-shapes.ts`), on a module written
// here: what a change to it would hide from `released-contracts.test.ts` if a part were read by its name alone.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { it } from "node:test";
import * as is from "typescript/ast/is";
import * as files from "typescript/fs";
import * as sync from "typescript/sync";
import { typedExports } from "../src/plugin-kit/contracts/type-shapes.ts";

/** The shape of `Entry` in a module of its own saying `text`, and the named types it reaches. */
function shapeOf(text: string) {
	// The run's own temporary folder, which the runner removes.
	const root = realpathSync(mkdtempSync(join(tmpdir(), "type-shapes-")));
	mkdirSync(join(root, "src/api/v1/web"), { recursive: true });
	writeFileSync(join(root, "src/api/v1/web/css.d.ts"), "export {};");
	writeFileSync(join(root, "tsconfig.json"), JSON.stringify({ compilerOptions: { strict: true, types: [] } }));
	const file = join(root, "contract.ts");
	writeFileSync(
		file,
		`type Registry<C> = { readonly c?: C };\n${text}\nexport declare const Entries: Registry<Entry>;\n`,
	);
	const { exports, contexts, types } = typedExports({ sync, files, is }, root, [file], new Set(["Registry"]));
	return { shape: exports.get(file)!.get("Entries")![0], contexts, types };
}

it("reads Record, Pick, Partial and Readonly as the members they make", () => {
	const { types } = shapeOf(
		`type Row = { name: string; size?: number };
export type Entry = { a: Record<"x" | "y", string>; b: Partial<Row>; c: Readonly<Pick<Row, "name">>; d: Record<string, Row> };`,
	);
	assert.deepEqual(types["contract.ts Entry"], {
		members: {
			a: { members: { x: "string", y: "string" } },
			b: { members: { "name?": { oneOf: ["undefined", "string"] }, "size?": { oneOf: ["undefined", "number"] } } },
			c: { members: { name: "string" } },
			d: { members: { "[string]": { ref: "contract.ts Row" } } },
		},
	});
});

it("reads a named type once, one that reaches itself too, and another package's by its name", () => {
	const { shape, types } = shapeOf(
		"export type Entry = { under: readonly Entry[]; on(name: string): Promise<void>; seen: ReadonlyMap<string, Entry> };",
	);
	const entry = { ref: "contract.ts Entry" };
	assert.deepEqual(shape, entry);
	assert.deepEqual(types, {
		"contract.ts Entry": {
			members: {
				under: { items: entry },
				on: { takes: ["string"], gives: { named: "Promise", of: ["void"] } },
				seen: { named: "ReadonlyMap", of: ["string", entry] },
			},
		},
	});
});

it("reads the contexts a module declares by name, exported or not, and refuses one it can't read", () => {
	const declared = (call: string) => `type Entry = string;
type Side = { open(): void };
declare const plugin: { id(name: string): string };
declare function namedContext<T>(name: string, fallback: T): { value: T };
const Shown = ${call};
export const Wide = namedContext<boolean>(plugin.id("wide"), false);
void Shown;`;
	const { contexts, types } = shapeOf(declared('namedContext<Side | undefined>(plugin.id("side"), undefined)'));
	assert.deepEqual(
		contexts.map(({ name, value }) => [name, value]),
		[
			["side", { oneOf: ["undefined", { ref: "contract.ts Side" }] }],
			["wide", "boolean"],
		],
	);
	assert.deepEqual(types["contract.ts Side"], { members: { open: { takes: [], gives: "void" } } });
	assert.throws(() => shapeOf(declared('namedContext(plugin.id("side"), "")')), /write namedContext<Value>/);
});
