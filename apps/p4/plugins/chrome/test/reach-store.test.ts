// What the app switcher reaches, merged (`reach-store.ts`): each workspace once, in the roots' order; a page of roots
// arriving in one task is merged once and told once, so the work is linear in the rows, not in the roots times the rows
// (Astra, ERNDL-1409 round 1, should 8: 50 one-row roots visited 1,275 rows, 100 visited 5,050); the merged array stays
// the same until a change, a root forgotten leaves it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type ReachedRoot, ReachStore } from "../reach-store.ts";

/** One reached workspace `id`, reached from reader root `id`. */
const row = (id: string): ReachedRoot => ({ id, kind: "app.root", name: id, opens: [id] });

/** Waits until the store's listeners have been told. */
const told = () => new Promise<void>((resolve) => queueMicrotask(resolve));

/** `rows` counting each walk over them in `visits`. */
function counted(rows: ReachedRoot[], visits: { count: number }): readonly ReachedRoot[] {
	const walk = rows[Symbol.iterator].bind(rows);
	rows[Symbol.iterator] = () => {
		visits.count += rows.length;
		return walk();
	};
	return rows;
}

describe("the merged reach", () => {
	it("merges a page of roots arriving at once once, its row visits linear in the rows, and tells it once", async () => {
		for (const roots of [50, 100]) {
			const store = new ReachStore();
			const visits = { count: 0 };
			let tellings = 0;
			store.subscribe(() => {
				tellings++;
				store.merged();
			});
			for (let i = 0; i < roots; i++) store.set(String(i), counted([row(String(i))], visits));
			await told();
			assert.equal(store.merged().length, roots);
			assert.equal(visits.count, roots, `${roots} roots`);
			assert.equal(tellings, 1);
		}
	});

	it("keeps each workspace once in the roots' order, the same array until a change, and forgets a root", async () => {
		const store = new ReachStore();
		store.set("r1", [row("a"), row("b")]);
		store.set("r2", [row("b"), row("c")]);
		const merged = store.merged();
		assert.deepEqual(
			merged.map(({ id }) => id),
			["a", "b", "c"],
		);
		assert.equal(store.merged(), merged);
		store.delete("r1");
		await told();
		assert.deepEqual(
			store.merged().map(({ id }) => id),
			["b", "c"],
		);
	});
});
