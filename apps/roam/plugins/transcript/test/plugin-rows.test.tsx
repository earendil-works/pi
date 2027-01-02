// A row a plugin draws (`entryRenderer`; 44 of the 232 packages published by 2027-01-02) keeps what it holds as the reader
// scrolls far away and back: its elements are the same, its state too, an iframe in it (pi-roam-hunk, @howaboua's cards
// and mcp) isn't loaded again, and what it draws outside the row stays. Such a row is never cut, never set
// aside and never given another parent. In Chromium, and with Safari's path of the list on.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { createPortal } from "@earendil-works/pi-roam/v1/web";
import { entryRenderer } from "@earendil-works/pi-roam/v1/web/transcript";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";
import { ProbeNote } from "../../../test/plugins/transcript-probe/contract.ts";
import { transcriptPage } from "./transcript-page.tsx";

/** Says each of its loads to the page. */
const FRAME = "<script>parent.postMessage('card frame loaded', '*')</script>";

/**
 * A plugin's card: it counts presses, holds a frame and draws a part outside its row.
 */
function Card() {
	const [count, setCount] = useState(0);
	return (
		<div data-card="" style={{ height: 140 }}>
			<button data-card-button="" onClick={() => setCount((was) => was + 1)} type="button">
				{count}
			</button>
			<iframe srcDoc={FRAME} style={{ display: "block", height: 40 }} title="A plugin's frame" />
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

for (const engine of ["Chromium", "Safari's path"] as const)
	describe(`a row a plugin draws (${engine})`, () => {
		async function opened(t: it.TestContext) {
			if (engine !== "Chromium") {
				const supports = CSS.supports.bind(CSS);
				t.mock.method(CSS, "supports", (key: string, value?: string) =>
					value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
				);
			}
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
	});
