// A row a plugin draws (`entryRenderer`; 44 of the 232 packages published by 2027-01-02) keeps what it holds as the reader
// scrolls far away and back: its elements are the same, its state too, an iframe in it (pi-roam-hunk, @howaboua's cards
// and mcp) isn't loaded again, what it draws outside the row stays, and a part with `position: fixed` stands in the
// window (@apoapostolov's genui shows a photo so, its inline-images a menu). Such a row is never cut, never set aside and
// never given another parent. In Chromium, and with Safari's path of the list on.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { componentOf, createPortal } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { ProbeNote } from "../../../test/plugins/transcript-probe/contract.ts";
import { AnswerFoot } from "../contract.web.ts";
import { transcriptPage } from "./transcript-page.tsx";

/** Says each of its loads to the page. */
const FRAME = "<script>parent.postMessage('card frame loaded', '*')</script>";

/**
 * A plugin's card: it counts presses, holds a frame and draws a part outside its row. In the row and fixed in the window:
 * a menu at a point (as @apoapostolov/pi-roam-inline-images 1.0.1, `imagemenu.module.css`) and, once asked for, a photo
 * over the whole page (as @apoapostolov/pi-roam-genui 1.1.3, `.lightbox`).
 */
function Card() {
	const [count, setCount] = useState(0);
	const [photo, showPhoto] = useState(false);
	return (
		<div data-card="" style={{ height: 140 }}>
			<button data-card-button="" onClick={() => setCount((was) => was + 1)} type="button">
				{count}
			</button>
			<iframe srcDoc={FRAME} style={{ display: "block", height: 40 }} title="A plugin's frame" />
			<div
				data-card-menu=""
				style={{ position: "fixed", zIndex: 2000, top: 12, left: 34, width: 220, height: 40 }}
			/>
			<button data-card-show="" onClick={() => showPhoto(true)} type="button">
				photo
			</button>
			{photo ? (
				<div
					data-card-photo=""
					role="dialog"
					aria-label="Photo"
					style={{ position: "fixed", zIndex: 1000, inset: 0 }}
				>
					<button type="button" onClick={() => showPhoto(false)}>
						Close
					</button>
				</div>
			) : null}
			{createPortal(<p data-card-outside="">{count}</p>, document.body)}
		</div>
	);
}

/** Before the probe's own renderer by its name, so the page draws its notes with `Card`. */
const card = {
	name: "a-plugins-card",
	facet: defineFacet((_host, self) => entryRenderer(self, ProbeNote, Card)),
};

const one = (selector: string) => document.querySelector<HTMLElement>(selector);

function safari(t: it.TestContext) {
	const supports = CSS.supports.bind(CSS);
	t.mock.method(CSS, "supports", (key: string, value?: string) =>
		value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
	);
}

for (const engine of ["Chromium", "Safari's path"] as const)
	describe(`a row a plugin draws (${engine})`, () => {
		async function opened(t: it.TestContext) {
			if (engine !== "Chromium") safari(t);
			let loads = 0;
			const heard = (event: MessageEvent) => {
				if (event.data === "card frame loaded") loads++;
			};
			window.addEventListener("message", heard);
			t.after(() => window.removeEventListener("message", heard));
			const viewport = { ...DESKTOP, height: 420 };
			// The card's renderer stands before the probe's for the same kind: the page reports the two.
			const expectErrors = "two renderers for the probe's note";
			const world = await transcriptPage(
				{ name: "Cards", viewport, facets: [card], expectErrors },
				async () => ({}),
			);
			const writer = await world.probe();
			await writer.seed({ from: world.reader, count: 24 }, context);
			await writer.note({ from: "ci", text: "a card" }, context);
			await writer.seed({ from: world.reader, count: 60 }, context);
			world.show();
			await world.page.loaded();
			const list = one("[data-transcript-scroller]")!;
			// Up to the card, a view at a time, as a reader goes.
			await waitFor(
				() => {
					if (one("[data-card]") === null) list.scrollTop -= list.clientHeight;
					assert.ok(one("[data-card]") !== null, "the card's row drawn");
				},
				{ timeout: 20000, interval: 60 },
			);
			const row = one("[data-card]")!.closest<HTMLElement>("[data-row-key]")!;
			row.scrollIntoView({ block: "center" });
			await waitFor(() => assert.equal(loads, 1, "its frame loaded"), { timeout: 5000 });
			return { list, row, loads: () => loads };
		}

		/** Far down and back: past what the list sets aside at rest (ten views), and a rest there. */
		async function awayAndBack(list: HTMLElement, row: HTMLElement) {
			list.scrollTop += 14 * list.clientHeight;
			await new Promise((resolve) => setTimeout(resolve, 900));
			const view = list.getBoundingClientRect();
			assert.ok(row.getBoundingClientRect().bottom < view.top - 11 * view.height, "the row lies far above");
			row.scrollIntoView({ block: "center" });
			await new Promise((resolve) => setTimeout(resolve, 400));
		}

		it("keeps its elements, its state, its frame and what it draws outside", async (t) => {
			const { list, row, loads } = await opened(t);
			const button = one("[data-card-button]")!;
			const [frame, parent] = [one("[data-card] iframe"), row.parentElement];
			button.click();
			button.click();
			await waitFor(() => assert.equal(button.textContent, "2"));
			await awayAndBack(list, row);
			assert.ok(row.isConnected && row.parentElement === parent, "the row under the same parent");
			assert.ok(one("[data-card-button]") === button && one("[data-card] iframe") === frame, "the same elements");
			assert.equal(button.textContent, "2", "its state");
			assert.equal(loads(), 1, "its frame not loaded again");
			assert.equal(one("[data-card-outside]")?.textContent, "2", "what it draws outside the row");
		});

		// In Chromium a row contains its layout since 1.12.0 (`content-visibility`), so a fixed part counts from the row there.
		if (engine !== "Chromium")
			it("has a fixed part stand in the window, over every other row", async (t) => {
				const { list, row } = await opened(t);
				const placed = () => {
					const { top, left } = one("[data-card-menu]")!.getBoundingClientRect();
					assert.deepEqual({ top, left }, { top: 12, left: 34 }, "the menu at its point");
				};
				placed();
				await awayAndBack(list, row);
				placed();
				const column = list.firstElementChild!;
				const before = row.getBoundingClientRect().top;
				one("[data-card-show]")!.click();
				await waitFor(() => assert.ok(one("[data-card-photo]") !== null));
				const photo = one("[data-card-photo]")!;
				const { top, left, width, height } = photo.getBoundingClientRect();
				assert.deepEqual(
					[top, left, width, height],
					[0, 0, innerWidth, innerHeight],
					"the photo over the whole page",
				);
				// Over the rows before and after it and the to-end button. Wait for
				// the list's frame after the press, not merely for the popup's mount.
				await waitFor(
					() => assert.equal(getComputedStyle(column).willChange, "auto", "the popup outside the layers"),
					{ timeout: 3000 },
				);
				const view = list.getBoundingClientRect();
				for (const y of [view.top + 30, row.getBoundingClientRect().top + 70, view.bottom - 30])
					assert.ok(document.elementFromPoint(view.left + view.width / 2, y) === photo, `nothing over it at ${y}`);
				const arrow = one("[data-transcript-to-end] button")!.getBoundingClientRect();
				assert.ok(
					document.elementFromPoint(arrow.left + arrow.width / 2, arrow.top + arrow.height / 2) === photo,
					"over the arrow",
				);
				one("[data-card-photo] button")!.click();
				await waitFor(
					() => assert.equal(getComputedStyle(column).willChange, "opacity", "the column has its layer back"),
					{ timeout: 3000 },
				);
				assert.equal(row.getBoundingClientRect().top, before, "the reader hasn't moved");
			});
	});

/** The context menu from a plugin's AnswerFoot in a long answer, in a layer of its own. */
function Pictures() {
	const [open, show] = useState(false);
	return (
		<div data-pictures="">
			<div role="menu" aria-label="Pictures">
				<button
					type="button"
					role="menuitem"
					onContextMenu={(event) => {
						event.preventDefault();
						show(true);
					}}
				>
					Image
				</button>
			</div>
			{open ? (
				<div
					data-image-menu=""
					role="menu"
					style={{ position: "fixed", zIndex: 2000, top: 12, left: 34, width: 220, height: 180 }}
				>
					<button type="button" role="menuitem" onClick={() => show(false)}>
						Close
					</button>
				</div>
			) : null}
		</div>
	);
}

it("keeps a plugin's menu over the other parts of a long answer in Safari", async (t) => {
	safari(t);
	const world = await transcriptPage(
		{
			name: "Pictures",
			viewport: { ...DESKTOP, height: 420 },
			components: [componentOf(AnswerFoot, Pictures, { replaces: true })],
		},
		async () => ({}),
	);
	const text = Array.from(
		{ length: 36 },
		(_, index) => `Section ${index}. A long answer with a menu on its last picture and a block of text before it.`,
	).join("\n\n");
	await (await world.probe()).stream({ text, deltas: 1 }, context);
	world.show();
	await world.page.loaded();
	const list = one("[data-transcript-scroller]")!;
	const foot = one("[data-pictures]")!;
	const layer = foot.parentElement!;
	assert.equal(getComputedStyle(layer).willChange, "opacity", "the long answer's foot has its own layer");
	const answer = one("[data-transcript-markdown]")!;
	assert.ok(answer.childElementCount > 1, "the answer has several parts");
	const before = list.scrollTop;
	foot.querySelector("button")!.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, cancelable: true }));
	await waitFor(() => assert.equal(getComputedStyle(layer).willChange, "auto", "the foot outside its layer"), {
		timeout: 3000,
	});
	const menu = one("[data-image-menu]")!;
	const { top, left } = menu.getBoundingClientRect();
	assert.deepEqual({ top, left }, { top: 12, left: 34 }, "menu at the point in the window");
	assert.ok(document.elementFromPoint(130, 100) === menu, "above earlier rows");
	assert.equal(getComputedStyle(answer.lastElementChild!).willChange, "opacity", "the other layers stay");
	menu.querySelector("button")!.click();
	await waitFor(() => assert.equal(getComputedStyle(layer).willChange, "opacity", "the foot layered again"), {
		timeout: 3000,
	});
	assert.equal(list.scrollTop, before, "where the reader left it");
});
