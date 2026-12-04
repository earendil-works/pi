// Tests of step checks (ERNDL-1354, design §6, §10 "Cached tables"): a check runs in the commit step before its
// transaction's writes, against the caches as adopted plus its group's earlier steps (every row too, ERNDL-1395); any
// throw refuses the commit with that error (nothing written, nothing adopted); a revocation committed before the
// check's step is seen, with no queue of the plugin's own; `read` and the views it gave are refused once the check
// returned; a mapped cache (ERNDL-1380) is read through the overlay as its records.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { Tx } from "../../src/documents/transaction.ts";
import type { CachedRead } from "../../src/store/cache.ts";
import type { CheckRead } from "../../src/store/cache-check.ts";
import type { CachedRow } from "../../src/store/cache-index.ts";
import { holdNextCommit, rejection } from "../support.ts";
import { cacheWorld, commit, link, MAPPED, SPEC } from "./cache-world.ts";

/** A refusal of a check: the error the commit rejects with. */
class Refused extends Error {}

describe("a check in the commit step", () => {
	it("a throw refuses the commit with that error: nothing written, nothing adopted", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/")]);
		const refused = new Refused("no");
		const outcome = commit(world, {
			check: () => {
				throw refused;
			},
			write: (tx) => tx.put(link("w1", "b", "pi/b/")),
		});
		await expect(outcome).rejects.toBe(refused);
		expect(world.cache.size).toBe(1);
		const stored = await world.handle.get({ workspace: "w1", thing: "b" }, context);
		expect(stored).toBeUndefined();
	});

	it("runs before its own writes: it reads the caches as the commit found them", async () => {
		const world = await cacheWorld();
		let seen: CachedRow | undefined | "unread" = "unread";
		await commit(world, {
			check: (read) => {
				seen = read(world.cache).get({ workspace: "w1", thing: "a" });
			},
			write: (tx) => tx.put(link("w1", "a", "pi/a/")),
		});
		expect(seen).toBeUndefined();
		expect(world.cache.size).toBe(1);
	});

	it.each([
		["rows", SPEC],
		["the owner's records", MAPPED],
	] as const)("sees its group's earlier steps, which memory has not adopted yet (%s)", async (_, spec) => {
		const world = await cacheWorld([link("w1", "a", "pi/a/", 1)], spec);
		const held = holdNextCommit(world.store);
		const opening = commit(world, { write: () => {} });
		await held.entered;
		const seen: unknown[] = [];
		let pending: CachedRow | undefined;
		const first = commit(world, { write: (tx) => tx.put(link("w1", "b", "pi/b/", 0)) });
		const second = commit(world, {
			check: (read) => {
				const cache = read(world.cache) as CachedRead<CachedRow, object>;
				pending = cache.get({ workspace: "w1", thing: "b" });
				seen.push(pending?.thing, cache.size);
				seen.push([...cache.index("here").get("w1").values()].map((row) => row.thing).sort());
				seen.push([...cache.rows()].map((row) => row.thing).sort());
				seen.push(
					cache
						.ordered("sorted")
						.rows("w1")
						.map((row) => row.thing),
				);
				// The adopted cache has not taken the first step yet.
				seen.push(world.cache.get({ workspace: "w1", thing: "b" }));
			},
			write: (tx) => tx.put(link("w1", "c", "pi/c/", 2)),
		});
		held.release();
		await Promise.all([opening, first, second]);
		expect(seen).toEqual(["b", 2, ["a", "b"], ["a", "b"], ["b", "a"], undefined]);
		// What the check read through the overlay is the row (or record) memory adopted after.
		expect(pending).toEqual(world.cache.get({ workspace: "w1", thing: "b" }));
	});

	it("a revocation committed before the check's step is seen: no queue of the plugin's own", async () => {
		const world = await cacheWorld([link("w1", "grant", "pi/")]);
		const held = holdNextCommit(world.store);
		const opening = commit(world, { write: () => {} });
		await held.entered;
		// Queued in order: the revocation, then a write its check allows only while the grant stands.
		const revoke = commit(world, { write: (tx) => tx.delete({ workspace: "w1", thing: "grant" }) });
		const guarded = commit(world, {
			check: (read) => {
				if (read(world.cache).get({ workspace: "w1", thing: "grant" }) === undefined) throw new Refused("revoked");
			},
			write: (tx) => tx.put(link("w1", "b", "pi/b/")),
		});
		held.release();
		await Promise.all([opening, revoke]);
		expect(await rejection(guarded)).toBeInstanceOf(Refused);
		expect(world.cache.size).toBe(0);
	});

	it("is synchronous: a promise from untyped code refuses the commit, its own outcome ignored", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/")]);
		for (const check of [async () => {}, async () => Promise.reject(new Refused("late"))]) {
			const refused = commit(world, {
				check: check as unknown as () => undefined,
				write: (tx) => tx.put(link("w1", "b", "pi/b/")),
			});
			expect(await rejection(refused)).toMatchObject({ code: "invalid", reason: "args" });
		}
		expect(world.cache.size).toBe(1);
	});

	it("is synchronous by type: helpers and ignored values pass, a promise or a thenable is no check", () => {
		const typed = (tx: Tx, thenable: PromiseLike<boolean>) => {
			const verify = (read: CheckRead): void => void read;
			tx.check(verify);
			tx.check((read) => verify(read));
			tx.check(() => {});
			tx.check(() => true);
			tx.check(() => [1, 2].forEach(() => {}));
			tx.check(() => new Map<string, number>());
			tx.check(() => [1, 2]);
			// @ts-expect-error a promise is not a check finished in the commit step
			tx.check(async () => {});
			// @ts-expect-error nor is a function returning one
			tx.check(() => Promise.resolve(true));
			// @ts-expect-error nor a hand-written thenable
			tx.check(() => thenable);
			// @ts-expect-error nor a check that is sometimes async
			tx.check(() => (Math.random() > 0.5 ? Promise.resolve() : true));
		};
		const declared: (check: Parameters<Tx["check"]>[0]) => void = () => {};
		// @ts-expect-error the callback type, extracted, refuses one too
		declared(async () => {});
		void typed;
	});

	it("refuses `read` and its views once the check returned", async () => {
		const world = await cacheWorld([link("w1", "a", "pi/a/")]);
		let kept: { read: CheckRead; view: CachedRead<CachedRow, object> } | undefined;
		await commit(world, {
			check: (read) => {
				kept = { read, view: read(world.cache) as CachedRead<CachedRow, object> };
			},
		});
		expect(() => kept!.read(world.cache)).toThrow(/after its check/);
		expect(() => kept!.view.get({ workspace: "w1", thing: "a" })).toThrow(/after the check/);
		expect(() => kept!.view.index("here").get("w1")).toThrow(/after the check/);
		expect(() => kept!.view.size).toThrow(/after the check/);
		expect(() => kept!.view.rows()).toThrow(/after the check/);
	});
});
