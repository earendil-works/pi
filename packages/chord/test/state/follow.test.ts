// Tests of following a watchable from the value its watch acquired (`followValue`): the acquired value first, then each
// later one; nothing on a `failed` call; nothing once the context aborted, also while the watch was made or from the
// first apply; a first apply that throws rejects with its error and stops the watch. It is internal: no package entry
// exports it.

import { describe, expect, it } from "vitest";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "../../src/context/index.ts";
import * as chord from "../../src/index.ts";
import { followValue } from "../../src/state/internal.ts";
import * as watchEntry from "../../src/watch.ts";
import { NativeWatch, type NativeWatchable } from "../../src/watch.ts";

function flush(): Promise<void> {
	return new Promise((resolve) => setTimeout(resolve, 0));
}

/** An in-process value whose watches are `NativeWatch`es: `set` advances every open one, `fail` fails them. */
function nativeValue<T>(initial: T): NativeWatchable<T> & { set(next: T): void; fail(error: Error): void } {
	let value = initial;
	const watches = new Set<NativeWatch<T>>();
	return {
		get value() {
			return value;
		},
		set(next) {
			value = next;
			for (const watch of watches) watch.advance(next, context);
		},
		fail(error) {
			for (const watch of watches) watch.fail(error, context);
		},
		async watch(acquired) {
			const watch: NativeWatch<T> = new NativeWatch(
				value,
				() => watches.delete(watch),
				() => {},
			);
			watches.add(watch);
			if (acquired.abortSignal !== undefined) watch.observeAbort(acquired.abortSignal);
			return watch;
		},
	};
}

describe("followValue", () => {
	it("applies the value the watch acquired, then each new value, until the context aborts", async () => {
		const source = nativeValue("picked before");
		const abort = new AbortController();
		const applied: string[] = [];
		const following = followValue(source, (value) => applied.push(value), withAbortSignal(abort.signal, context));
		source.set("while the watch is made");
		await following;
		await flush();
		// The change made after the watch was acquired comes as its call, after the acquired value.
		expect(applied).toEqual(["picked before", "while the watch is made"]);
		abort.abort();
		source.set("after the abort");
		await flush();
		expect(applied).toEqual(["picked before", "while the watch is made"]);
	});

	it("applies nothing for a failed call and goes on with the value after it", async () => {
		const source = nativeValue(1);
		const applied: number[] = [];
		const abort = new AbortController();
		await followValue(source, (value) => applied.push(value), withAbortSignal(abort.signal, context));
		source.fail(new Error("cannot compute now"));
		await flush();
		source.set(2);
		await flush();
		expect(applied).toEqual([1, 2]);
		abort.abort();
	});

	it("applies nothing when the context aborted while the watch was made", async () => {
		const source = nativeValue("picked");
		const abort = new AbortController();
		const applied: string[] = [];
		const following = followValue(source, (value) => applied.push(value), withAbortSignal(abort.signal, context));
		abort.abort();
		await following;
		source.set("later");
		await flush();
		expect(applied).toEqual([]);
	});

	it("ends quietly when the first apply aborts the context", async () => {
		const source = nativeValue("picked");
		const abort = new AbortController();
		const applied: string[] = [];
		await followValue(
			source,
			(value) => {
				applied.push(value);
				abort.abort();
			},
			withAbortSignal(abort.signal, context),
		);
		source.set("later");
		await flush();
		expect(applied).toEqual(["picked"]);
	});

	it("rejects with the error of a first apply that throws and applies nothing more", async () => {
		const source = nativeValue("picked");
		const error = new Error("the writer failed");
		const applied: string[] = [];
		await expect(
			followValue(
				source,
				(value) => {
					applied.push(value);
					if (value === "picked") throw error;
				},
				context,
			),
		).rejects.toBe(error);
		source.set("later");
		await flush();
		expect(applied).toEqual(["picked"]);
	});

	it("is on no package entry: neither the root nor `@earendil-works/chord/watch`", () => {
		expect(Object.keys(chord)).not.toContain("followValue");
		expect(Object.keys(watchEntry)).not.toContain("followValue");
	});
});
