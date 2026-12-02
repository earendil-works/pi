// Tests of `cached` members (ERNDL-1354): `cachedFacts` declares each cache's row schema, key, the rows it holds (a
// `where`, ERNDL-1390) and the index forms readers may read, checked against the row's fields and needing one cache
// at least; `cached(facts)` is a member of a local contract only, its own node in the fingerprint (rows, key, where and
// forms: an index renamed or changed is another contract), carried over by evolve, implemented and referenced as a
// cache per name.

import { describe, expect, expectTypeOf, it } from "vitest";
import type { Implementation } from "../../src/contracts/contract.ts";
import {
	bool,
	byEq,
	byPrefix,
	type CachedFact,
	cached,
	cachedFacts,
	evolve,
	int,
	local,
	method,
	nul,
	obj,
	remote,
	str,
} from "../../src/contracts/index.ts";
import { contractData, currentMembers } from "../../src/contracts/internal.ts";
import { Server } from "../support.ts";

const LinkRow = obj({ workspace: str(), thing: str(), path: str(), sort: int(), shown: bool() });
const links = {
	row: LinkRow,
	key: ["workspace", "thing"],
	indexes: { here: byEq("workspace"), under: byPrefix("path", { eq: ["shown"] }) },
	ordered: { inOrder: { by: byEq("workspace"), order: ["sort"] } },
} as const;
const Facts = cachedFacts({ links });

/** A local contract with `facts` as its cached member. */
const accessOf = (facts: ReturnType<typeof cachedFacts>) =>
	local("app.access", { version: 1, params: {}, members: { facts: cached(facts), touch: method() } });

describe("cachedFacts", () => {
	it("keeps each cache's row snapshot, key and forms in normal form, by name", () => {
		const fact = Facts.data.get("links")!;
		expect(fact.row.normal).toMatchObject({ type: "object" });
		expect(fact.key).toEqual(["workspace", "thing"]);
		expect(fact.indexes.get("here")).toEqual({ eq: ["workspace"], where: [] });
		expect(fact.indexes.get("under")).toEqual({ prefix: "path", eq: ["shown"], where: [] });
		expect(fact.ordered.get("inOrder")).toEqual({
			by: { eq: ["workspace"], where: [] },
			order: ["sort"],
			direction: "asc",
		});
	});

	const refusals: [string, unknown, string][] = [
		["no caches", {}, "at least one cache"],
		["a non-object", [], "expected an object of caches by name"],
		["a row outside the vocabulary", { links: { ...links, row: { type: "nope" } } }, "cachedFacts.links.row"],
		["a row that is no object", { links: { ...links, row: str() } }, "expected an obj(...)"],
		["no key", { links: { ...links, key: [] } }, "cachedFacts.links.key: at least one field"],
		["a key field the row lacks", { links: { ...links, key: ["nope"] } }, '"nope" is no required field'],
		["an index over a field the row lacks", { links: { ...links, indexes: { x: byEq("nope") } } }, "indexes.x"],
		["a prefix over a non-text field", { links: { ...links, indexes: { x: byPrefix("sort") } } }, "is not of string"],
		[
			"a function as an index",
			{ links: { ...links, indexes: { x: () => 1 } } },
			"expected byEq(...) or byPrefix(...)",
		],
		["a where that is no object", { links: { ...links, where: ["shown"] } }, "links.where: expected an object"],
		["an empty where", { links: { ...links, where: {} } }, "links.where: at least one column"],
		["a where of no scalar", { links: { ...links, where: { shown: [true] } } }, '"shown" holds no string'],
		["a where of a fraction", { links: { ...links, where: { sort: 0.5 } } }, '"sort" holds no string'],
		[
			"an ordered order the row lacks",
			{ links: { ...links, ordered: { x: { by: byEq("workspace"), order: ["n"] } } } },
			"ordered.x.order",
		],
	];

	for (const [what, facts, message] of refusals) {
		it(`refuses ${what}`, () => {
			expect(() => cachedFacts(facts as never)).toThrow(message);
		});
	}

	it("refuses a non-facts member", () => {
		expect(() => cached({} as never)).toThrow("expected cachedFacts(...)");
	});
});

describe("in contracts", () => {
	it("is a member of a local contract, its own node in the fingerprint: rows, key and forms", () => {
		const Access = accessOf(Facts);
		expect(currentMembers(Access).cached.get("facts")).toBe(Facts.data);
		expect(contractData(Access).kinds.get("facts")).toBe("cached");
		const Without = local("app.access", { version: 1, params: {}, members: { touch: method() } });
		expect(Access.fingerprint).not.toBe(Without.fingerprint);
		const renamed = accessOf(cachedFacts({ links: { ...links, indexes: { there: byEq("workspace") } } }));
		expect(renamed.fingerprint).not.toBe(Access.fingerprint);
		const filtered = cachedFacts({
			links: { ...links, indexes: { ...links.indexes, here: byEq("workspace", { where: { shown: true } }) } },
		});
		expect(accessOf(filtered).fingerprint).not.toBe(Access.fingerprint);
		expect(accessOf(cachedFacts({ links: { ...links, key: ["thing", "workspace"] } })).fingerprint).not.toBe(
			Access.fingerprint,
		);
		expect(accessOf(cachedFacts({ links })).fingerprint).toBe(Access.fingerprint);
		// The rows the cache holds (ERNDL-1390): a where is another contract; none keeps the fingerprint it had.
		const archived = cachedFacts({ links: { ...links, where: { archivedAt: 0 } } });
		expect(archived.data.get("links")!.where).toEqual([["archivedAt", 0]]);
		expect(accessOf(archived).fingerprint).not.toBe(Access.fingerprint);
		expect(Facts.data.get("links")!.where).toEqual([]);
		expect(Facts.data.get("links")!.normal).not.toHaveProperty("where");
	});

	it("is implemented, and referenced, as a cache per name", () => {
		const Access = local("app.access", { version: 1, params: {}, members: { facts: cached(Facts) } });
		expectTypeOf<Implementation<typeof Access>["facts"]>().toEqualTypeOf<{
			readonly links: CachedFact<typeof links>;
		}>();
	});

	it("types its declaration: forms over the row's fields, a prefix over a text field", () => {
		// @ts-expect-error a field the row lacks
		void (() => cachedFacts({ links: { row: LinkRow, key: ["nope"] } }));
		// @ts-expect-error a prefix over an integer field
		void (() => cachedFacts({ links: { row: LinkRow, key: ["thing"], indexes: { x: byPrefix("sort") } } }));
	});

	it("types an ordered index's direction, as the runtime takes it", () => {
		const facts = cachedFacts({
			links: { ...links, ordered: { newest: { by: byEq("workspace"), order: ["sort"], direction: "desc" } } },
		});
		expect(facts.data.get("links")!.ordered.get("newest")).toMatchObject({ direction: "desc" });
		const up = { by: byEq("workspace"), order: ["sort"], direction: "up" } as const;
		// @ts-expect-error a direction is "asc" or "desc"
		void (() => cachedFacts({ links: { ...links, ordered: { up } } }));
	});

	it("is refused in a remote contract's state and events", () => {
		const declare = (state: object, events: object) => () =>
			remote("app.r", { version: 1, params: {}, hostAddress: () => Server(), state, events } as never);
		expect(declare({ facts: cached(Facts) }, {})).toThrow(
			"app.r.state.facts: cached members are only in local contracts",
		);
		expect(declare({}, { facts: cached(Facts) })).toThrow(
			"app.r.events.facts: expected the schema of the event's values",
		);
	});

	it("keeps one kind across the history: evolve carries it over unchanged", () => {
		const V1 = accessOf(Facts);
		const V2 = evolve(V1, (e) => e.addMethod("drop", nul(), nul()));
		expect(currentMembers(V2).cached.get("facts")).toBe(Facts.data);
		expect(() => evolve(V1, (e) => e.addState("facts", str()))).toThrow("already declared");
	});
});
