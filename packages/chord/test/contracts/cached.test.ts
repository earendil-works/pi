// Tests of `cached` members (ERNDL-1354): `cachedFacts` snapshots each cache's row schema and needs one cache at
// least; `cached(facts)` is a member of a local contract only, its own node in the fingerprint, carried over by evolve,
// implemented and referenced as a cache of the facts' rows per name.

import { describe, expect, expectTypeOf, it } from "vitest";
import type { Implementation } from "../../src/contracts/contract.ts";
import {
	type CachedRowsOf,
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

const LinkRow = obj({ workspace: str(), thing: str(), sort: int() });
const Facts = cachedFacts({ links: LinkRow });

describe("cachedFacts", () => {
	it("snapshots each cache's row schema, by name", () => {
		expect([...Facts.data.keys()]).toEqual(["links"]);
		expect(Facts.data.get("links")!.normal).toMatchObject({ type: "object" });
	});

	it("refuses no caches, a non-object and a schema outside the vocabulary", () => {
		expect(() => cachedFacts({})).toThrow("at least one cache");
		expect(() => cachedFacts([] as never)).toThrow("expected an object of row schemas");
		expect(() => cachedFacts({ links: { type: "nope" } as never })).toThrow("cachedFacts.links");
		expect(() => cached({} as never)).toThrow("expected cachedFacts(...)");
	});
});

describe("in contracts", () => {
	it("is a member of a local contract, its own node in the fingerprint", () => {
		const Access = local("app.access", {
			version: 1,
			params: {},
			members: { facts: cached(Facts), touch: method() },
		});
		expect(currentMembers(Access).cached.get("facts")).toBe(Facts.data);
		expect(contractData(Access).kinds.get("facts")).toBe("cached");
		const Without = local("app.access", { version: 1, params: {}, members: { touch: method() } });
		expect(Access.fingerprint).not.toBe(Without.fingerprint);
		const Other = local("app.access", {
			version: 1,
			params: {},
			members: { facts: cached(cachedFacts({ links: obj({ workspace: str(), thing: str() }) })), touch: method() },
		});
		expect(Other.fingerprint).not.toBe(Access.fingerprint);
		const Again = local("app.access", { version: 1, params: {}, members: { facts: cached(Facts), touch: method() } });
		expect(Again.fingerprint).toBe(Access.fingerprint);
	});

	it("is implemented, and referenced, as a cache of the facts' rows per name", () => {
		const Access = local("app.access", { version: 1, params: {}, members: { facts: cached(Facts) } });
		expectTypeOf<Implementation<typeof Access>["facts"]>().toEqualTypeOf<{
			readonly links: CachedRowsOf<{ workspace: string; thing: string; sort: number }>;
		}>();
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
		const V1 = local("app.access", { version: 1, params: {}, members: { facts: cached(Facts), touch: method() } });
		const V2 = evolve(V1, (e) => e.addMethod("drop", nul(), nul()));
		expect(currentMembers(V2).cached.get("facts")).toBe(Facts.data);
		expect(() => evolve(V1, (e) => e.addState("facts", str()))).toThrow("already declared");
	});
});
