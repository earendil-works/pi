// The page stand-ins' window (`testing/page/window.ts`) and Node's signals: the DOM's `addEventListener` takes Node's
// `AbortSignal` (`AbortController` stays Node's), a listener given it going once it aborts; one bridge per Node signal
// per window, so many listeners given one signal add one listener to it; and a Node signal that outlives the page keeps
// nothing of it: once the page closed (another started), its window and document are collected while the signal still
// lives, whether its listener was removed, ran once or stayed (Astra's repro, ERNDL-1768 review of the base testing
// part), and the signal keeps no listener of the window's. The bridge's known limit (a listener of Node's signal added
// before the bridge runs first) is window.ts's to state, not pinned here. The window's own listening methods are the
// process's, called bare as a page's code calls them; the Navigation API's entries are named as a browser names them
// (their addresses in full, an id each, a replace making a new entry in the same slot, `currententrychange` telling
// the entry left), as the chrome's entry positions read them.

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

describe("the page stand-ins' window as a page's code reads it", () => {
	it("takes the window's own listeners bare: addEventListener and dispatchEvent of the window", async (t) => {
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		let calls = 0;
		const left = () => calls++;
		addEventListener("pagehide", left);
		dispatchEvent(new Event("pagehide"));
		window.dispatchEvent(new Event("pagehide"));
		removeEventListener("pagehide", left);
		dispatchEvent(new Event("pagehide"));
		assert.equal(calls, 2, "the window's listener, heard bare and through window, taken back bare");
		// An element's own scroll, as the chrome sets its main area back to the top: nothing laid out, nothing moves.
		document.body.scrollTo({ top: 0 });
		assert.deepEqual(page.errors, []);
	});

	it("names the Navigation API's entries as a browser does: in full, an id each, the entry left told", async (t) => {
		const page = await pageStandIns({ address: "/start" }, context);
		t.after(() => page.close(context));
		const changes: { readonly type: unknown; readonly from: unknown }[] = [];
		const navigation = (window as unknown as { navigation: EventTarget & { currentEntry: Record<string, unknown> } })
			.navigation;
		navigation.addEventListener("currententrychange", (event) => {
			const { navigationType, from } = event as unknown as {
				navigationType: unknown;
				from: { url: unknown; id: unknown };
			};
			changes.push({ type: navigationType, from: { url: from.url, id: from.id } });
		});
		const first = { ...navigation.currentEntry };
		assert.equal(first.url, "http://pi.test/start", "the address in full");
		history.pushState(null, "", "/next");
		const pushed = { ...navigation.currentEntry };
		assert.equal(pushed.url, "http://pi.test/next");
		assert.notEqual(pushed.key, first.key, "a push: a slot of its own");
		history.replaceState(null, "", "/next?again");
		const replaced = { ...navigation.currentEntry };
		assert.equal(replaced.key, pushed.key, "a replace keeps the slot's key");
		assert.notEqual(replaced.id, pushed.id, "a replace: an entry of its own");
		assert.deepEqual(changes, [
			{ type: "push", from: { url: first.url, id: first.id } },
			{ type: "replace", from: { url: pushed.url, id: pushed.id } },
		]);
	});
});
