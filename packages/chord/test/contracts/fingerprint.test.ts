import { describe, expect, it } from "vitest";
import { contractData } from "../../src/contracts/contract.ts";
import {
	arr,
	bool,
	event,
	evolve,
	hostKind,
	int,
	listOf,
	local,
	method,
	obj,
	opt,
	remote,
	type Schema,
	schemaFingerprint,
	str,
	union,
	whileFollowed,
} from "../../src/contracts/index.ts";
import { NORMAL_FORM_VERSION } from "../../src/contracts/internal.ts";
import type { Params } from "../../src/contracts/params.ts";
import { defineDocument } from "../../src/documents/index.ts";
import { tickLabel } from "../support.ts";

const Server = hostKind("server");

/** Fingerprint of a remote contract with state `s` and params `params`. */
function fingerprintOf(state: Schema, params: Params = {}): string {
	return remote("n", { version: 1, params, hostAddress: () => Server(), state: { s: state } }).fingerprint;
}

describe("fingerprints", () => {
	it("pin the normal form: a fixed contract has a fixed hash", () => {
		expect(NORMAL_FORM_VERSION).toBe(2);
		const Notes = remote("notes", {
			version: 1,
			params: { session: str() },
			hostAddress: () => Server(),
			state: { notes: obj({ text: str() }) },
			methods: { add: method(obj({ text: str() }), str()) },
			ticks: { write: { label: tickLabel("write"), gives: ["add"] }, export: {} },
		});
		expect(Notes.fingerprint).toBe("f2d085a89b25c899");
	});

	it("of an older version, read after later versions were declared, are the ones the version has declared alone", () => {
		const base = { version: 1, params: {}, hostAddress: () => Server(), state: { s: obj({ a: str() }) } } as const;
		const History = evolve(remote("h", base), (e) => e.addState("t", int()));
		const [first, second] = contractData(History).versions;
		expect(first!.fingerprint).toBe(remote("h", base).fingerprint);
		expect(second!.fingerprint).toBe(History.fingerprint);
		expect(second!.fingerprint).not.toBe(first!.fingerprint);
	});

	it("are stable across key order and annotations", () => {
		const plain = {
			type: "object",
			properties: { a: { type: "string" }, b: { type: "integer" } },
			required: ["a", "b"],
		};
		const reordered = {
			required: ["b", "a"],
			title: "T",
			properties: {
				b: { type: "integer", description: "d" },
				a: { $comment: "c", type: "string", examples: ["x"] },
			},
			type: "object",
			deprecated: true,
		};
		expect(fingerprintOf(reordered)).toBe(fingerprintOf(plain));
	});

	it.each([
		["defaults", str(), str({ default: "x" })],
		["bounds", str(), str({ max: 3 })],
		["formats", str(), { type: "string", format: "email" }],
		["union order", union([str(), int()]), union([int(), str()])],
		["additionalProperties", { type: "object", properties: {} }, obj({})],
		["readOnly", str(), { type: "string", readOnly: true }],
	])("are sensitive to %s", (_case, a, b) => {
		expect(fingerprintOf(a)).not.toBe(fingerprintOf(b));
	});

	it("are sensitive to params order", () => {
		expect(fingerprintOf(str(), { a: str(), b: int() })).not.toBe(fingerprintOf(str(), { b: int(), a: str() }));
	});

	it("give the same v1 from a separate declaration, and evolve keeps v1's", () => {
		const declare = () => remote("n", { version: 1, params: {}, hostAddress: () => Server(), state: { s: str() } });
		const v1 = declare();
		const v2 = evolve(v1, (e) => e.state("s", int()));
		expect(declare().fingerprint).toBe(v1.fingerprint);
		expect(v2.fingerprint).not.toBe(v1.fingerprint);
		expect(evolve(declare(), (e) => e.state("s", int())).fingerprint).toBe(v2.fingerprint);
	});

	it("differ between local and remote", () => {
		const asRemote = remote("n", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { s: str() },
		});
		const asLocal = local("n", { version: 1, params: {}, members: { s: str() } });
		expect(asLocal.fingerprint).not.toBe(asRemote.fingerprint);
	});

	it("do not depend on the name or version", () => {
		const a = remote("a", { version: 1, params: {}, hostAddress: () => Server() });
		const b = remote("b", { version: 7, params: {}, hostAddress: () => Server() });
		expect(a.fingerprint).toBe(b.fingerprint);
	});
});

describe("schemaFingerprint", () => {
	it("gives a schema built anew with the same shape the same fingerprint, a changed shape another", () => {
		const summary = () => obj({ turns: int(), title: str({ max: 80 }) });
		expect(schemaFingerprint(summary(), "s")).toBe(schemaFingerprint(summary(), "s"));
		expect(schemaFingerprint(obj({ turns: int(), title: str() }), "s")).not.toBe(schemaFingerprint(summary(), "s"));
		expect(schemaFingerprint(obj({ turns: int(), words: str({ max: 80 }) }), "s")).not.toBe(
			schemaFingerprint(summary(), "s"),
		);
	});

	it("is a document's fingerprint", () => {
		const schema = obj({ turns: int(), title: opt(str()) });
		const Notes = defineDocument("notes", { schema, version: 1, initial: () => ({ turns: 0 }) });
		expect(schemaFingerprint(schema, "notes")).toBe(Notes.fingerprint);
	});

	it("tells an optional field from a required one", () => {
		expect(schemaFingerprint(obj({ turns: opt(int()) }), "s")).not.toBe(
			schemaFingerprint(obj({ turns: int() }), "s"),
		);
	});

	it("throws for a schema outside the vocabulary, naming it", () => {
		expect(() =>
			schemaFingerprint({ type: "object", if: { type: "string" } } as unknown as Schema, "test.chat"),
		).toThrow(/test\.chat/);
	});
});

describe("fingerprints of event members", () => {
	it("keep a contract without events at its fingerprint; an event member changes it, under its own kind", () => {
		const plain = remote("n", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { s: int() },
		});
		const empty = remote("n", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { s: int() },
			events: {},
		});
		const withEvent = remote("n", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { s: int() },
			events: { e: int() },
		});
		const asState = remote("n", {
			version: 1,
			params: {},
			hostAddress: () => Server(),
			state: { s: int(), e: int() },
		});
		expect(empty.fingerprint).toBe(plain.fingerprint);
		expect(new Set([plain.fingerprint, withEvent.fingerprint, asState.fingerprint]).size).toBe(3);
		const store = local("n", { version: 1, params: {}, members: { e: event(int()) } });
		expect(store.fingerprint).not.toBe(local("n", { version: 1, params: {}, members: { e: int() } }).fingerprint);
	});
});

describe("fingerprints of followed members (ERNDL-1242)", () => {
	it("keep a contract without followed members at its fingerprint; a followed member's node says so", () => {
		// Each a fresh literal: the declaration's types check them one by one.
		const declared = (s: object, ticks: object = {}) =>
			(remote as (name: string, declaration: object) => { fingerprint: string })("n", {
				version: 1,
				params: {},
				hostAddress: () => Server(),
				state: s,
				ticks,
			}).fingerprint;
		const rows = obj({ rows: union([int()]) });
		const plain = declared({ s: rows });
		expect(declared({ s: whileFollowed(rows) })).not.toBe(plain);
		const given = { reader: { gives: ["s"] } };
		expect(declared({ s: whileFollowed(rows) }, given)).not.toBe(declared({ s: rows }, given));
		// `listOf(Row)` is `whileFollowed` over `{ rows, moreAfter }`: the same node.
		const shape = obj({ rows: arr(str()), moreAfter: bool() });
		expect(declared({ s: listOf(str()) })).toBe(declared({ s: whileFollowed(shape) }));
		expect(declared({ s: listOf(str()) })).not.toBe(declared({ s: shape }));
		const store = (s: object) => local("n", { version: 1, params: {}, members: s as never }).fingerprint;
		expect(store({ s: whileFollowed(int()) })).not.toBe(store({ s: int() }));
	});

	it("give an evolve edit that marks a member followed its own version's fingerprint, the older one unchanged", () => {
		const V1 = remote("n", { version: 1, params: {}, hostAddress: () => Server(), state: { list: arr(str()) } });
		const V2 = evolve(V1, (e) => e.state("list", whileFollowed(arr(str()))));
		const V3 = evolve(V2, (e) => e.state("list", arr(str())));
		expect(V2.fingerprint).not.toBe(V1.fingerprint);
		// Back to plain: the normal form of v1 again.
		expect(V3.fingerprint).toBe(V1.fingerprint);
	});
});
