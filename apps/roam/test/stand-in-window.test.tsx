// The page stand-ins' window (`testing/page/window.ts`) and Node's signals: the DOM's `addEventListener` takes Node's
// `AbortSignal` (`AbortController` stays Node's), a listener given it going once it aborts; one bridge per Node signal
// per window, so many listeners given one signal add one listener to it; and a Node signal that outlives the page keeps
// nothing of it: once the page closed (another started), its window and document are collected while the signal still
// lives, whether its listener was removed, ran once or stayed (Astra's repro, ERNDL-1768 review of the base testing
// part), and the signal keeps no listener of the window's. The bridge's known limit (a listener of Node's signal added
// before the bridge runs first) is window.ts's to state, not pinned here. The window's own listening methods are the
// process's, called bare as a page's code calls them; the Navigation API's entries are named as a browser names them
// (their addresses in full, an id each, a replace making a new entry in the same slot, `currententrychange` telling
// the entry left), as the chrome's entry positions read them. An element a test sized answers its `clientHeight` and
// `clientWidth`; nothing else is laid out by it. Pointer capture is kept as a browser records it: one element a pointer,
// another's capture taking it, released by a release or the pointer's up or cancel once its dispatch is over (a later
// window listener still sees it; an up whose propagation stopped ends it too, keeping nothing of its element).

import assert from "node:assert/strict";
import { getEventListeners } from "node:events";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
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
	it("gives the elements a test sized their size, and every other element none: sizes, no layout", async (t) => {
		const page = await pageStandIns(
			{
				sizes: [
					{ selector: "[data-scroller]", height: 800, width: 600 },
					{ selector: "[data-wide]", width: 300 },
				],
			},
			context,
		);
		t.after(() => page.close(context));
		const scroller = document.createElement("div");
		scroller.dataset.scroller = "";
		const row = document.createElement("div");
		scroller.append(row);
		const wide = document.createElement("div");
		wide.dataset.wide = "";
		document.body.append(scroller, wide);
		assert.deepEqual([scroller.clientHeight, scroller.clientWidth], [800, 600], "the scroller's size");
		assert.deepEqual([wide.clientHeight, wide.clientWidth], [0, 300], "a side left out is 0");
		assert.deepEqual([row.clientHeight, row.getBoundingClientRect().height], [0, 0], "nothing laid out by it");
		assert.equal(scroller.scrollHeight, 0, "its scroll as jsdom has it");
	});

	it("keeps pointer capture as a browser records it: one element a pointer, released by its up or cancel", async (t) => {
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		const [divider, frame] = [document.createElement("div"), document.createElement("div")];
		document.body.append(divider, frame);
		// Seen by the divider's own up listener: still captured while its listeners run.
		let duringUp: boolean | undefined;
		divider.addEventListener("pointerup", () => {
			duringUp = divider.hasPointerCapture(1);
		});
		divider.setPointerCapture(1);
		assert.deepEqual(
			[divider.hasPointerCapture(1), divider.hasPointerCapture(2), frame.hasPointerCapture(1)],
			[true, false, false],
		);
		// Another element's capture takes the pointer; a release by one not holding it changes nothing.
		frame.setPointerCapture(1);
		divider.releasePointerCapture(1);
		assert.deepEqual([divider.hasPointerCapture(1), frame.hasPointerCapture(1)], [false, true], "taken by the frame");
		frame.releasePointerCapture(1);
		assert.equal(frame.hasPointerCapture(1), false, "released");
		for (const type of ["pointerup", "pointercancel"]) {
			divider.setPointerCapture(1);
			divider.dispatchEvent(new window.PointerEvent(type, { pointerId: 1, bubbles: true }));
			assert.equal(divider.hasPointerCapture(1), false, `released by its ${type}`);
		}
		assert.equal(duringUp, true, "captured while the up's listeners run");
	});

	// Astra, ERNDL-1738 review (compared with Chromium): the capture ended in a window listener of its own, so a page's
	// later window listener saw it gone during the up, and an up whose propagation stopped kept it, and its element.
	it("ends a capture once its up's dispatch is over: a later window listener sees it, a stopped up still ends it", async (t) => {
		const page = await pageStandIns({}, context);
		t.after(() => page.close(context));
		for (const stop of [false, true]) {
			const button = document.createElement("button");
			button.textContent = `capture ${stop}`;
			document.body.append(button);
			let pointer = -1;
			button.addEventListener("pointerdown", (event) => {
				pointer = event.pointerId;
				button.setPointerCapture(pointer);
			});
			button.addEventListener("pointerup", (event) => {
				if (stop) event.stopPropagation();
			});
			let seen: boolean | undefined;
			const later = (event: PointerEvent) => {
				seen = button.hasPointerCapture(event.pointerId);
			};
			window.addEventListener("pointerup", later);
			await page.user.click(button);
			window.removeEventListener("pointerup", later);
			// Chromium's answers: `[true, false]`, and with the up stopped `[undefined, false]`.
			assert.deepEqual(
				[seen, button.hasPointerCapture(pointer)],
				[stop ? undefined : true, false],
				stop ? "a stopped up ends the capture" : "a later window listener sees the capture during the up",
			);
		}
		for (const type of ["pointerup", "pointercancel"]) {
			const stopped = document.createElement("div");
			document.body.append(stopped);
			stopped.addEventListener(type, (event) => event.stopPropagation());
			stopped.setPointerCapture(9);
			stopped.dispatchEvent(new window.PointerEvent(type, { bubbles: true, pointerId: 9 }));
			assert.equal(stopped.hasPointerCapture(9), false, `a stopped ${type} ends the capture`);
		}
		// An element whose capture a stopped up ended, then removed, is collected: the record keeps nothing of it.
		const used = () => {
			const element = document.createElement("div");
			document.body.append(element);
			element.addEventListener("pointerup", (event) => event.stopPropagation());
			element.setPointerCapture(8);
			element.dispatchEvent(new window.PointerEvent("pointerup", { bubbles: true, pointerId: 8 }));
			element.remove();
			return new WeakRef(element);
		};
		assert.equal(await collected([used()]), true, "the element collected");
	});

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
		type Named = { readonly key: string; readonly id: string; readonly index: number; readonly url: string };
		const changes: { readonly type: unknown; readonly from: Named }[] = [];
		const navigation = (window as unknown as { navigation: EventTarget & { currentEntry: Named } }).navigation;
		navigation.addEventListener("currententrychange", (event) => {
			const { navigationType, from } = event as unknown as { navigationType: unknown; from: Named };
			changes.push({ type: navigationType, from: { ...from } });
		});
		const first = { ...navigation.currentEntry };
		assert.equal(first.url, "http://pi.test/start", "the address in full");
		history.pushState(null, "", "/next");
		const pushed = { ...navigation.currentEntry };
		assert.equal(pushed.url, "http://pi.test/next");
		assert.notEqual(pushed.key, first.key, "a push: a slot of its own");
		assert.notEqual(pushed.id, first.id, "a push: an entry of its own");
		history.pushState(null, "", "/third");
		const third = { ...navigation.currentEntry };
		assert.ok(third.id !== first.id && third.id !== pushed.id, "each push's id unlike every earlier entry's");
		history.replaceState(null, "", "/third?again");
		const replaced = { ...navigation.currentEntry };
		assert.equal(replaced.key, third.key, "a replace keeps the slot's key");
		assert.ok(
			replaced.id !== third.id && replaced.id !== pushed.id && replaced.id !== first.id,
			"a replace: an entry of its own, its id unlike every earlier one's",
		);
		assert.deepEqual(
			changes.map(({ type, from }) => ({ type, url: from.url, id: from.id, index: from.index })),
			[
				{ type: "push", url: first.url, id: first.id, index: 0 },
				{ type: "push", url: pushed.url, id: pushed.id, index: 1 },
				// The entry a replace leaves is out of the list, as a browser's: its index -1.
				{ type: "replace", url: third.url, id: third.id, index: -1 },
			],
		);
	});
});
