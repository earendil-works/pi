// How a type is read as data for the contracts' gate (`src/plugin-kit/contracts/type-shapes.ts`), on a module written
// here: what a change to it would hide from `released-contracts.test.ts` if a part were read by its name alone.

import assert from "node:assert/strict";
import { mkdirSync, mkdtempSync, realpathSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { it } from "node:test";
import * as is from "typescript/ast/is";
import * as files from "typescript/fs";
import * as sync from "typescript/sync";
import { type Shape, typedExports } from "../src/plugin-kit/contracts/type-shapes.ts";

/** The shape of `Entry` in a module of its own saying `text`, beside `more` files, and the named types it reaches. */
function shapeOf(text: string, more: Readonly<Record<string, string>> = {}) {
	// The run's own temporary folder, which the runner removes.
	const root = realpathSync(mkdtempSync(join(tmpdir(), "type-shapes-")));
	mkdirSync(join(root, "src/api/v1/web"), { recursive: true });
	writeFileSync(join(root, "src/api/v1/web/css.d.ts"), "export {};");
	for (const [path, content] of Object.entries(more)) {
		mkdirSync(dirname(join(root, path)), { recursive: true });
		writeFileSync(join(root, path), content);
	}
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

it("reads a schema's values by their members where the schema's package is installed, as an author has it", () => {
	const schemas = {
		"node_modules/@earendil-works/pi-schema/index.d.ts": `export type Static<S> = S extends { readonly fields: infer F } ? { [K in keyof F]: F[K] } : never;`,
		"node_modules/other/index.d.ts": "export type Values<S> = { [K in keyof S]: S[K] } & {};",
	};
	const { types } = shapeOf(
		`import type { Static } from "@earendil-works/pi-schema";
import type { Values } from "other";
type Help = { readonly fields: { console: string; localhost?: boolean } };
export type Entry = { app: NonNullable<Static<Help>>; rest: NonNullable<Values<{ a: string }>> };`,
		schemas,
	);
	const { members } = types["contract.ts Entry"] as { readonly members: Readonly<Record<string, Shape>> };
	assert.deepEqual(members.app, {
		members: { console: "string", "localhost?": { oneOf: ["undefined", "false", "true"] } },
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
