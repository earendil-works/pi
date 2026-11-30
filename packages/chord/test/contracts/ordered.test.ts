// Ordered members (ERNDL-1317, D232 3): `ordered(Row, { key, order, direction })`, its checks, its effective order and
// comparison, and the member in local contracts (its fingerprint node, refused in remote ones, carried over by evolve).

import { describe, expect, expectTypeOf, it } from "vitest";
import {
	bool,
	evolve,
	hostKind,
	type Implementation,
	int,
	local,
	method,
	nul,
	num,
	type OrderedRows,
	obj,
	oneOf,
	opt,
	ordered,
	remote,
	str,
} from "../../src/contracts/index.ts";
import { compareToEnd, contractData, currentMembers, endOf, keyOf, sameOrder } from "../../src/contracts/internal.ts";

const Row = obj({ id: str(), name: str(), hidden: bool(), rank: int(), weight: num(), kind: oneOf("a", "b") });
const Server = hostKind("server");

describe("the declaration", () => {
	it("appends the key fields not in the order, so the order is total, ascending by default", () => {
		expect(ordered(Row, { key: ["id"], order: ["hidden", "name"] }).data).toMatchObject({
			key: ["id"],
			order: ["hidden", "name", "id"],
			direction: "asc",
		});
		expect(ordered(Row, { key: ["id"] }).data.order).toEqual(["id"]);
		expect(ordered(Row, { key: ["kind", "id"], order: ["id"], direction: "desc" }).data).toMatchObject({
			order: ["id", "kind"],
			direction: "desc",
		});
	});

	it("refuses a row that is no obj(...), no key, unknown, optional, non-scalar and repeated fields, and a direction", () => {
		const Nested = obj({ id: str(), tags: obj({ a: str() }), note: opt(str()), mixed: oneOf("a", 1) });
		const refused = (make: () => unknown): string => {
			try {
				make();
				return "accepted";
			} catch (error) {
				return (error as Error).message;
			}
		};
		expect(refused(() => ordered(str() as never, { key: [] as never }))).toBe("ordered(row): the row is an obj(...)");
		expect(refused(() => ordered(Row, { key: [] }))).toBe("ordered(row, { key }): at least one key field");
		expect(refused(() => ordered(Row, { key: ["nope" as "id"] }))).toContain('"nope" is no required str()');
		expect(refused(() => ordered(Nested, { key: ["note"] }))).toContain('"note" is no required');
		expect(refused(() => ordered(Nested, { key: ["tags"] }))).toContain('"tags" is no required');
		// Literals of two types do not compare.
		expect(refused(() => ordered(Nested, { key: ["mixed"] }))).toContain('"mixed" is no required');
		expect(refused(() => ordered(Row, { key: ["id"], order: ["name", "name"] }))).toBe(
			'ordered(row, { order }): "name" is named twice',
		);
		expect(refused(() => ordered(Row, { key: ["id"], direction: "up" as "asc" }))).toBe(
			'ordered(row, { direction }): "asc" or "desc", not "up"',
		);
		expect(refused(() => ordered(Row, { key: "id" as never }))).toBe("ordered(row, { key }): a list of field names");
	});

	it("types its key and order fields by the row's", () => {
		// @ts-expect-error: not a field of the row
		expect(() => ordered(Row, { key: ["nope"] })).toThrow();
		expectTypeOf(ordered(Row, { key: ["id"] }).compare)
			.parameter(0)
			.toEqualTypeOf<{
				id: string;
				name: string;
				hidden: boolean;
				rank: number;
				weight: number;
				kind: "a" | "b";
			}>();
	});
});

describe("comparing", () => {
	const row = (id: string, name: string, hidden = false) => ({
		id,
		name,
		hidden,
		rank: 0,
		weight: 0,
		kind: "a" as const,
	});
	const Rows = ordered(Row, { key: ["id"], order: ["hidden", "name"] });

	it("compares by the effective order: strings by code unit, false before true, numbers by value", () => {
		expect(Rows.compare(row("1", "a"), row("2", "b"))).toBeLessThan(0);
		expect(Rows.compare(row("1", "b", true), row("2", "a"))).toBeGreaterThan(0);
		// One name: the key decides.
		expect(Rows.compare(row("2", "a"), row("1", "a"))).toBeGreaterThan(0);
		expect(Rows.compare(row("1", "a"), row("1", "a"))).toBe(0);
		// Code units: "Z" (0x5a) before "a" (0x61); a surrogate pair (0xd83d...) before U+FFFD.
		expect(Rows.compare(row("1", "Z"), row("2", "a"))).toBeLessThan(0);
		expect(Rows.compare(row("1", "\u{1f600}"), row("2", "\ufffd"))).toBeLessThan(0);
		const ByWeight = ordered(Row, { key: ["id"], order: ["weight", "rank"] });
		expect(ByWeight.compare({ ...row("1", "a"), weight: 2 }, { ...row("2", "a"), weight: 10 })).toBeLessThan(0);
	});

	it("turns the comparison around for a descending order", () => {
		const Down = ordered(Row, { key: ["id"], order: ["name"], direction: "desc" });
		expect(Down.compare(row("1", "a"), row("2", "b"))).toBeGreaterThan(0);
		expect(compareToEnd(Down.data, row("1", "a"), endOf(Down.data, row("2", "b")))).toBeGreaterThan(0);
	});

	it("makes an end of a row and compares rows with it", () => {
		const end = endOf(Rows.data, row("5", "m"));
		expect(end).toEqual([false, "m", "5"]);
		expect(compareToEnd(Rows.data, row("4", "m"), end)).toBeLessThan(0);
		expect(compareToEnd(Rows.data, row("5", "m"), end)).toBe(0);
		expect(compareToEnd(Rows.data, row("1", "a", true), end)).toBeGreaterThan(0);
	});

	it("keys a row by its key field, or its fields' JSON for a key of several", () => {
		expect(keyOf(Rows.data, row("7", "x"))).toBe("7");
		const Pair = ordered(Row, { key: ["kind", "id"] });
		expect(keyOf(Pair.data, row("7", "x"))).toBe('["a","7"]');
	});

	it("tells orders apart field by field and by direction", () => {
		const a = ordered(Row, { key: ["id"], order: ["name"] }).data;
		expect(sameOrder(a, ordered(Row, { key: ["id"], order: ["name"] }).data)).toBe(true);
		expect(sameOrder(a, ordered(Row, { key: ["id"], order: ["name"], direction: "desc" }).data)).toBe(false);
		expect(sameOrder(a, ordered(Row, { key: ["id"], order: ["rank"] }).data)).toBe(false);
	});
});

describe("in contracts", () => {
	const Rows = ordered(Row, { key: ["id"], order: ["name"] });

	it("is a member of a local contract, its own node in the fingerprint", () => {
		const Source = local("app.source", { version: 1, params: {}, members: { rows: Rows, touch: method() } });
		expect(currentMembers(Source).ordered.get("rows")).toBe(Rows.data);
		expect(currentMembers(Source).state.size).toBe(0);
		expect(contractData(Source).kinds.get("rows")).toBe("ordered");
		const Without = local("app.source", { version: 1, params: {}, members: { touch: method() } });
		expect(Source.fingerprint).not.toBe(Without.fingerprint);
		const Reversed = local("app.source", {
			version: 1,
			params: {},
			members: { rows: ordered(Row, { key: ["id"], order: ["name"], direction: "desc" }), touch: method() },
		});
		expect(Reversed.fingerprint).not.toBe(Source.fingerprint);
		// Declared again, it is the same contract.
		const Again = local("app.source", { version: 1, params: {}, members: { rows: Rows, touch: method() } });
		expect(Again.fingerprint).toBe(Source.fingerprint);
	});

	it("is implemented by an OrderedRows of its rows", () => {
		const Source = local("app.source", { version: 1, params: {}, members: { rows: Rows } });
		expectTypeOf<Implementation<typeof Source>["rows"]>().toEqualTypeOf<
			OrderedRows<{ id: string; name: string; hidden: boolean; rank: number; weight: number; kind: "a" | "b" }>
		>();
	});

	it("is refused in a remote contract's state and events", () => {
		const declare = (state: object, events: object) => () =>
			remote("app.r", { version: 1, params: {}, hostAddress: () => Server(), state, events } as never);
		expect(declare({ rows: Rows }, {})).toThrow("app.r.state.rows: ordered members are only in local contracts");
		expect(declare({}, { rows: Rows })).toThrow("app.r.events.rows: expected the schema of the event's values");
	});

	it("keeps one kind across the history: evolve carries it over unchanged and refuses another kind for its name", () => {
		const V1 = local("app.source", { version: 1, params: {}, members: { rows: Rows, touch: method() } });
		const V2 = evolve(V1, (e) => e.addMethod("drop", nul(), nul()));
		expect(currentMembers(V2).ordered.get("rows")).toBe(Rows.data);
		expect(() => evolve(V1, (e) => e.addState("rows", str()))).toThrow(
			"app.source v2.members.rows: already declared",
		);
		const V3 = evolve(V2, (e) => e.removeMethod("drop"));
		expect(() => evolve(V3, (e) => e.addMethod("rows", nul(), nul()))).toThrow("already declared");
	});
});
