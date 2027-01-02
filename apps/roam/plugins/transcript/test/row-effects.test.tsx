// Count the layers, animations and touch targets in a long transcript in Chromium. A code block's six scroll
// timelines used to outlive its trip through the viewport, even if its code never overflowed.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PlainList } from "../list/plain-list.tsx";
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
			const scrolled = performance.now();
			list.scrollTop -= list.clientHeight * 4;
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			assert.ok(wide.getAnimations().length > 0 && table.getAnimations().length > 0, "no switches while moving");
			const switches: number[] = [];
			let firstSwitch: number | undefined;
			const switched = new MutationObserver((changes) => {
				firstSwitch ??= performance.now();
				switches.push(changes.length);
			});
			for (const box of [wide, table])
				switched.observe(box, { attributes: true, attributeFilter: ["data-transcript-fade"] });
			t.after(() => switched.disconnect());
			window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
			await waitFor(() => {
				assert.ok(answer.getBoundingClientRect().top > list.getBoundingClientRect().bottom + list.clientHeight);
				assert.equal(wide.getAnimations().length + table.getAnimations().length, 0, "both fades stopped");
			});
			assert.deepEqual(switches, [1, 1], "the code and table stopped fading separately");
			assert.ok(firstSwitch !== undefined && firstSwitch - scrolled >= 350, "a short pause is not rest");
			list.scrollTop = list.scrollHeight;
			await waitFor(() => {
				assert.ok(wide.getAnimations().length > 0 && table.getAnimations().length > 0, "both fades back");
			});
		});
	}
});

describe("the transcript's row layers", () => {
	it("holds layers during a slow read or selection, paints ahead on a flick and releases in fours at rest", async (t) => {
		const page = await componentPage({ builtIns: [], viewport: DESKTOP });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, width: 800, display: "flex", flexDirection: "column" }}>
				<PlainList
					rows={Array.from({ length: 30 }, (_, i) => ({ key: String(i) }))}
					renderRow={({ key }) => <div style={{ height: 160 }}>Message {key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					settled={() => true}
					deferEarlier={false}
					earlier={false}
					growing={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const rows = [...list.querySelectorAll<HTMLElement>("[data-row-key]")];
		assert.equal(rows.length, 30);
		const marked = () => rows.flatMap((row, i) => (row.hasAttribute("data-row-layer") ? [i] : []));
		const atRest = () => {
			const view = list.getBoundingClientRect();
			const band = rows.flatMap((row, i) => {
				const box = row.getBoundingClientRect();
				return box.bottom >= view.top - 3 * view.height && box.top <= view.bottom + 3 * view.height ? [i] : [];
			});
			return waitFor(() => assert.deepEqual(marked(), band, "only rows within three views"), { timeout: 5000 });
		};
		// Read the marks at the end of the frame handling each scroll, before the next step.
		const up = (by: number) =>
			new Promise<void>((resolve) => {
				list.addEventListener("scroll", () => requestAnimationFrame(() => resolve()), { once: true });
				list.scrollTop -= by;
			});
		const selection = document.getSelection()!;
		const select = (from: number, to: number) =>
			new Promise<void>((resolve) => {
				document.addEventListener("selectionchange", () => resolve(), { once: true });
				selection.setBaseAndExtent(rows[from]!, 0, rows[to]!, 1);
			});
		await atRest();
		const initial = marked();
		let peak = 0;
		const switches = new MutationObserver((changes) => {
			peak = Math.max(peak, changes.length);
		});
		switches.observe(list, { subtree: true, attributes: true, attributeFilter: ["data-row-layer"] });
		// Hold the mouse down so even a delayed frame isn't rest.
		list.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
		try {
			await up(160);
			await up(140);
			assert.deepEqual(marked(), initial, "no switches while reading slowly");

			await up(800);
			const flick = marked();
			const added = flick.filter((i) => !initial.includes(i));
			assert.equal(added.length, 4, "four new layers");
			assert.ok(
				added.every((i) => rows[i]!.getBoundingClientRect().bottom <= list.getBoundingClientRect().top),
				"all ahead",
			);
			assert.deepEqual(flick.slice(4), initial, "none released");

			await select(4, 25);
			await up(650);
			assert.deepEqual(marked(), flick, "none switched under the selection");
			await select(4, 4);
			await up(500);
			assert.ok(marked().length > flick.length, "promotions resumed with just one row selected");

			// A 2x display at 200% page zoom. The layers already added cost four times as much too.
			const ratio = Object.getOwnPropertyDescriptor(window, "devicePixelRatio")!;
			Object.defineProperty(window, "devicePixelRatio", { value: 4, configurable: true });
			t.after(() => {
				Object.defineProperty(window, "devicePixelRatio", ratio);
			});
			for (let i = 0; i < 5; i++) await up(500);
			const box = rows[0]!.getBoundingClientRect();
			const pixels = box.width * box.height * 4 ** 2;
			const count = marked().length - initial.length;
			assert.equal(count, Math.ceil((32 * 1024 * 1024) / pixels), "at most one row past 32 megapixels");

			window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
			await atRest();
			assert.ok(peak <= 4, `switched ${peak} layers at once`);
		} finally {
			switches.disconnect();
			selection.removeAllRanges();
		}
	});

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

		// A plugin can put the gap between messages in a margin instead. A clip
		// at the button's edge would lose the focus ring on Copy and Quote.
		last.style.paddingBlockEnd = "0";
		await waitFor(() => assert.equal(getComputedStyle(last).overflow, "visible", "room for focus"), {
			timeout: 5000,
		});
		last.style.removeProperty("padding-block-end");
		await waitFor(() => assert.ok(layer(last), "padding restored"), { timeout: 5000 });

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

	// One tall row has no layer of its own: a hard flick down onto a long answer being written showed it empty.
	it("in WebKit gives the finished blocks of an answer being written, or too tall, a layer each", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const { show, page, reader, probe } = await transcriptPage(
			{ name: "Blocks", viewport: DESKTOP },
			async () => ({}),
		);
		const writer = await probe();
		await writer.say({ from: reader, text: "What moved?" }, context);
		const paragraphs = (count: number) =>
			Array.from(
				{ length: count },
				(_, i) => `Paragraph ${i}: the theme moved to src/ui/, two scripts imported it.`,
			);
		const answer = (count: number) => ({
			text: paragraphs(count).join("\n\n"),
			startedAt: ids.epochMs(777),
			deltas: 1,
		});
		await writer.stream({ ...answer(6), commit: false }, context);
		show();
		await page.loaded();
		const row = () => document.querySelector<HTMLElement>('[data-row-key="a:777"]')!;
		const blocks = () => [...row().querySelectorAll("[data-transcript-markdown] > * > *")];
		const layered = () => blocks().filter((block) => getComputedStyle(block).willChange === "transform").length;
		await waitFor(() => assert.equal(blocks().length, 6), { timeout: 5000 });
		await waitFor(() => assert.equal(layered(), 4, "all but the two still changing"), { timeout: 5000 });
		await writer.stream({ ...answer(9), commit: false }, context);
		await waitFor(() => assert.equal(blocks().length, 9), { timeout: 5000 });
		await waitFor(() => assert.equal(layered(), 7, "the ones done since too"), { timeout: 5000 });
		assert.ok(!row().hasAttribute("data-row-layer"), "the row itself has none");

		// Selected from one paragraph into another: nothing switches under it.
		const selection = document.getSelection()!;
		selection.setBaseAndExtent(blocks()[1]!, 0, blocks()[3]!, 1);
		await new Promise((done) => setTimeout(done, 50));
		await writer.stream({ ...answer(12), commit: false }, context);
		await waitFor(() => assert.equal(blocks().length, 12), { timeout: 5000 });
		await new Promise((done) => setTimeout(done, 600));
		assert.equal(layered(), 7, "held under a selection");
		selection.removeAllRanges();
		await waitFor(() => assert.equal(layered(), 10, "once it is gone"), { timeout: 5000 });

		// Done and short enough: one layer for all of it.
		await writer.stream(answer(12), context);
		await waitFor(() => assert.ok(row().hasAttribute("data-row-layer"), "one for the row"), { timeout: 5000 });
		assert.equal(layered(), 0, "none within it");
		// Too tall: its blocks again, and back.
		blocks()[0]!.setAttribute("style", "min-height: 1250px");
		await waitFor(() => assert.ok(!row().hasAttribute("data-row-layer"), "too tall for one"), { timeout: 5000 });
		await waitFor(() => assert.equal(layered(), 12, "a layer for each block"), { timeout: 5000 });
		blocks()[0]!.removeAttribute("style");
		await waitFor(() => assert.ok(row().hasAttribute("data-row-layer"), "one again"), { timeout: 5000 });
		assert.equal(layered(), 0);
	});
});
