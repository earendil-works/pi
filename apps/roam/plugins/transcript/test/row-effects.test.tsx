// Count the animations and touch targets in a long transcript in Chromium. A code block's six scroll
// timelines used to outlive its trip through the viewport, even if its code never overflowed.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { transcriptPage } from "./transcript-page.tsx";

describe("the transcript's edge fades and touch targets", () => {
	it("leaves Elanor's animations alone in Chromium, even on a block that fits", async () => {
		const { show, page, probe } = await transcriptPage({ name: "Code", viewport: PHONE }, async () => ({}));
		await (await probe()).stream({ text: "~~~\nshort\n~~~", deltas: 1 }, context);
		show();
		await page.loaded();
		const box = document.querySelector("[data-transcript-markdown] pre")!.parentElement!;
		assert.equal(box.scrollWidth, box.clientWidth);
		assert.ok(box.getAnimations().length > 0, "Elanor's own scroll timelines");
		assert.ok(
			document.querySelector("[data-transcript-fades], [data-transcript-fade]") === null,
			"no override on the scroller or its Markdown",
		);
	});

	for (const viewport of [DESKTOP, PHONE]) {
		it(`in WebKit keeps only the ones near the reader on a ${viewport.phone ? "phone" : "desktop"}`, async (t) => {
			const supports = CSS.supports.bind(CSS);
			t.mock.method(CSS, "supports", (key: string, value?: string) =>
				value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
			);
			const { show, page, reader, probe } = await transcriptPage({ name: "Long chat", viewport }, async () => ({}));
			const writer = await probe();
			await writer.seed({ from: reader, count: 48 }, context);
			const long = "x".repeat(240);
			await writer.stream(
				{
					text: ["~~~", "short", "~~~", "", "~~~", long, "~~~", "", "| Table |", "| --- |", `| ${long} |`].join(
						"\n",
					),
					deltas: 1,
				},
				context,
			);
			show();
			await page.loaded();
			const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
			const answer = list.querySelector("table")!.closest("[data-transcript-answer]")!;
			const code = answer.querySelectorAll("pre");
			const short = code[0]!.parentElement!;
			const wide = code[1]!.parentElement!;
			const table = answer.querySelector("table")!.parentElement!;
			await waitFor(() => {
				assert.ok(wide.scrollWidth > wide.clientWidth && wide.getAnimations().length > 0, "wide code fades");
				assert.ok(table.scrollWidth > table.clientWidth && table.getAnimations().length > 0, "wide table fades");
			});
			assert.ok(short.scrollWidth === short.clientWidth, "the short code fits");
			assert.equal(short.getAnimations().length, 0, "no animations where the code fits");
			const rows = [...list.querySelectorAll<HTMLElement>("[data-row-key]")];
			const before = list.getBoundingClientRect().top - 2 * list.clientHeight;
			const far = rows.filter((row) => row.getBoundingClientRect().bottom < before);
			const fades = far.flatMap((row) => [...row.querySelectorAll("[data-fade]")]);
			assert.ok(fades.length >= 3, "plenty of older code blocks");
			assert.equal(fades.flatMap((box) => box.getAnimations()).length, 0, "no scroll timelines in history");
			// As a line grows, its block starts fading without a scroll or a resize of the pane.
			code[0]!.style.minWidth = "2000px";
			await waitFor(() => assert.ok(short.getAnimations().length > 0, "wide now"));
			code[0]!.style.removeProperty("min-width");
			await waitFor(() => assert.equal(short.getAnimations().length, 0, "fits again"));

			const touch = (element: Element) => getComputedStyle(element).touchAction;
			const distant = far.flatMap((row) => [...row.querySelectorAll("*")]);
			assert.ok(distant.filter((element) => element.matches("button")).length > 10, "older buttons");
			assert.equal(distant.filter((element) => touch(element) !== "auto").length, 0, "no distant touch regions");
			const copy = answer.querySelector("[data-code-snippet] button")!;
			assert.equal(touch(copy), viewport.phone ? "manipulation" : "auto", "tap on Copy");

			// Leave these wide scrollers behind, then return to them.
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -5000 }));
			list.scrollTop -= list.clientHeight * 4;
			await waitFor(() => {
				assert.ok(answer.getBoundingClientRect().top > list.getBoundingClientRect().bottom + list.clientHeight);
				assert.equal(wide.getAnimations().length + table.getAnimations().length, 0, "both fades stopped");
				assert.equal(touch(copy), "auto", "no touch region left by Copy");
			});
			const ticker = list.querySelector("[data-transcript-activity][data-turnable]")!;
			ticker.scrollIntoView({ block: "center" });
			await waitFor(() =>
				assert.equal(touch(ticker), viewport.phone ? "pan-x pinch-zoom" : "auto", "turn the steps"),
			);
			list.scrollTop = list.scrollHeight;
			await waitFor(() => {
				assert.ok(wide.getAnimations().length > 0 && table.getAnimations().length > 0, "both fades back");
				assert.equal(touch(copy), viewport.phone ? "manipulation" : "auto", "tap on Copy again");
			});
		});
	}
});
