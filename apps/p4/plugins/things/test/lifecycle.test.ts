// The lifecycle's waits for the store to serve (`lifecycle.ts`): before the store serves (a close or a reload during
// its first commit), `resume` and a make's `undo` return once their context aborts, so a close never drains for its
// timeout; once served, `resume` reads what is due under the store's own context. Its retries and its one delete per
// thing at a time are pinned in `store.test.ts`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Ctx, BACKGROUND_CONTEXT as context, type P4Principal, withCancel } from "@earendil-works/p4/v1";
import { Lifecycle } from "../lifecycle.ts";

/**
 * A routine's context that `cancel` aborts. Before the store serves, the lifecycle reads only its abort signal, so a
 * plain context stands in for a routine's `Ctx` here.
 */
function routine(): { ctx: Ctx<P4Principal>; cancel: () => void } {
	const cancelled = withCancel(context);
	return { ctx: cancelled.context as Ctx<P4Principal>, cancel: () => cancelled.cancel("closed") };
}

/** Rejects when `promise` takes longer than `ms`. */
async function within<T>(promise: Promise<T>, ms: number): Promise<T> {
	let timer: NodeJS.Timeout | undefined;
	const late = new Promise<never>((_, reject) => {
		timer = setTimeout(() => reject(new Error(`still waiting after ${ms} ms`)), ms);
	});
	try {
		return await Promise.race([promise, late]);
	} finally {
		clearTimeout(timer);
	}
}

/** Stores that fail every call: before the store serves none may be reached. */
const unreachable = () => {
	throw new Error("the store was reached before it served");
};

describe("waiting for the store to serve", () => {
	it("a never-served lifecycle's resume and undo end with their context", async () => {
		const lifecycle = new Lifecycle({
			table: undefined as never,
			write: unreachable,
			pending: unreachable,
			deletes: () => [],
		});
		const { ctx, cancel } = routine();
		const resuming = lifecycle.resume(ctx);
		const undoing = lifecycle.undo(
			{ thing: "t", kind: "k", familyMember: "k", memberVersion: 1, memberFingerprint: "f", parts: ["kind"] },
			ctx,
		);
		cancel();
		await within(Promise.all([resuming, undoing]), 1000);
	});

	it("once served, resume reads what is due under the store's own context", async () => {
		const seen: unknown[] = [];
		const lifecycle = new Lifecycle({
			table: undefined as never,
			write: unreachable,
			pending: async (ctx) => {
				seen.push(ctx);
				return [];
			},
			deletes: () => [],
		});
		const store = routine();
		const serving = lifecycle.serve(store.ctx);
		await within(lifecycle.resume(routine().ctx), 1000);
		assert.ok(seen.length >= 1 && seen.every((ctx) => ctx === store.ctx));
		store.cancel();
		await within(serving, 1000);
	});
});
