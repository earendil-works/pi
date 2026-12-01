// Tests of `cached` members on a host (ERNDL-1354, design §11 "Cached tables"): the owner implements one with its
// own `self.cache` handles, checked against the facts' row schemas; a holder reads the owner's caches through a step
// check's `read` (the whole member or one cache), and nowhere else; the owner's restart moves every reader to its
// successor's caches; a read while the owner has no live instance refuses the commit `unavailable`.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, cached, cachedFacts, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { defineFacet, type FacetHost, type StoreSelf } from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import { byEq } from "../../src/store/cache-index.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { failLive, flushed, instancesOf, loaded, memoryStore, rejection } from "../support.ts";

const Grants = defineTable("grants", {
	version: 1,
	columns: { workspace: str(), person: str(), rank: int() },
	key: ["workspace", "person"],
});

const Notes = defineTable("notes", { version: 1, columns: { id: str(), workspace: str() }, key: ["id"] });

/** The objects attempts run in, collected weakly (`failLive`). */
const objects = instancesOf(ChordObject, "attempt");

/** The facts other plugins read: the grants, by the schema of their rows. */
const AccessFacts = cachedFacts({ grants: obj({ workspace: str(), person: str(), rank: int() }) });

const Access = local("app.access", {
	version: 1,
	params: {},
	members: {
		facts: cached(AccessFacts),
		grant: method(obj({ workspace: str(), person: str() })),
		revoke: method(obj({ workspace: str(), person: str() })),
	},
});

/** Notes, written only by a person granted in their workspace: a check over the access facts. */
const Board = local("app.board", {
	version: 1,
	params: {},
	members: { add: method(obj({ id: str(), workspace: str(), person: str() })), kept: method(str(), str()) },
});

/** Serves `Access` with its grants cached; `implement` builds its `facts` member from the cache. */
function serveAccess(
	h: FacetHost,
	implement: (grants: unknown, self: StoreSelf) => unknown = (grants) => ({ grants }),
): void {
	h.serve(Access, (_, self) => {
		const grants = self.table(Grants);
		const cache = self.cache(grants, { indexes: { here: byEq("workspace") } });
		return {
			facts: implement(cache, self) as never,
			grant: async ({ workspace, person }, ctx) => {
				await self.tx(async (tx) => tx.put(grants, { workspace, person, rank: 1 }), ctx);
				return null;
			},
			revoke: async (key, ctx) => {
				await self.tx(async (tx) => tx.delete(grants, key), ctx);
				return null;
			},
		};
	});
}

/** A refusal of the board's check. */
class NotGranted extends Error {}

/** The read a board's check keeps, to use after its check (refused). */
let kept: (() => unknown) | undefined;

/** Serves `Board`: `add` checks the person's grant through the access facts, read whole or one cache. */
function serveBoard(h: FacetHost, whole = true): void {
	h.serve(Board, (_, self) => {
		const notes = self.table(Notes);
		const access = self.get(Access, {});
		return {
			add: async ({ id, workspace, person }, ctx) => {
				await self.tx(async (tx) => {
					tx.check((read) => {
						const grants = whole ? read(access.facts).grants : read(access.facts.grants);
						kept = () => read(access.facts);
						if (grants.get({ workspace, person }) === undefined)
							throw new NotGranted(`${person} in ${workspace}`);
					});
					tx.put(notes, { id, workspace });
				}, ctx);
				return null;
			},
			kept: async (id, ctx) => ((await notes.get({ id }, ctx)) === undefined ? "absent" : "kept"),
		};
	});
}

/** A host on `store` serving both, and references to both. */
async function started(store: ChordStore, whole = true) {
	const { host, errors } = await loaded(
		(h) => {
			serveAccess(h);
			serveBoard(h, whole);
		},
		{ store },
	);
	return { host, errors, access: await host.get(Access, {}, context), board: await host.get(Board, {}, context) };
}

describe("reads in a check", () => {
	for (const whole of [true, false]) {
		it(`a holder's check reads the owner's cache (${whole ? "the member whole" : "one cache"})`, async () => {
			const { host, access, board } = await started(await memoryStore(), whole);
			await access.grant({ workspace: "w1", person: "leo" }, context);
			await board.add({ id: "n1", workspace: "w1", person: "leo" }, context);
			expect(await rejection(board.add({ id: "n2", workspace: "w1", person: "mia" }, context))).toBeInstanceOf(
				NotGranted,
			);
			expect(await board.kept("n1", context)).toBe("kept");
			expect(await board.kept("n2", context)).toBe("absent");
			await host.close(context);
		});
	}

	it("is the only way to read: the read handle has nothing to read, a kept read is refused", async () => {
		const { host, access, board } = await started(await memoryStore());
		await access.grant({ workspace: "w1", person: "leo" }, context);
		await board.add({ id: "n1", workspace: "w1", person: "leo" }, context);
		expect((access.facts.grants as { get?: unknown }).get).toBeUndefined();
		expect(() => kept!()).toThrow(/after its check/);
		await host.close(context);
	});

	it("the owner's restart moves the reader to its successor's cache", async () => {
		const store = await memoryStore();
		const { host, access, board } = await started(store);
		await access.grant({ workspace: "w1", person: "leo" }, context);
		const facets = [
			{
				name: "@test/app",
				facet: defineFacet((h) => {
					serveAccess(h);
					serveBoard(h);
				}),
			},
		];
		await host.reload(facets, context);
		await flushed();
		await access.grant({ workspace: "w1", person: "mia" }, context);
		await board.add({ id: "n1", workspace: "w1", person: "mia" }, context);
		await access.revoke({ workspace: "w1", person: "leo" }, context);
		expect(await rejection(board.add({ id: "n2", workspace: "w1", person: "leo" }, context))).toBeInstanceOf(
			NotGranted,
		);
		await host.close(context);
	});

	it("a read while the owner has no live instance refuses the commit unavailable", async () => {
		let owner: StoreSelf | undefined;
		const { host } = await loaded(
			(h) => {
				serveAccess(h, (grants, self) => {
					owner = self;
					return { grants };
				});
				serveBoard(h);
			},
			{ store: await memoryStore() },
		);
		const board = await host.get(Board, {}, context);
		failLive(objects, owner!, new ChordError({ code: "unavailable", message: "boom" }));
		const refused = (await rejection(board.add({ id: "n1", workspace: "w1", person: "leo" }, context))) as ChordError;
		expect(refused).toMatchObject({ code: "unavailable" });
		expect(refused.message).toContain('cached "facts" has no live instance');
		await host.close(context);
	});
});

describe("the member check", () => {
	const refusals: [string, (grants: unknown, self: StoreSelf) => unknown, string][] = [
		["a cache missing", () => ({}), "a cache is what this factory's self.cache returned"],
		["a name the facts lack", (grants) => ({ grants, other: grants }), "other: not a cache of the member's facts"],
		[
			"something else",
			() => ({ grants: { get: () => undefined } }),
			"a cache is what this factory's self.cache returned",
		],
		["no object", () => undefined, "an object of this factory's self.cache handles"],
	];

	for (const [what, implement, message] of refusals) {
		it(`refuses ${what}`, async () => {
			const { host } = await loaded((h) => serveAccess(h, implement), { store: await memoryStore() });
			expect(((await rejection(host.get(Access, {}, context))) as ChordError).message).toContain(message);
			await host.close(context);
		});
	}

	it("refuses a cache whose rows are not the facts' rows", async () => {
		const Other = local("app.other", {
			version: 1,
			params: {},
			members: { facts: cached(cachedFacts({ grants: obj({ workspace: str(), person: str(), rank: bool() }) })) },
		});
		const { host } = await loaded(
			(h) => h.serve(Other, (_, self) => ({ facts: { grants: self.cache(self.table(Grants), {}) } as never })),
			{ store: await memoryStore() },
		);
		expect(((await rejection(host.get(Other, {}, context))) as ChordError).message).toContain("the facts declare");
		await host.close(context);
	});

	it("refuses a reference's read handle re-exposed", async () => {
		const Facade = local("app.facade", { version: 1, params: {}, members: { facts: cached(AccessFacts) } });
		const { host } = await loaded(
			(h) => {
				serveAccess(h);
				h.serve(Facade, (_, self) => ({ facts: self.get(Access, {}).facts }));
			},
			{ store: await memoryStore() },
		);
		expect(((await rejection(host.get(Facade, {}, context))) as ChordError).message).toContain(
			"not a reference's read handle",
		);
		await host.close(context);
	});
});
