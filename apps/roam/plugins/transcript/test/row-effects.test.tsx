// Count the animations and touch targets in a long transcript in Chromium. A code block's six scroll
// timelines used to outlive its trip through the viewport, even if its code never overflowed.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { waitFor } from "@testing-library/dom";
import { transcriptPage } from "./transcript-page.tsx";

describe("the transcript's edge fades", () => {
	it("leaves Elanor's animations alone in Chromium, even on a block that fits", async () => {
		const { show, page, probe } = await transcriptPage({ name: "Code", viewport: PHONE }, async () => ({}));
		await (await probe()).stream({ text: "~~~\nshort\n~~~", deltas: 1 }, context);
		show();
		await page.loaded();
		const box = document.querySelector("[data-transcript-markdown] pre")!.parentElement!;
		assert.equal(box.scrollWidth, box.clientWidth);
		assert.equal(
			getComputedStyle(box.closest("[data-code-snippet]")!.querySelector("button")!).touchAction,
			"manipulation",
		);
		assert.ok(box.getAnimations().length > 0, "Elanor's own scroll timelines");
		assert.ok(
			document.querySelector("[data-transcript-fades], [data-transcript-fade]") === null,
			"neither the mark nor a fade of the transcript's own",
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

			// One button left with a touch-action keeps WebKit tracking touch regions.
			const copy = answer.querySelector("[data-code-snippet] button")!;
			const ticker = list.querySelector("[data-transcript-activity][data-turnable]")!;
			assert.equal(getComputedStyle(copy).touchAction, viewport.phone ? "manipulation" : "auto", "tap on Copy");
			assert.equal(getComputedStyle(ticker).touchAction, viewport.phone ? "pan-x pinch-zoom" : "auto", "turn steps");
			if (!viewport.phone) {
				const targets = [...list.querySelectorAll("*")].filter((el) => getComputedStyle(el).touchAction !== "auto");
				assert.deepEqual(
					targets.map((el) => el.className),
					[],
					"no touch regions anywhere in the list",
				);
			}

			// Leave these wide scrollers behind, then return to them.
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -5000 }));
			list.scrollTop -= list.clientHeight * 4;
			await waitFor(() => {
				assert.ok(answer.getBoundingClientRect().top > list.getBoundingClientRect().bottom + list.clientHeight);
				assert.equal(wide.getAnimations().length + table.getAnimations().length, 0, "both fades stopped");
			});
			list.scrollTop = list.scrollHeight;
			await waitFor(() => {
				assert.ok(wide.getAnimations().length > 0 && table.getAnimations().length > 0, "both fades back");
			});
		});
	}
});
