// Count the layers, animations and touch targets in a long transcript in Chromium. A code block's six scroll
// timelines used to outlive its trip through the viewport, even if its code never overflowed.

// roam-test: plugins test/plugins/transcript-probe

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { AnswerParts } from "../answer-markdown.tsx";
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
			document.querySelector("[data-transcript-fades], [data-transcript-fade], [data-layered]") === null,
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
	for (const viewport of [DESKTOP, PHONE]) {
		it(`in WebKit leaves no loose rows, keeps focused and selected rows intact, and wakes the rest on a ${viewport.phone ? "phone" : "desktop"}`, async (t) => {
			const supports = CSS.supports.bind(CSS);
			t.mock.method(CSS, "supports", (key: string, value?: string) =>
				value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
			);
			const page = await componentPage({ builtIns: [], viewport });
			page.render(
				<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
					<PlainList
						rows={Array.from({ length: 30 }, (_, i) => ({ key: i === 0 ? "edge" : String(i) }))}
						renderRow={({ key }) => (
							<div style={{ height: 284, userSelect: "text" }}>
								Message {key}
								{key === "19" || key === "26" ? <button type="button">Focus</button> : null}
								{key === "20" ? (
									<button type="button" disabled>
										Off
									</button>
								) : null}
								{key === "21" ? (
									<button type="button" tabIndex={-1}>
										Passed over
									</button>
								) : null}
							</div>
						)}
						anchorOf={(row) => row.key}
						anchorAliasOf={() => undefined}
						restoreAnchor={() => false}
						settled={(row) => row.key !== "29"}
						mayRest={(row) => row.key !== "3"}
						ownLayer={(row) => row.key === "17"}
						deferEarlier={false}
						earlier={false}
						growing={true}
						onEarlier={() => {}}
						toEndLabel="Scroll to the end"
					/>
				</div>,
			);
			await page.loaded();
			const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
			const rows = [...list.querySelectorAll<HTMLElement>("[data-row-key]")];
			assert.equal(rows.length, 30);
			const layer = (node: Element) => getComputedStyle(node).willChange === "opacity";
			assert.ok(layer(list.firstElementChild!), "the column has its own layer");
			await waitFor(() => assert.ok(layer(rows[19]!), "a tall sheet splits into row layers"), { timeout: 5000 });
			assert.ok(layer(rows[0]!.assignedSlot!.parentElement!), "the edge has its own layer");
			for (const row of rows.slice(1))
				assert.ok(layer(row.assignedSlot!.parentElement!), "even a growing row lies in a layer");
			const spare = (row: HTMLElement) => row.hasAttribute("data-spare");
			const far = rows[2]!;
			await waitFor(() => assert.ok(spare(far), "the far row gave up its elements"), { timeout: 5000 });
			assert.equal(far.textContent, "Message 2", "still searchable");
			assert.equal(far.childElementCount, 0);
			assert.ok(!spare(rows[3]!), "a settled row that must keep its state");
			assert.equal(rows[17]!.assignedSlot!.parentElement!.childElementCount, 1, "the large block starts alone");
			const height = list.scrollHeight;
			const button = rows[19]!.querySelector("button")!;
			button.focus({ preventScroll: true });
			assert.ok(document.activeElement === button, "button focused before the scroll");
			const selection = document.getSelection()!;
			t.after(() => selection.removeAllRanges());
			const start = rows[22]!.firstElementChild!;
			const end = rows[25]!.firstElementChild!;
			selection.setBaseAndExtent(start, 0, end, end.childNodes.length);
			assert.ok(rows[22]!.assignedSlot!.parentElement !== rows[25]!.assignedSlot!.parentElement, "across sheets");
			const selected = selection.toString();
			assert.ok(selected.includes("Message 22") && selected.includes("Message 25"), selected);
			const held = rows.slice(22, 26).map((row) => [row.firstElementChild, row.assignedSlot, layer(row)]);
			const kept = rows[20]!.firstElementChild;
			assert.ok(kept !== null, "row seven views away still awake");
			list.dispatchEvent(new PointerEvent("pointerdown", { pointerType: "mouse" }));
			far.scrollIntoView({ block: "start" });
			await waitFor(() => assert.equal(far.firstElementChild?.textContent, "Message 2"), { timeout: 5000 });
			assert.ok(kept === rows[20]!.firstElementChild, "what the throw passed stays laid out");
			window.dispatchEvent(new PointerEvent("pointerup", { pointerType: "mouse" }));
			await waitFor(() => assert.ok(spare(rows[20]!), "other rows let go behind the reader"), { timeout: 5000 });
			await waitFor(() => assert.ok(!spare(rows[14]!), "eight views below the new place, ready again"), {
				timeout: 5000,
			});
			assert.equal(list.scrollHeight, height, "no height change through either swap");
			assert.ok(document.activeElement === button, "button still focused");
			assert.equal(getComputedStyle(rows[19]!).overflow, "visible", "the focus ring is never clipped");
			assert.equal(selection.toString(), selected);
			for (const [i, row] of rows.slice(22, 26).entries()) {
				assert.ok(row.firstElementChild === held[i]![0], "the selected contents stayed mounted");
				assert.ok(row.assignedSlot === held[i]![1], "the selected row kept its layer");
				assert.equal(layer(row), held[i]![2]);
			}
			assert.ok(!spare(rows[29]!), "never put away the live row");
			selection.selectAllChildren(list.firstElementChild!);
			await waitFor(() => assert.ok(!rows.some(spare), "Select all has all the real rows to copy"), {
				timeout: 5000,
			});
			selection.removeAllRanges();
			await waitFor(() => assert.ok(spare(rows[20]!) && spare(rows[26]!)), { timeout: 5000 });
			// A terminal and the composer's suggestions consume Tab, without moving focus.
			button.addEventListener("keydown", (event) => event.preventDefault(), { once: true });
			button.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true, cancelable: true }));
			assert.ok(spare(rows[20]!) && spare(rows[26]!), "a consumed Tab left the rows alone");
			list.dispatchEvent(new KeyboardEvent("keydown", { key: "Tab", bubbles: true }));
			assert.deepEqual(
				[20, 21, 26].map((at) => spare(rows[at]!)),
				[true, true, false],
				"only the row where the next Tab stops",
			);
			// Chromium's non-standard Find selects (the actual scroll is tested on WebKit).
			selection.removeAllRanges();
			const finder = window as typeof window & {
				find(text: string, match: boolean, backwards: boolean, wrap: boolean): boolean;
			};
			assert.ok(finder.find("Message 17", false, false, true), "Find through the sheets");
			assert.equal(selection.toString(), "Message 17");
		});
	}

	it("adds to a half-full sheet without assigning a connected slot", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const page = await componentPage({ builtIns: [] });
		const assign = HTMLSlotElement.prototype.assign;
		let connected = 0;
		t.mock.method(HTMLSlotElement.prototype, "assign", function (this: HTMLSlotElement, ...rows: (Element | Text)[]) {
			// Older engines can lose an assignment made before the first sheet goes in.
			if (!this.isConnected && rows[0] === document.querySelector('[data-row-key="17"]')) return;
			// One such assignment makes WebKit tear down all the column's renderers. In a long
			// conversation it reset a reader 24,500 px from the end back to zero in one frame.
			if (this.isConnected) connected++;
			assign.call(this, ...rows);
		});
		const messages = Array.from({ length: 18 }, (_, i) => ({ key: String(i) }));
		const draw = async (from: number) => {
			page.render(
				<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
					<PlainList
						rows={[{ key: "edge" }, ...messages.slice(from)]}
						renderRow={({ key }) => <p style={{ height: 140, userSelect: "text" }}>Message {key}</p>}
						anchorOf={(row) => row.key}
						anchorAliasOf={() => undefined}
						restoreAnchor={() => false}
						deferEarlier
						earlier={false}
						growing={false}
						onEarlier={() => {}}
						toEndLabel="Scroll to the end"
					/>
				</div>,
			);
			await page.loaded();
			await waitFor(() => assert.ok(document.querySelector(`[data-row-key="${from}"]`)), { timeout: 3000 });
		};
		await draw(4);
		const last = document.querySelector<HTMLElement>('[data-row-key="17"]')!;
		assert.ok(last.assignedSlot && last.offsetHeight > 0, "the last message showed on opening");
		connected = 0;
		const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		list.dispatchEvent(new WheelEvent("wheel", { deltaY: -1000 }));
		list.scrollTop = -1000;
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-to-end][data-shown]")), { timeout: 3000 });
		await draw(2);
		const row = document.querySelector<HTMLElement>('[data-row-key="2"]')!;
		const slot = row.assignedSlot!;
		const sheet = slot.parentElement;
		const y = row.getBoundingClientRect().top;
		await draw(0);
		assert.equal(connected, 0);
		assert.ok(row.assignedSlot === slot && row.isConnected, "the same row in the same slot");
		assert.ok(
			document.querySelector<HTMLElement>('[data-row-key="0"]')!.assignedSlot!.parentElement === sheet,
			"the new rows joined that sheet",
		);
		assert.equal(row.getBoundingClientRect().top, y, "still where the reader was");
	});

	it("adds and removes a bundle without changing the shadow root's own children", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const page = await componentPage({ builtIns: [] });
		// With one sheet per row, adding the 97th needs a second bundle.
		const rows = Array.from({ length: 98 }, (_, i) => ({ key: i === 0 ? "edge" : String(i) }));
		const draw = async (count: number) => {
			page.render(
				<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
					<PlainList
						rows={rows.slice(0, count + 1)}
						renderRow={({ key }) => <p>Message {key}</p>}
						anchorOf={(row) => row.key}
						anchorAliasOf={() => undefined}
						restoreAnchor={() => false}
						ownLayer={() => true}
						deferEarlier
						earlier={false}
						growing={false}
						onEarlier={() => {}}
						toEndLabel="Scroll to the end"
					/>
				</div>,
			);
			await page.loaded();
			await waitFor(() => assert.equal(document.querySelectorAll("[data-row-key]").length, count + 1));
		};
		await draw(1);
		const first = document.querySelector<HTMLElement>('[data-row-key="1"]')!;
		const shadow = first.parentElement!.shadowRoot!;
		let changes = 0;
		const observer = new MutationObserver((records) => {
			changes += records.length;
		});
		observer.observe(shadow, { childList: true });
		t.after(() => observer.disconnect());
		await draw(97);
		const last = document.querySelector<HTMLElement>('[data-row-key="97"]')!;
		const bundle = last.assignedSlot!.parentElement!.parentElement!;
		assert.ok(bundle !== first.assignedSlot!.parentElement!.parentElement && last.offsetHeight > 0, "a new bundle");
		await draw(1);
		assert.ok(!bundle.isConnected, "the new bundle left");
		assert.equal(changes + observer.takeRecords().length, 0, "the shadow root's own children never changed");
	});

	it("marks the row while any of its code blocks has several pieces", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const page = await componentPage({ builtIns: [] });
		const block = (lines: number) => `~~~\n${"code\n".repeat(lines)}~~~`;
		const draw = async (lines: number[]) => {
			page.render(
				<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
					<PlainList
						rows={[{ key: "edge" }, { key: "answer" }]}
						renderRow={({ key }) =>
							key === "edge" ? null : (
								<AnswerParts text={lines.map(block).join("\n\n")} writing reveal={undefined} />
							)
						}
						anchorOf={(row) => row.key}
						anchorAliasOf={() => undefined}
						restoreAnchor={() => false}
						deferEarlier
						earlier={false}
						growing
						onEarlier={() => {}}
						toEndLabel="Scroll to the end"
					/>
				</div>,
			);
			await page.loaded();
		};
		await draw([1]);
		const row = document.querySelector('[data-row-key="answer"]')!;
		const marks = () =>
			[...row.querySelectorAll("[data-code-snippet]")].map((snippet) => snippet.hasAttribute("data-split-code"));
		assert.deepEqual(marks(), [false]);
		assert.ok(!row.hasAttribute("data-split-code"));
		await draw([33, 65, 1]);
		assert.deepEqual(marks(), [true, true, false]);
		assert.ok(row.hasAttribute("data-split-code"));
		assert.equal(getComputedStyle(row).willChange, "opacity");
		await draw([33]);
		assert.deepEqual(marks(), [true]);
		assert.ok(row.hasAttribute("data-split-code"), "one left");
		await draw([1]);
		assert.deepEqual(marks(), [false]);
		assert.ok(!row.hasAttribute("data-split-code"), "the last one fits again");
	});

	it("keeps a streaming answer in the same layer through commit and a change of size", async (t) => {
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const { show, page, reader, probe } = await transcriptPage(
			{ name: "Layers", viewport: DESKTOP },
			async () => ({}),
		);
		const writer = await probe();
		await writer.seed({ from: reader, count: 12 }, context);
		await writer.say({ from: reader, text: "What moved?" }, context);
		const code = `const long = '${"x".repeat(160)}';`;
		const answer = {
			text: ["~~~ts", ...Array(65).fill(code), "~~~"].join("\n"),
			startedAt: ids.epochMs(777),
			deltas: 1,
		};
		await writer.stream({ ...answer, commit: false }, context);
		show();
		await page.loaded();
		const list = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const live = '[data-row-key="a:777"]';
		await waitFor(() => assert.ok(list.querySelector(live) !== null, "answer here"), { timeout: 5000 });
		const last = list.querySelector<HTMLElement>(live)!;
		const layer = last.assignedSlot!.parentElement!;
		assert.ok(last.querySelector('[data-transcript-answer="note"]') !== null, "answer being written");
		assert.equal(getComputedStyle(layer).willChange, "opacity");
		assert.equal(last.dataset.scrollAnchor, "a:777");
		await writer.stream(answer, context);
		await waitFor(() => assert.match(last.dataset.scrollAnchor!, /^entry:/, "committed"), {
			timeout: 5000,
		});
		assert.ok(list.querySelector(live) === last, "the live row stayed mounted");
		assert.ok(last.assignedSlot!.parentElement === layer, "the committed row kept its layer");
		// Back to the message while it was being written: the column still exposes
		// both anchors, and the same slot shows the row sought under its earlier name.
		const column = list.firstElementChild!;
		assert.ok(last.parentElement === column, "a child of the column");
		list.dataset.restoring = "";
		list.dataset.scrollWanted = "a:777";
		await waitFor(() => assert.ok(list.dataset.scrollWantedAt !== undefined), { timeout: 5000 });
		const alias = '[data-scroll-anchor="a:777"]';
		await waitFor(() => assert.ok(last.querySelector(alias)), { timeout: 5000 });
		assert.equal(
			Number(list.dataset.scrollWantedAt),
			Math.round(list.scrollTop + last.getBoundingClientRect().top - list.getBoundingClientRect().top),
			"the committed row at the saved anchor",
		);
		delete list.dataset.restoring;
		delete list.dataset.scrollWanted;
		await waitFor(() => assert.ok(!last.querySelector(alias)), { timeout: 5000 });
		assert.ok(last.assignedSlot!.parentElement === layer, "the layer after Back");
		const snippet = last.querySelector<HTMLElement>("[data-code-snippet]")!;
		const viewport = snippet.querySelector<HTMLElement>("[data-fade]")!;
		const pre = viewport.querySelector("pre")!;
		const pieces = [...pre.querySelectorAll("[data-code-piece]")];
		assert.equal(pieces.length, 3);
		assert.ok(pieces.every((piece) => getComputedStyle(piece).willChange === "transform"));
		const height = snippet.offsetHeight;
		await waitFor(() => assert.ok(viewport.hasAttribute("data-transcript-fade")), { timeout: 5000 });
		assert.equal(getComputedStyle(viewport).maskImage, "none", "no mask on the tall scroller");
		const rim = getComputedStyle(snippet, "::before");
		assert.ok(Number.parseFloat(rim.height) > 0);
		assert.equal(rim.borderTopLeftRadius, rim.height, "round upper corner");
		assert.equal(getComputedStyle(snippet, "::after").borderBottomRightRadius, rim.height, "round lower corner");
		assert.equal(getComputedStyle(snippet).clipPath, "none", "the button's target remains whole");
		assert.equal(getComputedStyle(pre, "::before").position, "sticky", "fade stays at the edge");
		// In the first and last few pixels of a sideways scroll, the fade
		// must be at the edge, not over the first or last letters.
		const edges = () => {
			const style = getComputedStyle(pre);
			assert.equal(getComputedStyle(pre, "::before").marginLeft, `-${style.paddingLeft}`, "left fade");
			assert.equal(getComputedStyle(pre, "::after").marginRight, `-${style.paddingRight}`, "right fade");
		};
		edges();
		snippet.dir = "rtl";
		edges();
		snippet.removeAttribute("dir");
		assert.ok(viewport.scrollWidth > viewport.clientWidth);
		viewport.scrollLeft = 100;
		assert.equal(viewport.scrollLeft, 100, "still scrolls horizontally");
		assert.equal(snippet.offsetHeight, height);
		last.style.minHeight = "2100px";
		last.style.paddingBlockEnd = "0";
		assert.equal(getComputedStyle(layer).willChange, "opacity");
		assert.equal(getComputedStyle(last).overflow, "visible", "room for focus when a plugin takes away padding");
	});
});
