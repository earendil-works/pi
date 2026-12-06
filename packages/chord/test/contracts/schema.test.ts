// Tests of the schema helpers: the JSON Schema they build over pi-schema's builders, their types, `bytes()`, `method`,
// and that a contract's declaration can name every type of its members.

import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { compile } from "@earendil-works/pi-schema";
import { describe, expect, expectTypeOf, it } from "vitest";
import { schemaFingerprint } from "../../src/contracts/fingerprint.ts";
import { hostKind } from "../../src/contracts/host-kind.ts";
import {
	arr,
	type Brand,
	bool,
	bytes,
	type IntegerSchema,
	int,
	listOf,
	lit,
	map,
	method,
	nul,
	num,
	obj,
	oneOf,
	opt,
	type ParamsOf,
	remote,
	type Static,
	str,
	union,
	unknown,
} from "../../src/contracts/index.ts";
import { Method } from "../../src/contracts/internal.ts";
import { defineTable, eq, query, type RowOf } from "../../src/store/index.ts";
import type { Equal } from "../support.ts";

describe("schema helpers", () => {
	it("produce plain JSON Schema with bounds under their JSON Schema names", () => {
		expect(str({ min: 1, max: 3, pattern: "^a" })).toEqual({
			type: "string",
			minLength: 1,
			maxLength: 3,
			pattern: "^a",
		});
		expect(num({ min: 0 })).toEqual({ type: "number", minimum: 0 });
		expect(int({ max: 9 })).toEqual({ type: "integer", maximum: 9 });
		expect(arr(bool(), { min: 1, max: 2 })).toEqual({
			type: "array",
			items: { type: "boolean" },
			minItems: 1,
			maxItems: 2,
		});
		expect(nul()).toEqual({ type: "null" });
		expect(lit(3)).toEqual({ type: "number", const: 3 });
		expect(oneOf("a", "b")).toEqual({ anyOf: [lit("a"), lit("b")] });
		expect(union([str(), nul()])).toEqual({ anyOf: [str(), nul()] });
		expect(map(int())).toEqual({ type: "object", patternProperties: { "^.*$": int() } });
		expect(unknown()).toEqual({});
	});

	it("leave absent bounds out instead of writing undefined", () => {
		expect(Object.keys(str())).toEqual(["type"]);
		expect(Object.keys(bytes())).toEqual(["type"]);
	});

	it("obj() is always closed and opt() makes a field optional", () => {
		const schema = obj({ a: str(), b: opt(int()) });
		expect(schema).toEqual({
			type: "object",
			required: ["a"],
			properties: { a: str(), b: int() },
			additionalProperties: false,
		});
		expect(compile(schema).check({ a: "x" })).toBe(true);
		expect(compile(schema).check({ a: "x", c: 1 })).toBe(false);
	});

	it("Static gives the values' type; pi-schema's compiler checks them", () => {
		const schema = obj({ kind: oneOf("chat", "agent"), n: opt(int()), tags: arr(str()), data: bytes() });
		type Expected = { kind: "chat" | "agent"; n?: number; tags: string[]; data: Uint8Array };
		expectTypeOf<Equal<Static<typeof schema>, Expected>>().toEqualTypeOf<true>();
		expect(compile(schema).check({ kind: "chat", tags: [], data: new Uint8Array(1) })).toBe(true);
	});
});

describe("brands", () => {
	type WorkspaceId = Brand<string, "workspace">;
	type SessionId = WorkspaceId & Brand<string, "session">;
	type ThingId = Brand<string, "thing">;
	type EpochMs = Brand<number, "epochMs">;
	const Server = hostKind("server");

	it("build the plain schema: JSON, fingerprints and table records are unchanged", () => {
		expect(str<WorkspaceId>()).toEqual(str());
		expect(str<ThingId>({ max: 8, pattern: "^t" })).toEqual(str({ max: 8, pattern: "^t" }));
		expect(int<EpochMs>({ min: 0 })).toEqual(int({ min: 0 }));
		expect(num<EpochMs>()).toEqual(num());
		expect(int<EpochMs>({ default: 0 })).toEqual(int({ default: 0 }));
		expect(str<WorkspaceId>({ default: "" })).toEqual(str({ default: "" }));
		expect(schemaFingerprint(str<WorkspaceId>(), "id")).toBe(schemaFingerprint(str(), "id"));
		const [w, t, at] = [str<WorkspaceId>(), str<ThingId>(), int<EpochMs>()];
		const branded = remote("example.ids", {
			version: 1,
			params: { workspace: w, thing: t },
			hostAddress: () => Server(),
			state: { rows: listOf(obj({ thing: t, at })), newest: obj({ thing: t, at }) },
			methods: { move: method(obj({ to: w, thing: opt(t) }), t) },
		});
		const plain = remote("example.ids", {
			version: 1,
			params: { workspace: str(), thing: str() },
			hostAddress: () => Server(),
			state: { rows: listOf(obj({ thing: str(), at: int() })), newest: obj({ thing: str(), at: int() }) },
			methods: { move: method(obj({ to: str(), thing: opt(str()) }), str()) },
		});
		expect(branded.fingerprint).toBe(plain.fingerprint);
		const brandedRows = defineTable("example.ids", {
			version: 1,
			columns: { workspace: w, thing: t, at },
			key: ["workspace", "thing"],
			indexes: { by_time: ["workspace", "at"] },
		});
		const plainRows = defineTable("example.ids", {
			version: 1,
			columns: { workspace: str(), thing: str(), at: int() },
			key: ["workspace", "thing"],
			indexes: { by_time: ["workspace", "at"] },
		});
		expect(brandedRows.fingerprint).toBe(plainRows.fingerprint);
		expect(brandedRows.record).toEqual(plainRows.record);
	});

	it("type params, columns, rows and arguments by name: a swapped id is refused, a sub-brand passes as its parent", () => {
		const WorkspaceId = str<WorkspaceId>();
		const ThingId = str<ThingId>();
		const Branded = remote("example.typed", {
			version: 1,
			params: { workspace: WorkspaceId, thing: ThingId },
			hostAddress: () => Server(),
			state: {},
			methods: { move: method(obj({ to: WorkspaceId }), ThingId) },
		});
		const columns = { workspace: WorkspaceId, thing: ThingId, at: int<EpochMs>() };
		const Rows = defineTable("example.typed", { version: 1, columns, key: ["workspace", "thing"] });
		const [workspace, session, thing] = ["w", "s", "t"] as [WorkspaceId, SessionId, ThingId];
		expectTypeOf<Equal<ParamsOf<typeof Branded>["workspace"], WorkspaceId>>().toEqualTypeOf<true>();
		expectTypeOf<Equal<RowOf<typeof columns>["at"], EpochMs>>().toEqualTypeOf<true>();
		const params: ParamsOf<typeof Branded> = { workspace: session, thing };
		// @ts-expect-error: swapped ids
		const swapped: ParamsOf<typeof Branded> = { workspace: thing, thing: workspace };
		// @ts-expect-error: a workspace is no session
		const narrowed: SessionId = workspace;
		query(Rows).where((r) => eq(r.workspace, session));
		// @ts-expect-error: a thing's id where a workspace's belongs
		query(Rows).where((r) => eq(r.workspace, thing));
		expectTypeOf<Static<typeof WorkspaceId>>().toEqualTypeOf<WorkspaceId>();
		expect([params, swapped, narrowed]).toHaveLength(3);
	});

	it("takes any string or number subtype: another library's brand, a literal union (the author's promise, not a check)", () => {
		// Durable's ids are brands of their own shape, not `Brand`'s: they fit as they are.
		type EntryId = number & { readonly __id: "entry" };
		type ConversationId = number & { readonly __id: "conversation" };
		const columns = {
			entry: int<EntryId>(),
			conversation: int<ConversationId>({ min: 1 }),
			mode: str<"on" | "off">(),
		};
		expectTypeOf<Equal<RowOf<typeof columns>["entry"], EntryId>>().toEqualTypeOf<true>();
		expectTypeOf<Equal<RowOf<typeof columns>["mode"], "on" | "off">>().toEqualTypeOf<true>();
		const conversation = 1 as ConversationId;
		// @ts-expect-error: a conversation's id where an entry's belongs
		const entry: RowOf<typeof columns>["entry"] = conversation;
		// The schema is the plain one: a literal union is not checked (`oneOf` checks).
		expect(columns.mode).toEqual(str());
		expect(columns.entry).toEqual(int());
		expect(entry).toBe(1);
	});
});

describe("bytes", () => {
	it("is plain data: the marker and nothing else", () => {
		const schema = bytes({ min: 1, max: 2 });
		expect(Reflect.ownKeys(schema)).toEqual(["type", "minLength", "maxLength"]);
		expect(schema).toEqual({ type: "bytes", minLength: 1, maxLength: 2 });
	});

	it("checks instanceof Uint8Array and the length bounds", () => {
		const validator = compile(bytes({ min: 1, max: 2 }));
		expect(validator.check(new Uint8Array(1))).toBe(true);
		expect(validator.check(new Uint8Array(2))).toBe(true);
		expect(validator.check(new Uint8Array(0))).toBe(false);
		expect(validator.check(new Uint8Array(3))).toBe(false);
		expect(validator.check([1])).toBe(false);
		expect(validator.check("ab")).toBe(false);
	});

	it("checks inside a record (slices.md L1 carry-over)", () => {
		const validator = compile(map(bytes({ max: 1 })));
		expect(validator.check({ a: new Uint8Array(1) })).toBe(true);
		expect(validator.check({ a: new Uint8Array(2) })).toBe(false);
	});
});

describe("method", () => {
	it("an omitted side is null", () => {
		expect(method()).toEqual(new Method(nul(), nul()));
		expect(method(str())).toEqual(new Method(str(), nul()));
		expect(method(undefined, int())).toEqual(new Method(nul(), int()));
		expectTypeOf(method(undefined, int())).toEqualTypeOf<Method<ReturnType<typeof nul>, IntegerSchema>>();
	});
});

describe("the types of a contract's members", () => {
	// A package that exports a contract emits its declaration, which holds the contract's inferred type. A type in it
	// that Chord's entry point does not export is written as a path into `node_modules/@earendil-works/chord/` (or
	// refused, TS2883): a declaration no consumer of that package can resolve.
	it("are all exported, so a contract's emitted declaration names them through Chord's entry point", () => {
		const directory = mkdtempSync(join(tmpdir(), "chord-declarations-"));
		try {
			mkdirSync(join(directory, "node_modules", "@earendil-works"), { recursive: true });
			symlinkSync(
				resolve(import.meta.dirname, "../.."),
				join(directory, "node_modules", "@earendil-works", "chord"),
			);
			writeFileSync(join(directory, "contract.ts"), EVERY_MEMBER_KIND);
			writeFileSync(join(directory, "tsconfig.json"), JSON.stringify(DECLARATIONS));
			const tsc = resolve(import.meta.dirname, "../../../../node_modules/typescript/bin/tsc");
			const emitted = spawnSync(process.execPath, [tsc, "-p", directory], { encoding: "utf8" });
			expect([emitted.stdout, emitted.status]).toEqual(["", 0]);
			const declaration = readFileSync(join(directory, "out", "contract.d.ts"), "utf8");
			expect(declaration).toContain("Method<");
			expect(declaration.match(/import\("[^"]*node_modules[^"]*"[^)]*\)\.\w+/g)).toBeNull();
		} finally {
			rmSync(directory, { recursive: true, force: true });
		}
	});
});

// The workspace's sources (`customConditions`), so the test needs no build.
const DECLARATIONS = {
	compilerOptions: {
		strict: true,
		module: "NodeNext",
		moduleResolution: "NodeNext",
		customConditions: ["source"],
		allowImportingTsExtensions: true,
		declaration: true,
		emitDeclarationOnly: true,
		outDir: "out",
		skipLibCheck: true,
		types: [],
	},
	include: ["contract.ts"],
};

const EVERY_MEMBER_KIND = `
import * as chord from "@earendil-works/chord";
const { arr, bool, bytes, event, hostKind, int, keyed, listOf, lit, local, map, method, nul, num, obj, oneOf, opt, queries, remote, str, union, unknown, whileFollowed } = chord;

export const Home = hostKind("home", { id: str() });
const item = obj({ id: str(), kind: oneOf("a", "b"), size: opt(int()), tags: arr(str()), blob: bytes() });
const state = { owner: str<chord.Brand<string, "owner">>(), at: int<chord.Brand<number, "at">>(), text: str({ default: "" }), mode: oneOf("on", "off", 1), any: unknown(), flag: bool(), nothing: nul() };
const methods = { plain: method(), put: method(obj({ at: num(), what: union([lit("x"), map(int())]) }), item) };
export const Stored = local("fixture.stored", {
	version: 1,
	params: { part: oneOf("left", "right") },
	members: {
		...state,
		...methods,
		items: keyed(item),
		homes: keyed(item, Home),
		changed: event(item),
		list: queries(item, { all: nul(), some: obj({ kind: oneOf("a", "b") }) }),
		watched: whileFollowed(int()),
	},
});
export const Served = remote("fixture.served", {
	version: 1,
	params: { id: str() },
	hostAddress: (params) => Home(params),
	admission: obj({ role: oneOf("editor", "reader") }),
	state: { ...state, rows: listOf(obj({ id: str() })), shown: whileFollowed(str()) },
	methods: { plain: methods.plain, put: methods.put },
	events: { changed: item },
	ticks: {
		edit: { label: { namespace: "fixture", key: "tickEdit", params: [] }, gives: ["put", "changed", "shown", "export"] },
		export: {},
	},
});
`;
