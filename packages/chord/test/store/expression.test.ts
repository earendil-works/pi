// Tests of the table expression language: the builders and their compilation into the data vocabulary.
import { describe, expect, it } from "vitest";
import { type Brand, bool, hostKind, int, nul, num, obj, opt, str } from "../../src/contracts/index.ts";
import {
	add,
	and,
	coalesce,
	compileSet,
	compileWhere,
	concat,
	eq,
	gt,
	gte,
	inArray,
	isNull,
	listedValues,
	lt,
	lte,
	max,
	ne,
	not,
	or,
	prefix,
	replacePrefix,
	sub,
	when,
} from "../../src/store/expression.ts";
import { host } from "../../src/store/host-column.ts";
import { json } from "../../src/store/json-column.ts";
import type { ColumnRefs } from "../../src/store/query.ts";
import { defineTable } from "../../src/store/table.ts";

const T = defineTable("t", {
	version: 1,
	columns: {
		id: str(),
		path: str(),
		n: int(),
		x: num(),
		b: bool(),
		note: opt(str()),
		count: opt(int()),
		meta: opt(json(obj({ a: int() }), { version: 1 })),
	},
	key: ["id"],
});
type C = typeof T extends { "~columns"?: infer X } ? NonNullable<X> : never;
const refs = T.refs as ColumnRefs<C>;
const args = expect.objectContaining({ code: "invalid", reason: "args" });
describe("compiling conditions", () => {
	it("compiles every operator into data", () => {
		const where = and(
			eq(refs.path, "a"),
			ne(refs.n, 1),
			lt(refs.n, 2),
			lte(refs.x, 2.5),
			gt(refs.n, 0),
			gte(refs.path, "a"),
			inArray(refs.n, [1, 2]),
			isNull(refs.note),
			prefix(refs.path, "a/"),
			or(not(eq(refs.b, true))),
		);
		expect(compileWhere(T, where, "where")).toEqual({
			and: [
				{ eq: ["path", "a"] },
				{ ne: ["n", 1] },
				{ lt: ["n", 2] },
				{ lte: ["x", 2.5] },
				{ gt: ["n", 0] },
				{ gte: ["path", "a"] },
				{ inArray: ["n", [1, 2]] },
				{ isNull: "note" },
				{ prefix: ["path", "a/"] },
				{ or: [{ not: { eq: ["b", true] } }] },
			],
		});
	});

	it("refuses undefined and null operands (rule 16), wrong types, json and unknown columns", () => {
		expect(() => compileWhere(T, eq(refs.note, undefined as never), "where")).toThrow("ask with isNull");
		expect(() => compileWhere(T, eq(refs.note, null as never), "where")).toThrow(args);
		expect(() => compileWhere(T, eq(refs.n, "1" as never), "where")).toThrow(args);
		expect(() => compileWhere(T, eq(refs.n, 1.5), "where")).toThrow(args);
		expect(() => compileWhere(T, eq(refs.meta as never, 1), "where")).toThrow("not queryable");
		expect(() => compileWhere(T, eq({ column: "nope" } as never, 1), "where")).toThrow("expected a column reference");
		expect(() => compileWhere(T, "x", "where")).toThrow("expected a condition");
		expect(() => compileWhere(T, prefix(refs.n as never, "a"), "where")).toThrow("str() column");
	});

	it("makes text operands storable", () => {
		expect(compileWhere(T, eq(refs.path, "a\uD800"), "where")).toEqual({ eq: ["path", "a\uFFFD"] });
		expect(() => compileWhere(T, prefix(refs.path, "a\0"), "where")).toThrow("NUL");
	});
});

describe("the values a condition lists (ERNDL-1403)", () => {
	it("counts every inArray's values, under and, or, not and inside an exists; other terms list none", () => {
		const where = compileWhere(
			T,
			and(
				inArray(refs.n, [1, 2, 3]),
				or(eq(refs.path, "a"), not(inArray(refs.path, ["a", "b"]))),
				isNull(refs.note),
			),
			"where",
		);
		expect(listedValues(where)).toBe(5);
		expect(listedValues({ inArray: ["n", []] })).toBe(0);
		expect(listedValues({ exists: ["set", [["k", "id"]], { inArray: ["k", ["x", "y"]] }] })).toBe(2);
		expect(listedValues({ and: [{ exists: ["set", [["k", "id"]], null] }, { prefix: ["path", "a/"] }] })).toBe(0);
	});
});

describe("compiling sets", () => {
	it("compiles plain values and expressions into one vocabulary, a clear as null (rule 14)", () => {
		expect(compileSet(T, { path: "p", note: undefined, b: true, meta: { a: 1 } }, "update")).toEqual({
			path: "p",
			note: null,
			b: true,
			meta: { json: { a: 1 } },
		});
		const set = compileSet(
			T,
			{
				n: add(refs.n, 1),
				count: sub(coalesce(refs.count, 0), refs.n),
				x: max(refs.x, 1.5),
				path: replacePrefix(concat(refs.path, "/"), "a/", "b/"),
				note: when(gt(refs.n, 1), refs.path, refs.note),
			},
			"update",
		);
		expect(JSON.parse(JSON.stringify(set))).toEqual({
			n: { add: [{ col: "n" }, 1] },
			count: { sub: [{ coalesce: [{ col: "count" }, 0] }, { col: "n" }] },
			x: { max: [{ col: "x" }, 1.5] },
			path: { replacePrefix: [{ concat: [{ col: "path" }, "/"] }, "a/", "b/"] },
			note: { when: [{ gt: ["n", 1] }, { col: "path" }, { col: "note" }] },
		});
	});

	it("refuses an empty set, key columns (rule 13), unknown columns and clears of non-opt columns", () => {
		expect(() => compileSet(T, {}, "update")).toThrow("empty");
		expect(() => compileSet(T, { id: "x" }, "update")).toThrow("cannot change");
		expect(() => compileSet(T, { nope: 1 }, "update")).toThrow('no column "nope"');
		expect(() => compileSet(T, { path: undefined }, "update")).toThrow("cannot be cleared");
	});

	it("undefined clears an opt column; null is a json(...) cell's JSON null and refused for scalar columns", () => {
		expect(compileSet(T, { note: undefined, meta: undefined }, "update")).toEqual({ note: null, meta: null });
		const Nullable = defineTable("n", {
			version: 1,
			columns: { id: str(), data: json(nul(), { version: 1 }) },
			key: ["id"],
		});
		expect(compileSet(Nullable, { data: null }, "update")).toEqual({ data: { json: null } });
		expect(() => compileSet(T, { note: null as never }, "update")).toThrow("null is no str value");
	});

	it("refuses integer arithmetic outside int columns (rule 10), type mismatches and nullable results into non-opt columns", () => {
		expect(() => compileSet(T, { x: add(refs.n, 1) }, "update")).toThrow("add gives int");
		expect(() => compileSet(T, { path: max(refs.n, 1) as never }, "update")).toThrow("gives int or num");
		expect(() => compileSet(T, { path: refs.n as never }, "update")).toThrow('column "n" is int, not str');
		expect(() => compileSet(T, { n: add(refs.count, 1) }, "update")).toThrow("may be NULL");
		expect(() => compileSet(T, { path: refs.note }, "update")).toThrow("may be NULL");
		expect(compileSet(T, { path: coalesce(refs.note, "d") }, "update")).toEqual({
			path: { coalesce: [{ col: "note" }, "d"] },
		});
		expect(() => compileSet(T, { meta: refs.meta as never }, "update")).toThrow("plain values");
	});
});

describe("host(...) columns", () => {
	const Session = hostKind("session", { id: str() });
	const P = defineTable("p", { version: 1, columns: { id: str(), session: host(Session) }, key: ["id"] });
	type PC = typeof P extends { "~columns"?: infer X } ? NonNullable<X> : never;
	const h = P.refs as ColumnRefs<PC>;
	const S1 = Session({ id: "S1" });

	it("compare with addresses by eq, ne and inArray, compiled to keys", () => {
		expect(compileWhere(P, eq(h.session, S1), "where")).toEqual({ eq: ["session", "session|S1"] });
		expect(compileWhere(P, ne(h.session, S1), "where")).toEqual({ ne: ["session", "session|S1"] });
		expect(compileWhere(P, inArray(h.session, [S1, Session({ id: "S2" })]), "where")).toEqual({
			inArray: ["session", ["session|S1", "session|S2"]],
		});
		expect(() => compileWhere(P, eq(h.session, "session|S1" as never), "where")).toThrow(
			"expected an address of session",
		);
	});

	it("refuse order comparisons, isNull and prefix", () => {
		expect(() => compileWhere(P, lt(h.session as never, S1 as never), "where")).toThrow("eq, ne, inArray only");
		expect(() => compileWhere(P, isNull(h.session as never), "where")).toThrow("eq, ne, inArray only");
		expect(() => compileWhere(P, prefix(h.session as never, "session"), "where")).toThrow("eq, ne, inArray only");
	});

	it("take addresses in a set, never an expression", () => {
		expect(compileSet(P, { session: S1 }, "set")).toEqual({ session: "session|S1" });
		expect(() => compileSet(P, { session: concat("a", "b") as never }, "set")).toThrow(
			"host(...) columns take plain values",
		);
		expect(() => compileSet(T, { path: h.session as never }, "set")).toThrow('no column "session"');
	});
});

describe("typed comparisons", () => {
	type Workspace = Brand<string, "workspace">;
	type Session = Workspace & Brand<string, "session">;
	type Note = Brand<string, "note">;
	const D = defineTable("typed", {
		version: 1,
		columns: { ws: str<Workspace>(), session: str<Session>(), at: int() },
		key: ["ws"],
	});
	const r = D.refs as ColumnRefs<typeof D extends { "~columns"?: infer X } ? NonNullable<X> : never>;
	const [workspace, session, note] = ["w", "s", "n"] as [Workspace, Session, Note];
	const text: string = "w";

	it("infer from the column alone: another brand, a parent brand or a plain string is refused; a sub-brand passes", () => {
		const accepted = [eq(r.ws, workspace), eq(r.ws, session), inArray(r.ws, [workspace, session]), lt(r.at, 1)];
		// @ts-expect-error: a workspace is not always a session
		const parent = eq(r.session, workspace);
		// @ts-expect-error: a plain string is no workspace's id
		const plain = eq(r.ws, text);
		// @ts-expect-error: a note in a list of workspaces
		const listed = inArray(r.ws, [workspace, note]);
		// @ts-expect-error: a literal is no workspace's id
		const literal = ne(r.ws, "w");
		expect([...accepted, parent, plain, listed, literal]).toHaveLength(8);
	});
});
