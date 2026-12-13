// A view's calls (`useAction`, `src/api/v1/web/action.ts`) in Node: `pending` stays true while any call `run` started is out,
// so of two overlapping calls the first to end leaves it set and only the last clears it; a failure is kept as
// `error`, the next call clears it. The hook runs in a one-component stand-in for React's `useState`, `useCallback` and `useMemo`
// (Node has no DOM to mount it in). In a browser, on the hooks probe (`hooks-world.ts`): `pending` while a call runs,
// nothing failed after one that succeeded; a refused call's `error` is the refusal's message as the person reads it,
// and the next call clears it; with Refuse and Ring both out, Refuse's end leaves it pending until Ring's. Those cases
// are skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { afterEach, beforeEach, describe, it } from "node:test";
import vm from "node:vm";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import type { Action } from "@earendil-works/p4/v1/web";
import { transform } from "esbuild";
import { closeChecked, type HooksWorld, hooksWorld } from "../../../test/hooks-world.ts";
import { eventually } from "../../../test/until.ts";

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
			// A lazy initial value is called once, at the first render, as React calls it.
			if (slots.length <= at) slots.push(typeof initial === "function" ? (initial as () => unknown)() : initial);
			const set = (next: unknown) => {
				slots[at] = typeof next === "function" ? (next as (value: unknown) => unknown)(slots[at]) : next;
				render();
			};
			return [slots[at], set];
		},
		useCallback: (fn: unknown) => fn,
		useMemo: (make: () => unknown) => make(),
	};
	const source = await readFile(new URL("../../../src/api/v1/web/action.ts", import.meta.url), "utf8");
	const { code } = await transform(source, { loader: "ts", format: "cjs" });
	const modules: Record<string, unknown> = {
		react,
		"../index.ts": { BACKGROUND_CONTEXT: {} },
		// No `Held` given: the calls are the component's own.
		"./access.ts": { resourceOf: () => undefined },
		"../../../things/texts.ts": { useErrorText: () => (error: unknown) => `failed: ${(error as Error).message}` },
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

describe("useAction, in a browser", { skip: BROWSER_SKIP }, () => {
	let w: HooksWorld;
	beforeEach(async () => {
		w = await hooksWorld();
	});
	afterEach(() => closeChecked(w));

	it("is pending while a call runs; a refusal's error is its message as text, cleared by the next call", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("action", { w: w.team, t: bell });
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		// Every frame from now on held back: the call is under way until they go.
		await w.gate("");
		await w.page.browser.click("[data-ring]");
		await w.gated();
		await w.shows(`[data-action][data-pending="true"]`);
		await w.release();
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		await w.page.browser.click("[data-refuse]");
		await w.shows(`[data-action][data-pending="false"][data-error="Too loud to ring"]`);
		await w.gate("");
		await w.page.browser.click("[data-ring]");
		await w.gated();
		await w.shows(`[data-action][data-pending="true"][data-error=""]`);
		await w.release();
		await w.shows(`[data-action][data-pending="false"][data-error=""]`);
		assert.equal(await w.gone(`[data-thing]`), true);
	});

	it("stays pending while any call runs: Refuse ended, Ring still out", async () => {
		const bell = await w.bell({ role: "participant" });
		await w.probe("action", { w: w.team, t: bell });
		await w.shows(`[data-action][data-pending="false"]`);
		await w.gate("");
		await w.page.browser.click("[data-refuse]");
		await w.page.browser.click("[data-ring]");
		const calls = async () => (await w.held()).flatMap((frame, at) => (frame.kind === "call" ? [at] : []));
		await eventually(calls, (at) => at.length === 2);
		// Up to Refuse's call (and what came before it) goes; Ring's call and everything after it stay held.
		const [, ring] = await calls();
		await w.release(ring);
		await w.shows(`[data-action][data-error="Too loud to ring"]`);
		assert.equal(
			await w.value(`document.querySelector("[data-action]").dataset.pending`),
			"true",
			"Ring is still out",
		);
		await w.release();
		await w.shows(`[data-action][data-pending="false"]`);
	});
});
