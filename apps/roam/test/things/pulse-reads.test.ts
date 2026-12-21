// A value read from the store again at each pulse (`pulse-reads.ts`): one read out at a time, a read a pulse overtook
// dropped and read again (its value or its failure), a value the same as the last told not told again, the first value
// after a failure always told, no read started once detached. Driven by hand: a pulse source and reads the case settles.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type FollowObserver } from "@earendil-works/pi-roam/v1";
import { attachPulsed } from "../../src/things/pulse-reads.ts";

/** A read the case settles, and every read started so far. */
type Reads = {
	readonly started: PromiseWithResolvers<number>[];
	read(): Promise<number>;
	/** Settles when the `n`th read (from 1) has started. */
	next(n: number): Promise<void>;
};

/** Reads that wait for the case to settle each (`started[i].resolve(value)` or `.reject(error)`). */
function reads(): Reads {
	const started: PromiseWithResolvers<number>[] = [];
	const waiting: { readonly n: number; readonly resolve: () => void }[] = [];
	return {
		started,
		read() {
			const read = Promise.withResolvers<number>();
			started.push(read);
			for (const wait of waiting.filter(({ n }) => n === started.length)) wait.resolve();
			return read.promise;
		},
		next(n) {
			if (started.length >= n) return Promise.resolve();
			const { promise, resolve } = Promise.withResolvers<void>();
			waiting.push({ n, resolve });
			return promise;
		},
	};
}

/** What the attached value's observer was told, and a promise for a call telling `value` (a value, or `"failed"`). */
function told(): {
	readonly calls: unknown[];
	readonly observer: FollowObserver<unknown>;
	seen(value: unknown): Promise<void>;
} {
	const calls: unknown[] = [];
	const waiting: { readonly value: unknown; readonly resolve: () => void }[] = [];
	const record = (call: unknown) => {
		calls.push(call);
		for (const wait of waiting) if (wait.value === call) wait.resolve();
	};
	return {
		calls,
		observer: {
			advance: (call) => {
				record(call.kind === "value" ? call.value : "failed");
			},
			end: () => {
				record("ended");
			},
		},
		seen(value) {
			if (calls.includes(value)) return Promise.resolve();
			const { promise, resolve } = Promise.withResolvers<void>();
			waiting.push({ value, resolve });
			return promise;
		},
	};
}

/** Attaches a pulsed value over `r`, its pulse source handed back; its first read is the case's to settle. */
async function attached(r: Reads, observer: FollowObserver<unknown>) {
	let pulses: FollowObserver<unknown> | undefined;
	let detached = false;
	const attaching = attachPulsed(
		async (source) => {
			pulses = source;
			return {
				value: 0,
				detach: () => {
					detached = true;
				},
			};
		},
		() => r.read(),
		observer,
		context,
	);
	await r.next(1);
	const pulse = () => {
		pulses!.advance({ kind: "value", value: 1, ops: [], retired: false }, context);
	};
	return { attaching, pulse, detached: () => detached };
}

describe("a pulsed value", () => {
	it("reads its first value again when a pulse overtook the first read, and fails only with a failure none overtook", async () => {
		const r = reads();
		const { calls, observer } = told();
		const { attaching, pulse } = await attached(r, observer);
		pulse();
		r.started[0]!.resolve(1);
		await r.started[0]!.promise;
		assert.equal(r.started.length, 2, "the overtaken first value is never the attachment's: read again");
		r.started[1]!.resolve(2);
		assert.equal((await attaching)!.value, 2);
		assert.deepEqual(calls, []);
		const failing = reads();
		const second = await attached(failing, told().observer);
		failing.started[0]!.reject(new Error("refused"));
		await assert.rejects(second.attaching, /refused/);
	});

	it("drops a value or a failure a pulse overtook and reads again; tells no value the same as the last told", async () => {
		const r = reads();
		const { calls, observer, seen } = told();
		const { attaching, pulse } = await attached(r, observer);
		r.started[0]!.resolve(1);
		await attaching;
		pulse();
		await r.next(2);
		pulse();
		r.started[1]!.reject(new Error("of a past moment"));
		await r.next(3);
		pulse();
		r.started[2]!.resolve(7);
		await r.next(4);
		r.started[3]!.resolve(2);
		await seen(2);
		assert.deepEqual(calls, [2], "neither overtaken answer told");
		pulse();
		await r.next(5);
		r.started[4]!.resolve(2);
		// The read's own continuation came first (it awaited the read before this case did): no read is out now, so the
		// next pulse starts one instead of overtaking this one.
		await r.started[4]!.promise;
		pulse();
		await r.next(6);
		r.started[5]!.resolve(3);
		await seen(3);
		assert.deepEqual(calls, [2, 3], "the unchanged 2 not told again, the change to 3 told");
	});

	it("tells the first value after a failure even when it is the one told before it", async () => {
		const r = reads();
		const { calls, observer, seen } = told();
		const { attaching, pulse } = await attached(r, observer);
		r.started[0]!.resolve(1);
		await attaching;
		pulse();
		await r.next(2);
		r.started[1]!.reject(new Error("refused"));
		await seen("failed");
		pulse();
		await r.next(3);
		r.started[2]!.resolve(1);
		await r.started[2]!.promise;
		// One more change: what is told next is either the 1 after the failure or, were it held back, this 5.
		pulse();
		await r.next(4);
		r.started[3]!.resolve(5);
		await seen(5);
		assert.deepEqual(calls, ["failed", 1, 5], "the first value after the failure told, the same as before it");
	});

	// Astra, M2 review: a pulse and a detach in the same commit start no read.
	it("starts no read once detached", async () => {
		const r = reads();
		const { attaching, pulse, detached } = await attached(r, told().observer);
		r.started[0]!.resolve(1);
		const attachment = (await attaching)!;
		pulse();
		attachment.detach();
		await Promise.resolve();
		await Promise.resolve();
		assert.ok(detached(), "the pulse detached");
		assert.equal(r.started.length, 1, "no read after the detach");
	});
});
