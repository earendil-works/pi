// A view's calls (`useAction`, `contract.web.ts`) in Node: `pending` stays true while any call `run` started is out,
// so of two overlapping calls the first to end leaves it set and only the last clears it; a failure is kept as
// `error`, the next call clears it. The hook runs in a one-component stand-in for React's `useState` and `useCallback`
// (Node has no DOM to mount it in; the browser case is the hooks probe's), every state update rendering it again.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import vm from "node:vm";
import type { Action } from "@earendil-works/p4/v1/web";
import { transform } from "esbuild";

/** A call held open until the test settles it. */
type Deferred = { readonly promise: Promise<unknown>; resolve(): void; reject(error: Error): void };

/** A promise the test resolves or rejects. */
function deferred(): Deferred {
	let resolve = () => {};
	let reject = (_error: Error) => {};
	const promise = new Promise<unknown>((yes, no) => {
		resolve = () => yes(null);
		reject = no;
	});
	return { promise, resolve, reject };
}

/**
 * `useAction` rendered as one component would be: its state kept by slot across renders, each state update rendering
 * it again; `current` is the latest render's answer.
 */
async function rendered(): Promise<{ current(): Action }> {
	const slots: unknown[] = [];
	let slot = 0;
	const react = {
		useState: (initial: unknown) => {
			const at = slot++;
			if (slots.length <= at) slots.push(initial);
			const set = (next: unknown) => {
				slots[at] = typeof next === "function" ? (next as (value: unknown) => unknown)(slots[at]) : next;
				render();
			};
			return [slots[at], set];
		},
		useCallback: (fn: unknown) => fn,
	};
	const source = await readFile(new URL("../contract.web.ts", import.meta.url), "utf8");
	const { code } = await transform(source, { loader: "ts", format: "cjs" });
	const modules: Record<string, unknown> = {
		react,
		"@earendil-works/p4/v1": { BACKGROUND_CONTEXT: {} },
		"@earendil-works/p4/v1/web": { defineComponent: () => () => null },
		"./texts.ts": { useErrorText: () => (error: unknown) => `failed: ${(error as Error).message}` },
	};
	const module = { exports: {} as Record<string, unknown> };
	vm.runInNewContext(code, { module, exports: module.exports, require: (id: string) => modules[id] ?? {} });
	const useAction = module.exports.useAction as () => Action;
	let current: Action | undefined;
	function render() {
		slot = 0;
		current = useAction();
	}
	render();
	return { current: () => current! };
}

/** Lets the settled calls' `catch` and `finally` run. */
const settled = () => new Promise((resolve) => setImmediate(resolve));

describe("useAction's pending", () => {
	it("stays true while either of two overlapping calls is out, false once both ended", async () => {
		const action = await rendered();
		const [first, second] = [deferred(), deferred()];
		assert.equal(action.current().pending, false);
		action.current().run(() => first.promise);
		action.current().run(() => second.promise);
		assert.equal(action.current().pending, true);
		first.resolve();
		await settled();
		assert.equal(action.current().pending, true, "the second call is still out");
		second.resolve();
		await settled();
		assert.equal(action.current().pending, false);
		assert.equal(action.current().error, undefined);
	});

	it("the same when the later call ends first, and a failure ending first keeps its error while the other runs", async () => {
		const action = await rendered();
		const [first, second] = [deferred(), deferred()];
		action.current().run(() => first.promise);
		action.current().run(() => second.promise);
		second.reject(new Error("too loud"));
		await settled();
		assert.deepEqual([action.current().pending, action.current().error], [true, "failed: too loud"]);
		first.resolve();
		await settled();
		assert.deepEqual([action.current().pending, action.current().error], [false, "failed: too loud"]);
		// The next call clears the failure.
		const third = deferred();
		action.current().run(() => third.promise);
		assert.deepEqual([action.current().pending, action.current().error], [true, undefined]);
		third.resolve();
		await settled();
		assert.equal(action.current().pending, false);
	});
});
