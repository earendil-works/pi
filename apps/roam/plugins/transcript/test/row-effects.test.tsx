// Count the animations and touch targets in a long transcript in Chromium. A code block's six scroll
// timelines used to outlive its trip through the viewport, even if its code never overflowed.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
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
			document.querySelector("[data-transcript-fades], [data-transcript-fade], [data-row-layer]") === null,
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
			if (viewport.phone) {
				assert.ok(list.querySelector("[data-row-layer]") === null, "no layers on a touch device");
			} else {
				const targets = [...list.querySelectorAll("*")].filter((el) => getComputedStyle(el).touchAction !== "auto");
				assert.deepEqual(
					targets.map((el) => el.className),
					[],
					"no touch regions anywhere in the list",
				);
			}

			// Leave these wide scrollers behind. The reader still moving, a change of
			// which blocks fade waits, even if the blocks have crossed the observer's edge.
			list.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
			list.dispatchEvent(new WheelEvent("wheel", { deltaY: -5000 }));
			list.scrollTop -= list.clientHeight * 4;
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			assert.ok(wide.getAnimations().length > 0 && table.getAnimations().length > 0, "no switches while moving");
			window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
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

describe("the transcript's row layers", () => {
	it("in WebKit paints short settled rows near the reader separately on a desktop", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const { show, page, reader, probe } = await transcriptPage(
			{ name: "Layers", viewport: DESKTOP },
			async () => ({}),
		);
		const writer = await probe();
		await writer.seed({ from: reader, count: 72 }, context);
		await writer.say({ from: reader, text: "What moved?" }, context);
		const answer = { text: "The view.", startedAt: ids.epochMs(777), deltas: 1 };
		await writer.stream({ ...answer, commit: false }, context);
		show();
		await page.loaded();
		const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const live = '[data-row-key="a:777"]';
		await waitFor(() => assert.ok(list.querySelector(live) !== null, "answer here"), { timeout: 5000 });
		const last = list.querySelector<HTMLElement>(live)!;
		const question = last.previousElementSibling!;
		const layer = (row: Element) => getComputedStyle(row).willChange === "transform";
		await waitFor(() => assert.ok(layer(question), "the question has its own layer"), { timeout: 5000 });
		assert.ok(last.querySelector('[data-transcript-answer="note"]') !== null, "answer being written");
		assert.ok(!layer(last), "not while streaming");

		// Same row wrapper, committed. Opening a long fold in it and closing it again needs no scroll.
		await writer.stream(answer, context);
		await waitFor(() => assert.ok(layer(last), "committed"), { timeout: 5000 });
		assert.equal(getComputedStyle(last).overflow, "clip");
		last.style.minHeight = "1400px";
		await waitFor(() => assert.ok(!layer(last), "too tall to paint whole"), { timeout: 5000 });
		last.style.removeProperty("min-height");
		await waitFor(() => assert.ok(layer(last), "small again"), { timeout: 5000 });

		const top = list.getBoundingClientRect().top;
		const earlier = [...list.querySelectorAll<HTMLElement>("[data-row-key]")]
			.reverse()
			.find(
				(row) =>
					row.getBoundingClientRect().bottom < top - 5 * list.clientHeight &&
					row.querySelector("[data-transcript-answer]"),
			)!;
		assert.ok(!layer(earlier), "not in distant history");
		list.dispatchEvent(new WheelEvent("wheel", { deltaY: -5000 }));
		earlier.scrollIntoView({ block: "center" });
		await waitFor(
			() => {
				assert.ok(layer(earlier), "now visible");
				assert.ok(!layer(last), "no longer nearby");
			},
			{ timeout: 5000 },
		);
		last.scrollIntoView({ block: "end" });
		await waitFor(
			() => {
				assert.ok(layer(last), "returned");
				assert.ok(!layer(earlier), "left behind");
			},
			{ timeout: 5000 },
		);
	});
});
