// Tests of the one-shot wait for sources' first outcomes (`first-outcomes.ts`): a source with a value or a failure has
// one; one with none is waited for, once however often it is asked about; its first change ends every wait and tells
// the owner once, after the batch, and asked again it waits anew; `drop(source)` ends that one wait alone and tells
// nothing; `end()` tells nothing; the wait follows nothing.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context } from "../../src/context/index.ts";
import type { JsonValue } from "../../src/json.ts";
import { Batch, FirstOutcomes, NONE_START, Source, type WatchStart } from "../../src/state/internal.ts";
import { delivered } from "../support.ts";

/** A source whose start the test sets: none, a value or a failure; `set` changes it inside a commit. */
class Slot extends Source {
	#start: WatchStart;

	constructor(batch: Batch, start: WatchStart) {
		super(batch);
		this.#start = start;
	}

	get value(): JsonValue {
		const start = this.#start;
		if (start.kind === "value") return start.value;
		throw start.kind === "failed" ? start.error : new Error("none yet");
	}

	override start(): WatchStart {
		return this.#start;
	}

	/** Its start becomes `start`, in a commit of `batch`. */
	set(start: WatchStart): void {
		this.batch.commit(() => {
			this.#start = start;
			this.changed();
		}, context);
	}

	deliver(): void {}
}

/** A fresh batch, a wait and how many times its owner was told. */
function world() {
	const batch = new Batch(() => {}, undefined);
	const told = { count: 0 };
	const firsts = new FirstOutcomes(() => {
		told.count += 1;
	});
	return { batch, told, firsts };
}

describe("first outcomes", () => {
	it("a source with a value or a failure has one: nothing waits", async () => {
		const { batch, told, firsts } = world();
		const valued = new Slot(batch, { kind: "value", value: 1 });
		const failed = new Slot(batch, { kind: "failed", error: new Error("failed"), last: undefined });
		expect([firsts.has(valued), firsts.has(failed)]).toEqual([true, true]);
		expect([valued.dependents.size, failed.dependents.size]).toEqual([0, 0]);
		valued.set({ kind: "value", value: 2 });
		await delivered();
		expect(told.count).toBe(0);
	});

	it("a source with none is waited for once, following nothing; its change tells the owner once, batched", async () => {
		const { batch, told, firsts } = world();
		const slot = new Slot(batch, NONE_START);
		const other = new Slot(batch, NONE_START);
		expect([firsts.has(slot), firsts.has(slot), firsts.has(other)]).toEqual([false, false, false]);
		expect([slot.dependents.size, slot.followers]).toEqual([1, 0]);
		slot.set({ kind: "value", value: 1 });
		// Told after the batch, not inside it.
		expect(told.count).toBe(0);
		await delivered();
		expect(told.count).toBe(1);
		// Every wait ended: the other source's change tells nothing.
		expect([slot.dependents.size, other.dependents.size]).toEqual([0, 0]);
		other.set({ kind: "value", value: 2 });
		await delivered();
		expect(told.count).toBe(1);
	});

	it("asked again after a change, it waits anew", async () => {
		const { batch, told, firsts } = world();
		const first = new Slot(batch, NONE_START);
		const second = new Slot(batch, NONE_START);
		firsts.has(first);
		first.set({ kind: "value", value: 1 });
		await delivered();
		expect([firsts.has(first), firsts.has(second)]).toEqual([true, false]);
		second.set({ kind: "failed", error: new Error("failed"), last: undefined });
		await delivered();
		expect(told.count).toBe(2);
	});

	it("drop(source) ends that wait alone and tells nothing; the other waits go on", async () => {
		const { batch, told, firsts } = world();
		const gone = new Slot(batch, NONE_START);
		const kept = new Slot(batch, NONE_START);
		firsts.has(gone);
		firsts.has(kept);
		firsts.drop(gone);
		// Not waited for: dropping it again changes nothing.
		firsts.drop(gone);
		expect([gone.dependents.size, kept.dependents.size]).toEqual([0, 1]);
		gone.set({ kind: "value", value: 1 });
		await delivered();
		expect(told.count).toBe(0);
		kept.set({ kind: "value", value: 2 });
		await delivered();
		expect(told.count).toBe(1);
	});

	it("end() stops every wait and tells nothing", async () => {
		const { batch, told, firsts } = world();
		const slot = new Slot(batch, NONE_START);
		firsts.has(slot);
		firsts.end();
		expect(slot.dependents.size).toBe(0);
		slot.set({ kind: "value", value: 1 });
		await delivered();
		expect(told.count).toBe(0);
	});
});
