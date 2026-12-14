// The page stand-ins' window (`testing/page/window.ts`) and Node's signals: the DOM's `addEventListener` takes Node's
// `AbortSignal` (`AbortController` stays Node's), a listener given it going once it aborts; one bridge per Node signal
// per window, so many listeners given one signal add one listener to it; and a Node signal that outlives the page keeps
// nothing of it: once the page closed (another started), its window and document are collected while the signal still
// lives, whether its listener was removed, ran once or stayed (Astra's repro, ERNDL-1768 review of the base testing
// part), and the signal keeps no listener of the window's. The bridge's known limit (a listener of Node's signal added
// before the bridge runs first) is window.ts's to state, not pinned here.

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { collected } from "./until.ts";

describe("Node's signals on the page stand-ins' DOM", () => {
	it("are taken by addEventListener: the listener goes once its signal aborts", async (t) => {
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const controller = new AbortController();
		assert.equal(controller.signal instanceof window.AbortSignal, false, "the signal is Node's");
		let calls = 0;
		document.addEventListener("x", () => calls++, { signal: controller.signal });
		document.dispatchEvent(new Event("x"));
		controller.abort();
		document.dispatchEvent(new Event("x"));
		assert.equal(calls, 1);
	});

	it("bridge one Node signal once per window, however many listeners it is given to", async (t) => {
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const controller = new AbortController();
		for (const type of ["a", "b", "c"]) document.addEventListener(type, () => {}, { signal: controller.signal });
		assert.equal(getEventListeners(controller.signal, "abort").length, 1);
		controller.abort();
	});

	for (const how of ["aborted", "removed", "run once", "left in place"] as const) {
		it(`keep no closed window while they live, its listener ${how}`, async () => {
			const controller = new AbortController();
			const { signal } = controller;
			// The page's window and document, in a function of their own: nothing of this frame keeps them.
			async function used(): Promise<readonly WeakRef<object>[]> {
				const page = await pageStandIns({}, context);
				const refs = [new WeakRef(window), new WeakRef(document)];
				let calls = 0;
				const listener = () => calls++;
				document.addEventListener("x", listener, { signal, once: how === "run once" });
				if (how === "aborted") controller.abort();
				if (how === "removed") document.removeEventListener("x", listener);
				document.dispatchEvent(new Event("x"));
				document.dispatchEvent(new Event("x"));
				assert.equal(calls, { aborted: 0, removed: 0, "run once": 1, "left in place": 2 }[how]);
				await page.close(context);
				return refs;
			}
			const refs = await used();
			await (await pageStandIns({}, context)).close(context);
			assert.equal(await collected(refs), true, "the window and its document collected");
			assert.equal(signal.aborted, how === "aborted");
			assert.equal(getEventListeners(signal, "abort").length, 0, "no listener of the closed window's left on it");
		});
	}
});
