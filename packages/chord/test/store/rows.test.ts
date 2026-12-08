// Rows (slice 6a §5, §9): `put` rows and keys checked and encoded, stored rows decoded.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, hostKind, int, num, obj, opt, str } from "../../src/contracts/index.ts";
import { host } from "../../src/store/host-column.ts";
import { json } from "../../src/store/json-column.ts";
import { defineTable } from "../../src/store/table.ts";

const T = defineTable("t", {
	version: 3,
	columns: {
		id: str(),
		n: int({ default: 7 }),
		x: num(),
		b: bool(),
		note: opt(str()),
		meta: json(obj({ a: int() }), { version: 2 }),
	},
	key: ["id"],
});
const args = expect.objectContaining({ code: "invalid", reason: "args" });

describe("put rows", () => {
	it("encodes a row in physical order, defaults filled, booleans as 0 and 1, json serialized with its version", () => {
		const encoded = T.rows.put({ id: "a", x: 1.5, b: true, meta: { a: 1 } }, 3);
		expect(encoded.params).toEqual(["a", 7, 1.5, 1, null, '{"a":1}', 2, 3]);
		expect(encoded.row).toEqual({ id: "a", n: 7, x: 1.5, b: true, meta: { a: 1 } });
		expect(encoded.columns).toEqual({ meta: 2 });
		expect(encoded.id).toBe(T.rows.key({ id: "a" }, "get").id);
	});

	it("is a closed check: missing and unknown columns, wrong types, unsafe integers, non-finite numbers, NUL", () => {
		const row = { id: "a", x: 1, b: false, meta: {} };
		expect(() => T.rows.put({ ...row, id: undefined }, 3)).toThrow(args);
		expect(() => T.rows.put({ ...row, extra: 1 }, 3)).toThrow('unknown column "extra"');
		expect(() => T.rows.put({ ...row, n: 2 ** 53 }, 3)).toThrow(args);
		expect(() => T.rows.put({ ...row, n: 1.5 }, 3)).toThrow(args);
		expect(() => T.rows.put({ ...row, x: Number.POSITIVE_INFINITY }, 3)).toThrow(args);
		expect(() => T.rows.put({ ...row, b: 1 }, 3)).toThrow(args);
		expect(() => T.rows.put({ ...row, id: "a\0" }, 3)).toThrow("NUL");
		expect(() => T.rows.put({ ...row, note: null }, 3)).toThrow(args);
		expect(() => T.rows.put([], 3)).toThrow("expected an object");
	});

	it("serializes json cells at staging: a cycle or a BigInt fails there (rule 8)", () => {
		const cycle: { self?: unknown } = {};
		cycle.self = cycle;
		expect(() => T.rows.put({ id: "a", x: 1, b: false, meta: cycle }, 3)).toThrow(args);
		expect(() => T.rows.put({ id: "a", x: 1, b: false, meta: { a: 1n } }, 3)).toThrow(args);
	});

	it("reads a row's own fields only: an absent column named like an Object.prototype member is absent", () => {
		const Vehicles = defineTable("vehicles", {
			version: 1,
			columns: { id: str(), constructor: opt(str()), toString: str({ default: "plain" }) },
			key: ["id"],
		});
		const encoded = Vehicles.rows.put({ id: "a" }, 1);
		expect(encoded.params).toEqual(["a", null, "plain", 1]);
		expect(encoded.row).toEqual({ id: "a", toString: "plain" });
		expect(Vehicles.rows.put({ id: "b", constructor: "Ford" }, 1).row).toEqual({
			id: "b",
			constructor: "Ford",
			toString: "plain",
		});
	});

	it("replaces lone surrogates in text", () => {
		expect(T.rows.put({ id: "a\uD800", x: 1, b: false, meta: {} }, 3).row.id).toBe("a\uFFFD");
	});
});

describe("keys", () => {
	it("takes exactly the key columns", () => {
		expect(T.rows.key({ id: "a" }, "get").params).toEqual(["a"]);
		expect(() => T.rows.key({}, "get")).toThrow("is missing");
		expect(() => T.rows.key({ id: "a", n: 1 }, "get")).toThrow('unknown column "n"');
		expect(() => T.rows.key({ id: 1 }, "get")).toThrow(args);
	});
});

describe("decoding", () => {
	it("reads booleans, leaves NULL opt columns absent and parses json cells", () => {
		const row = T.rows.decode({ id: "a", n: 1, x: 2, b: 0, note: null, meta: '{"a":1}', meta$v: 2 }, context);
		expect(row).toEqual({ id: "a", n: 1, x: 2, b: false, meta: { a: 1 } });
	});

	it("refuses a json cell of a newer version", () => {
		expect(() => T.rows.decode({ id: "a", n: 1, x: 2, b: 0, note: null, meta: "{}", meta$v: 3 }, context)).toThrow(
			"newer than 2",
		);
	});
});

describe("host(...) cells", () => {
	const Session = hostKind("session", { id: str() });
	const Pins = defineTable("pins", { version: 1, columns: { id: str(), session: host(Session) }, key: ["id"] });

	it("are put and keyed as their address's key, decoded into the address", () => {
		const encoded = Pins.rows.put({ id: "p", session: Session({ id: "S1" }) }, 1);
		expect(encoded.params).toEqual(["p", "session|S1", 1]);
		expect(encoded.row).toEqual({ id: "p", session: "session|S1" });
		expect(Pins.rows.decode({ id: "p", session: "session|S1" }, context)).toEqual({
			id: "p",
			session: Session({ id: "S1" }),
		});
		expect(() => Pins.rows.put({ id: "p", session: "session|S1" }, 1)).toThrow("expected an address of session");
	});

	it("turn between the stored key and the address (`stored`, `addressed`); rows without a host column stay", () => {
		const read = { id: "p", session: Session({ id: "S1" }) };
		expect(Pins.rows.stored(read)).toEqual({ id: "p", session: "session|S1" });
		expect(Pins.rows.addressed(Pins.rows.stored(read))).toEqual(read);
		const row = { id: "a", x: 1 };
		expect(T.rows.stored(row)).toBe(row);
		expect(T.rows.addressed(row)).toBe(row);
	});
});
