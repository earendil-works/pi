// Browser scroll inputs over the conversation. The browser moves towards the end at the key press;
// the list has to recognise that landing even as an answer streams past it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PlainList } from "../list/plain-list.tsx";

describe("the reader's own inputs on a transcript", () => {
	it("moves the list by the wheel over the to-end button but not by a pinch, sideways or a consumed turn", async () => {
		const page = await componentPage({ builtIns: [] });
		const list = await openList(page);
		list.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
		list.scrollTop -= 600;
		const button = document.querySelector<HTMLElement>("[data-transcript-to-end] button")!;
		await waitFor(() => assert.equal(button.tabIndex, 0), { timeout: 3000 });
		const start = list.scrollTop;
		const wheel = (options: WheelEventInit) =>
			button.dispatchEvent(new WheelEvent("wheel", { bubbles: true, cancelable: true, ...options }));
		wheel({ deltaY: -90, ctrlKey: true });
		wheel({ deltaY: -90, deltaX: 128 });
		button.addEventListener("wheel", (event) => event.preventDefault(), { once: true, passive: false });
		wheel({ deltaY: -90 });
		assert.equal(list.scrollTop, start, "left those turns alone");
		wheel({ deltaY: -180 });
		assert.equal(list.scrollTop, start - 180, "the wheel over the arrow moved the list");
		wheel({ deltaY: 2, deltaMode: WheelEvent.DOM_DELTA_LINE });
		assert.equal(list.scrollTop, start - 148, "two lines");
		wheel({ deltaY: 1, deltaMode: WheelEvent.DOM_DELTA_PAGE });
		assert.equal(list.scrollTop, start - 148 + list.clientHeight, "one page");
		for (let step = 0; step < 8; step++) wheel({ deltaY: -0.25 });
		assert.equal(list.scrollTop, start - 150 + list.clientHeight, "fractional trackpad steps add up");
		wheel({ deltaY: 1000 });
		await waitFor(() => assert.equal(button.tabIndex, -1, "followed the end again"), { timeout: 3000 });
	});

	// Safari leaves the caret in the composer as a press beside the text gives the list the focus, and sends the keys there.
	it("in WebKit takes its scrolling keys from a caret left in the composer, and nothing else", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const list = await openList(page);
		const composer = document.body.appendChild(document.createElement("div"));
		t.after(() => composer.remove());
		composer.contentEditable = "true";
		composer.textContent = "hello";
		const selection = document.getSelection()!;
		const held = () => composer.contains(selection.anchorNode);
		const press = (target: Element, key: string, options: KeyboardEventInit = {}) => {
			selection.collapse(composer.firstChild, 3);
			target.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true, ...options }));
			return held();
		};
		for (const key of ["ArrowUp", "ArrowDown", " ", "Home", "End", "PageUp", "PageDown"])
			assert.equal(press(list, key), false, `${JSON.stringify(key)} scrolls`);
		assert.equal(press(list, "q"), true, "a letter goes where the caret is");
		assert.equal(press(list, "ArrowUp", { metaKey: true }), true, "a shortcut is somebody else's");
		assert.equal(press(composer, "ArrowUp"), true, "the composer's own arrows");
	});

	// The press on another tab of the pane hides the list, and is let go of on the window: every position reads 0 then, which
	// is the end in Safari. The list followed its end from there on, and the reader's place was gone as they came back.
	for (const fallback of [false, true])
		it(`keeps the reader's place behind another tab (${fallback ? "fallback" : "browser anchoring"})`, async (t) => {
			const page = await componentPage({ builtIns: [] });
			if (fallback) {
				const supports = CSS.supports.bind(CSS);
				t.mock.method(CSS, "supports", (key: string, value?: string) =>
					value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
				);
			}
			const list = await openList(page, 30);
			const pane = list.parentElement!.parentElement!;
			const quiet = () => new Promise((done) => setTimeout(done, 350));
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -700 }));
			list.scrollTop -= 700;
			list.dispatchEvent(new Event("scroll"));
			await quiet();
			const view = list.getBoundingClientRect().top;
			const row = [...list.querySelectorAll("[data-row-key]")].find(
				(each) => each.getBoundingClientRect().top > view,
			)!;
			const before = row.getBoundingClientRect().top;
			const shown = pane.style.display;
			pane.style.display = "none";
			window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
			await quiet();
			pane.style.display = shown;
			await quiet();
			assert.ok(document.querySelector("[data-transcript-to-end][data-shown]") !== null, "still away from the end");
			assert.ok(
				Math.abs(row.getBoundingClientRect().top - before) < 2,
				`moved ${row.getBoundingClientRect().top - before} px`,
			);
		});

	for (const fallback of [false, true]) {
		it(`follows an End key's exact landing before growth (${fallback ? "fallback" : "browser anchoring"})`, async (t) => {
			const page = await componentPage({ builtIns: [] });
			if (fallback) {
				const supports = CSS.supports.bind(CSS);
				t.mock.method(CSS, "supports", (key: string, value?: string) =>
					value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
				);
			}
			const list = await openList(page);
			const answer = list.querySelector<HTMLElement>('[data-row-key="answer"] > div')!;
			const away = () => document.querySelector("[data-transcript-to-end][data-shown]") !== null;
			const end = () => list.scrollHeight - list.clientHeight;
			const move = (top: number) => {
				list.scrollTop = top;
				list.dispatchEvent(new Event("scroll"));
			};
			const grow = () =>
				new Promise<void>((done) => {
					const watch = new ResizeObserver(() => {
						watch.disconnect();
						done();
					});
					watch.observe(answer);
					answer.style.height = `${answer.offsetHeight + 48}px`;
				});
			list.focus();
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -900 }));
			move(end() - 900);
			await waitFor(() => assert.ok(away()), { timeout: 3000 });
			const key = (key: string) =>
				list.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true, cancelable: true }));
			// A PageDown that stopped short of the end isn't a landing.
			key("PageDown");
			const before = end();
			await grow();
			move(before - 120);
			await new Promise<void>((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve())));
			assert.ok(away(), "still short");
			const old = end();
			assert.ok(key("End"), "the browser handles End");
			await grow();
			move(old - 60);
			await grow();
			move(old);
			await waitFor(() => assert.ok(!away() && list.scrollTop === end(), "followed past the old end"), {
				timeout: 3000,
			});
		});
	}
});

/** An answer being written, `older` settled messages above it; with any of those it is over. */
async function openList(page: Awaited<ReturnType<typeof componentPage>>, older = 0) {
	page.render(
		<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
			<PlainList
				rows={[{ key: "edge" }, ...Array.from({ length: older }, (_, n) => ({ key: `${n}` })), { key: "answer" }]}
				renderRow={({ key }) => (
					<div style={{ height: key === "answer" ? (older === 0 ? 2000 : 300) : key === "edge" ? 32 : 120 }} />
				)}
				anchorOf={(row) => row.key}
				anchorAliasOf={() => undefined}
				restoreAnchor={() => false}
				deferEarlier={false}
				earlier={false}
				growing={older === 0}
				onEarlier={() => {}}
				toEndLabel="Scroll to the end"
			/>
		</div>,
	);
	await page.loaded();
	return document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
}
