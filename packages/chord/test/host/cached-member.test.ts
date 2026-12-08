// Tests of `cached` members on a host (ERNDL-1354, design §11 "Cached tables"): the owner implements one with its
// own `self.cache` handles, checked against the facts' row schemas; a holder reads the owner's caches through a step
// check's `read` (the whole member or one cache; by key, a declared index or every row, ERNDL-1395), and nowhere
// else; the owner's restart moves every reader to its successor's caches; a read while the owner has no live instance
// refuses the commit `unavailable`; a mapped cache (ERNDL-1380) implements one with its records' schema only; a
// cache's `where` is the facts' (ERNDL-1390).

import { describe, expect, expectTypeOf, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import { bool, byEq, byPrefix, cached, cachedFacts, int, local, method, obj, str } from "../../src/contracts/index.ts";
import { ChordError } from "../../src/data/index.ts";
import { createHost, defineFacet, type FacetHost, type Reference, type StoreSelf } from "../../src/host/index.ts";
import { ChordObject } from "../../src/host/object.ts";
import type { CheckRead } from "../../src/store/cache-check.ts";
import type { ChordStore } from "../../src/store/store.ts";
import { defineTable } from "../../src/store/table.ts";
import { failLive, flushed, instancesOf, loaded, memoryStore, rejection } from "../support.ts";

const Grants = defineTable("grants", {
	version: 1,
	columns: { workspace: str(), person: str(), rank: int() },
	key: ["workspace", "person"],
	// A cache keeping one rank's grants loads by it (ERNDL-1390).
	indexes: { by_rank: ["rank"] },
});

const Notes = defineTable("notes", { version: 1, columns: { id: str(), workspace: str() }, key: ["id"] });

/** The objects attempts run in, collected weakly (`failLive`). */
const objects = instancesOf(ChordObject, "attempt");

/** The grants as other plugins read them: the schema of their rows, their key, the index readers may read. */
const grantsFact = {
	row: obj({ workspace: str(), person: str(), rank: int() }),
	key: ["workspace", "person"],
	indexes: { here: byEq("workspace") },
} as const;

/** The facts other plugins read: the grants. */
const AccessFacts = cachedFacts({ grants: grantsFact });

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

/** How often a board's factory ran: a reader's restart runs it again. */
let boardFactories = 0;

/** The read a board's check keeps, to use after its check (refused). */
let kept: (() => unknown) | undefined;

/** How `Board` reads the grants: the member whole, one cache, its declared index, or every row of it. */
type Reads = "whole" | "one" | "index" | "rows";

/**
 * Serves `Board`: `add` checks a grant through the access facts: the person's (the member read whole or one cache),
 * or anyone's in the workspace (through the declared index, or among every row).
 */
function serveBoard(h: FacetHost, by: Reads = "whole"): void {
	h.serve(Board, (_, self) => {
		boardFactories++;
		const notes = self.table(Notes);
		const access = self.get(Access, {});
		return {
			add: async ({ id, workspace, person }, ctx) => {
				await self.tx(async (tx) => {
					tx.check((reads) => {
						const grants = by === "one" ? reads(access.facts.grants) : reads(access.facts).grants;
						kept = () => reads(access.facts);
						const granted =
							by === "index"
								? grants.index("here").get(workspace).size > 0
								: by === "rows"
									? [...grants.rows()].some((grant) => grant.workspace === workspace)
									: grants.get({ workspace, person }) !== undefined;
						if (!granted) throw new NotGranted(`${person} in ${workspace}`);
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
async function started(store: ChordStore, by: Reads = "whole") {
	const { host, errors } = await loaded(
		(h) => {
			serveAccess(h);
			serveBoard(h, by);
		},
		{ store },
	);
	return { host, errors, access: await host.get(Access, {}, context), board: await host.get(Board, {}, context) };
}

describe("reads in a check", () => {
	for (const by of ["whole", "one"] as const) {
		it(`a holder's check reads the owner's cache (${by === "whole" ? "the member whole" : "one cache"})`, async () => {
			const { host, access, board } = await started(await memoryStore(), by);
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

	it("the owner's restart alone moves the reader once: the reader is not restarted, it reads the successor's cache", async () => {
		const board = (h: FacetHost) => serveBoard(h);
		const host = createHost({ store: await memoryStore(), onError: () => {} });
		const boardFacet = { name: "@test/board", facet: defineFacet(board) };
		await host.load([{ name: "@test/access", facet: defineFacet((h) => serveAccess(h)) }, boardFacet], context);
		const access = await host.get(Access, {}, context);
		const reader = await host.get(Board, {}, context);
		await access.grant({ workspace: "w1", person: "leo" }, context);
		await reader.add({ id: "n1", workspace: "w1", person: "leo" }, context);
		const boards = boardFactories;
		const report = await host.reload(
			[{ name: "@test/access", facet: defineFacet((h) => serveAccess(h)) }, boardFacet],
			context,
		);
		await flushed();
		expect(report.objects).toEqual([{ object: "app.access", kind: "restarted" }]);
		expect(boardFactories).toBe(boards);
		await access.revoke({ workspace: "w1", person: "leo" }, context);
		expect(await rejection(reader.add({ id: "n2", workspace: "w1", person: "leo" }, context))).toBeInstanceOf(
			NotGranted,
		);
		await access.grant({ workspace: "w1", person: "mia" }, context);
		await reader.add({ id: "n3", workspace: "w1", person: "mia" }, context);
		expect(boardFactories).toBe(boards);
		await host.close(context);
	});

	it("reads are typed by the facts: their key and declared indexes, nothing else", () => {
		const typed = (read: CheckRead, access: Reference<typeof Access>) => {
			const grants = read(access.facts).grants;
			expectTypeOf(grants.get({ workspace: "w", person: "p" })).toEqualTypeOf<
				{ workspace: string; person: string; rank: number } | undefined
			>();
			expectTypeOf(grants.index("here").get).parameters.toEqualTypeOf<[string]>();
			expectTypeOf(read(access.facts.grants).index("here").get).parameters.toEqualTypeOf<[string]>();
			expectTypeOf(grants.rows()).toEqualTypeOf<
				IterableIterator<{ workspace: string; person: string; rank: number }>
			>();
			// @ts-expect-error an index the facts don't declare
			grants.index("byRank");
			// @ts-expect-error a key the facts don't declare
			grants.get({ workspace: "w" });
		};
		void typed;
	});

	it("a reader reads a declared index of the owner's cache", async () => {
		const { host, access, board } = await started(await memoryStore(), "index");
		await access.grant({ workspace: "w1", person: "leo" }, context);
		await board.add({ id: "n1", workspace: "w1", person: "mia" }, context);
		expect(await rejection(board.add({ id: "n2", workspace: "w2", person: "leo" }, context))).toBeInstanceOf(
			NotGranted,
		);
		await host.close(context);
	});

	it("a reader reads every row of the owner's cache", async () => {
		const { host, access, board } = await started(await memoryStore(), "rows");
		await access.grant({ workspace: "w1", person: "leo" }, context);
		await board.add({ id: "n1", workspace: "w1", person: "mia" }, context);
		expect(await rejection(board.add({ id: "n2", workspace: "w2", person: "leo" }, context))).toBeInstanceOf(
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

	/** A contract whose facts declare the grants as `fact`, served with a cache of `spec`. */
	async function checked(fact: object, spec: object): Promise<string> {
		const Other = local("app.other", {
			version: 1,
			params: {},
			members: { facts: cached(cachedFacts({ grants: fact as typeof grantsFact })) },
		});
		const { host } = await loaded(
			(h) =>
				h.serve(Other, (_, self) => ({
					facts: { grants: self.cache(self.table(Grants), spec as never) } as never,
				})),
			{ store: await memoryStore() },
		);
		try {
			await host.get(Other, {}, context);
			return "live";
		} catch (error) {
			return (error as ChordError).message;
		} finally {
			await host.close(context);
		}
	}

	const spec = { indexes: { here: byEq("workspace"), pair: byEq("workspace", "person") } };

	it("refuses a cache whose rows, key or declared forms are not the facts'", async () => {
		const rows = { ...grantsFact, row: obj({ workspace: str(), person: str(), rank: bool() }) };
		expect(await checked(rows, spec)).toContain("the facts declare");
		expect(await checked({ ...grantsFact, key: ["person", "workspace"] }, spec)).toContain(
			"the cache's key is workspace, person, the facts declare person, workspace",
		);
		expect(await checked({ ...grantsFact, indexes: { there: byEq("workspace") } }, spec)).toContain(
			'the cache has no index "there" the facts declare',
		);
		const filtered = { ...grantsFact, indexes: { here: byEq("workspace", { where: { rank: 1 } }) } };
		expect(await checked(filtered, spec)).toContain('index "here" is');
		const ordered = { ...grantsFact, ordered: { byRank: { by: byEq("workspace"), order: ["rank"] } } };
		expect(await checked(ordered, spec)).toContain('the cache has no ordered index "byRank"');
		expect(await checked({ ...grantsFact, indexes: { here: byPrefix("workspace") } }, spec)).toContain(
			'index "here" is',
		);
	});

	it("takes a cache whose where is the facts'; one holding other rows than the facts declare is refused", async () => {
		const ranked = { ...spec, where: { rank: 1 } };
		expect(await checked({ ...grantsFact, where: { rank: 1 } }, ranked)).toBe("live");
		expect(await checked(grantsFact, ranked)).toContain(
			'the cache holds the rows where [["rank",1]], the facts declare []',
		);
		expect(await checked({ ...grantsFact, where: { rank: 1 } }, spec)).toContain(
			'the cache holds the rows where [], the facts declare [["rank",1]]',
		);
		expect(await checked({ ...grantsFact, where: { rank: 2 } }, ranked)).toContain('the facts declare [["rank",2]]');
	});

	it("takes a mapped cache with its records' schema; one without is refused, saying why", async () => {
		const map = ({ workspace, person }: { readonly workspace: string; readonly person: string }) => ({
			workspace,
			person,
			rank: 1,
		});
		const schema = obj({ workspace: str(), person: str(), rank: int() });
		expect(await checked(grantsFact, { ...spec, map, schema })).toBe("live");
		expect(await checked(grantsFact, { ...spec, map })).toContain(
			"the cache maps its rows to records without a schema: give its map a schema",
		);
	});

	it("takes a cache with indexes of its own beyond the facts'", async () => {
		expect(await checked(grantsFact, spec)).toBe("live");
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
