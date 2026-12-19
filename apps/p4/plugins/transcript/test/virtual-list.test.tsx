// The transcript's virtual list on page stand-ins. Supplied row sizes pin coverage on jumps,
// paging and reflow, and keep a visible draft and live subscriptions through range changes.
// The list holds no frame after unmount. Real scrolling and paint stay in transcript-view.test.ts.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { afterEach, describe, it, type TestContext } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { conversationId } from "@earendil-works/p4/v1/harness";
import { ids, ROOT_CONVERSATION } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { fireEvent, waitFor } from "@testing-library/dom";
import { type ReactNode, useSyncExternalStore } from "react";
import { flushSync } from "react-dom";
import { collected } from "../../../test/until.ts";
import { SETTLE_MS } from "../list/gesture.ts";
import { KeptHeights } from "../list/heights.ts";
import { VirtualList } from "../list/virtual-list.tsx";
import { type AnyRow, scrollAnchor, scrollAnchorAlias } from "../rows.ts";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

/** A row of the list. */
type Row = { readonly key: string; readonly anchor?: string; readonly alias?: string | undefined };

/** A run with one committed thought, using the transcript's own scroll identity. */
function activity(key: string, id: number): Row {
	const entry = { kind: "pi.assistant", id: ids.entry(id), conversationId: conversationId(ROOT_CONVERSATION) };
	const row: AnyRow = {
		kind: "activity",
		key,
		steps: [{ kind: "thought", entry }],
		state: "settled",
		answeredAt: undefined,
	};
	return { key, anchor: scrollAnchor(row), alias: scrollAnchorAlias(row) };
}

const NO_ROWS: readonly Row[] = [];

/**
 * The frames requested while `run` runs, held back as a suspended frame queue holds them (by id, until cancelled); the
 * window's `cancelAnimationFrame` takes them out until `restore`.
 */
function heldFrames(run: () => void): { readonly held: ReadonlyMap<number, FrameRequestCallback>; restore(): void } {
	const held = new Map<number, FrameRequestCallback>();
	const request = window.requestAnimationFrame;
	const cancel = window.cancelAnimationFrame;
	let next = 0;
	window.cancelAnimationFrame = (id) => {
		if (!held.delete(id)) cancel.call(window, id);
	};
	window.requestAnimationFrame = (callback) => {
		next -= 1;
		held.set(next, callback);
		return next;
	};
	try {
		run();
	} finally {
		window.requestAnimationFrame = request;
	}
	return {
		held,
		restore: () => {
			window.cancelAnimationFrame = cancel;
		},
	};
}

describe("the transcript's virtual list", () => {
	let page: PageStandIns | undefined;
	let restore: (() => void) | undefined;

	afterEach(async () => {
		restore?.();
		restore = undefined;
		await page?.close(context);
		page = undefined;
	});

	// Six rows fit. Supply the sizes jsdom doesn't lay out and leave the end as the reader would.
	async function atStart(t: TestContext, renderRow: (row: Row) => ReactNode = () => null) {
		const selector = "[data-transcript-scroller]";
		const column = { selector: "[data-transcript-spacer], [data-row-key]", width: 640, height: 80 };
		const viewport = { selector, height: 480, width: 720 };
		const standIns = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: anna, name: "Anna" },
				sizes: [viewport, column],
			},
			context,
		);
		page = standIns;
		const height = (node: HTMLElement) => {
			const key = node.getAttribute("data-row-key");
			if (node.style.height !== "") return Number.parseFloat(node.style.height);
			assert.ok(key !== null);
			if (key.startsWith("empty:")) return node.textContent === "" ? 0 : 40;
			return key.startsWith("step:") ? 20 : column.height;
		};
		t.mock.method(HTMLDivElement.prototype, "getBoundingClientRect", function (this: HTMLDivElement) {
			if (!this.hasAttribute("data-row-key")) return new DOMRect(0, 0, this.clientWidth, this.clientHeight);
			const scroller = this.closest(selector)!;
			let top = 32 - scroller.scrollTop;
			for (const node of this.parentElement!.querySelectorAll<HTMLElement>(":scope > div")) {
				top += Number.parseFloat(node.style.marginBlockStart) || 0;
				if (node === this) break;
				top += height(node);
			}
			return new DOMRect(0, top, column.width, height(this));
		});
		let resize: () => void;
		const estimates: number[] = [];
		// The stand-in window has no layout. Deliver the scroller and its rows in one observer batch.
		const Observer = window.ResizeObserver;
		restore = () => {
			window.ResizeObserver = Observer;
		};
		window.ResizeObserver = class extends ResizeObserver {
			constructor(notify: ResizeObserverCallback) {
				super(notify);
				resize = () => {
					const targets = document.querySelectorAll(`${selector}, [data-row-key]`);
					const entries = [...targets].map((target) => {
						const box = [{ inlineSize: target.clientWidth, blockSize: target.getBoundingClientRect().height }];
						return {
							target,
							borderBoxSize: box,
							contentBoxSize: box,
							devicePixelContentBoxSize: box,
							contentRect: new DOMRect(),
						};
					});
					notify(entries, this);
				};
			}
		};
		const heights = new KeptHeights().of("shown");
		const rest = Array.from({ length: 60 }, (_, i) => ({ key: `message:${i}` }));
		const earlier = Array.from({ length: 60 }, (_, i) => ({ key: `earlier:${i}` }));
		let passes = 0;
		const draw = (start: Row[], estimate = 80) =>
			standIns.render(
				<VirtualList<Row>
					rows={[{ key: "edge" }, ...start, ...rest]}
					heights={heights}
					estimate={(row, width) => {
						estimates.push(width);
						if (row.key.startsWith("empty:")) return 1200;
						return width === 320 ? 160 : estimate;
					}}
					measured={() => {}}
					renderRow={(row) => {
						if (row.key === "live") passes++;
						return renderRow(row);
					}}
					anchorOf={(row) => row.anchor ?? row.key}
					anchorAliasOf={(row) => row.alias}
					restoreAnchor={() => false}
					deferEarlier={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
					scrollerRef={(element) => {
						if (!element) return;
						const content = element.querySelector<HTMLElement>("[data-selectable]")!;
						content.style.paddingBlockStart = "32px";
						// Changing the spacers can clamp even a scroll position no one wrote.
						let top = 0;
						const extent = () => {
							let size = 32 + (Number.parseFloat(content.style.marginBlockStart) || 0);
							for (const node of content.querySelectorAll<HTMLElement>(":scope > div"))
								size += height(node) + (Number.parseFloat(node.style.marginBlockStart) || 0);
							return size;
						};
						const limit = () => Math.max(0, element.scrollHeight - element.clientHeight);
						Object.defineProperties(element, {
							scrollHeight: {
								configurable: true,
								get: extent,
							},
							scrollTop: {
								configurable: true,
								get: () => Math.min(top, limit()),
								set: (value: number) => {
									top = Math.min(value, limit());
								},
							},
						});
					}}
				/>,
			);
		const first = [activity("act:edge", 100), { key: "live" }];
		draw(first);
		await waitFor(() => assert.ok(document.querySelector('[data-row-key="message:59"]')));
		const element = document.querySelector<HTMLElement>(selector)!;

		// A return straight to the pin's starting point looks like a bounce back to the list.
		element.scrollTop = 2;
		fireEvent.scroll(element);
		element.scrollTop = 0;
		fireEvent.scroll(element);
		await waitFor(() => assert.ok(element.querySelector('[data-row-key="live"]')));
		return {
			passes: () => passes,
			draw,
			element,
			earlier,
			first,
			rest,
			heights,
			column,
			viewport,
			resize: () => resize(),
			estimates,
		};
	}

	for (const estimate of [8, 200]) {
		it(`keeps a visible draft, focus and open menu across ten steps estimated at ${estimate}px`, async (t) => {
			const { draw, element, first } = await atStart(t, ({ key }) =>
				key === "live" ? (
					<details>
						<summary>Question</summary>
						<input />
					</details>
				) : (
					key
				),
			);
			draw([first[0]!, { key: "collapsed" }, first[1]!]);
			await waitFor(() => assert.ok(element.querySelector('[data-row-key="collapsed"]')));
			const input = element.querySelector("input")!;
			input.closest("details")!.open = true;
			input.value = "unsent";
			input.focus();
			draw([first[0]!, ...Array.from({ length: 10 }, (_, i) => ({ key: `step:${i}` })), first[1]!], estimate);
			await waitFor(() => assert.ok(element.querySelector('[data-row-key="step:9"]')));
			assert.ok(input.isConnected, "the draft never unmounted");
			assert.ok(document.activeElement === input, "the draft kept focus");
			assert.equal(input.value, "unsent");
			assert.ok(input.closest("details")!.open);
		});
	}

	it("probes a run of empty renderers in batches and keeps their subscriptions", async (t) => {
		const listeners = new Set<() => void>();
		let text = "";
		function Live() {
			return (
				useSyncExternalStore(
					(listener) => {
						listeners.add(listener);
						return () => {
							listeners.delete(listener);
						};
					},
					() => text,
				) || null
			);
		}
		const { draw, element, first, rest, passes } = await atStart(t, ({ key }) =>
			key === "empty:30" ? <Live /> : null,
		);
		const empty = Array.from({ length: 60 }, (_, i) => ({ key: `empty:${i}` }));
		rest.length = 0;
		const before = passes();

		draw([...first, ...empty]);
		await waitFor(() => assert.equal(element.querySelectorAll('[data-row-key^="empty:"]').length, 60));

		assert.ok(element.querySelector('[data-row-key="live"]'), "preceding row still mounted");
		assert.equal(listeners.size, 1);
		assert.ok(passes() - before < 30, "empty renderers measured together, even under StrictMode");
		text = "now shown";
		for (const notify of listeners) notify();
		await waitFor(() => assert.equal(element.textContent, text));
	});

	it("re-estimates rows outside the DOM at a new width and keeps the reader's row", async (t) => {
		const { element, column, resize } = await atStart(t);
		// Row 30 is 17px above the viewport. The start and end have been measured but are now offscreen.
		element.scrollTop = 32 + 30 * 80 + 17;
		fireEvent.scroll(element);
		for (const [width, height] of [
			[320, 160],
			[640, 80],
		] as const) {
			column.width = width;
			column.height = height;
			resize();
			assert.equal(element.scrollTop, 32 + 30 * height + 17, "all rows above reflow before paint");
		}
	});

	it("counts a clamp reported during a wheel only once when the row above folds", async (t) => {
		const { element, resize } = await atStart(t);
		const top = element.scrollHeight - element.clientHeight - 60;
		element.scrollTop = top;
		fireEvent.scroll(element);
		const above = element.querySelector<HTMLElement>("[data-row-key]")!;
		above.style.height = "320px";
		resize();
		assert.equal(element.scrollTop, top + 240);
		fireEvent.wheel(element, { deltaY: -60 });
		above.style.height = "";
		assert.equal(element.scrollTop, top + 60, "the native clamp consumed 180px");
		fireEvent.scroll(element);
		resize();
		assert.equal(element.scrollTop, top, "the reader kept the remaining 60px");
	});

	for (const reported of [false, true]) {
		it(`folding the tail during a wheel does not resume following (clamp ${reported ? "reported" : "pending"})`, async (t) => {
			const { element, draw, resize, first, rest } = await atStart(t);
			element.scrollTop = element.scrollHeight - element.clientHeight;
			fireEvent.scroll(element);
			const tail = element.querySelector<HTMLElement>('[data-row-key="message:59"]')!;
			tail.style.height = "320px";
			resize();
			element.scrollTop = element.scrollHeight - element.clientHeight;
			fireEvent.scroll(element);
			t.mock.timers.enable({ apis: ["setTimeout"] });
			fireEvent.wheel(element, { deltaY: -60 });
			element.scrollTop -= 60;
			fireEvent.scroll(element);
			// The fold is below the anchor. Its old position is now past the new end.
			tail.style.height = "";
			const end = element.scrollHeight - element.clientHeight;
			assert.equal(element.scrollTop, end);
			if (reported) fireEvent.scroll(element);
			resize();
			if (!reported) fireEvent.scroll(element);
			t.mock.timers.tick(SETTLE_MS);
			rest.push({ key: "message:60" });
			draw(first);
			await waitFor(() => assert.ok(element.querySelector('[data-row-key="message:60"]')));
			assert.equal(element.scrollTop, end, "the append did not move the reader after the clamp");
		});
	}

	it("a zero-width column keeps its visible measurements and the reader's place", async (t) => {
		const { element, column, resize, heights } = await atStart(t);
		const top = 32 + 3 * 80 + 17;
		element.scrollTop = top;
		fireEvent.scroll(element);
		// A pane can lose its width without losing its height. Text wraps at the narrow width.
		column.width = 0;
		column.height = 800;
		flushSync(resize);
		const hiddenHeight = heights.current?.rows.get("live");
		column.width = 640;
		column.height = 80;
		flushSync(resize);
		assert.equal(hiddenHeight, 80, "the visible width kept its measured height while hidden");
		assert.equal(element.scrollTop, top, "the reader kept the same row and offset");
	});

	for (const timing of ["clamped", "clamp reported", "reader moved"] as const) {
		it(`keeps the reader's row near the end when widening (${timing} before the observer runs)`, async (t) => {
			const { element, column, resize } = await atStart(t);
			column.width = 320;
			column.height = 160;
			resize();
			element.scrollTop = 32 + 56 * 160 + 17;
			fireEvent.scroll(element);
			// A move before the next scroll event is real unless the browser shortened the range under it.
			const row = timing === "reader moved" ? 52 : 56;
			element.scrollTop = 32 + row * 160 + 17;
			column.width = 640;
			column.height = 80;
			if (timing === "clamp reported") fireEvent.scroll(element);
			resize();
			assert.equal(element.scrollTop, 32 + row * 80 + 17);
		});
	}

	for (const row of [56, 49]) {
		it(`keeps row ${row} when appending re-estimates the unseen rows shorter`, async (t) => {
			const { draw, element, first, rest } = await atStart(t);
			element.scrollTop = 32 + 56 * 80 + 17;
			fireEvent.scroll(element);
			// Row 56 will be clamped by the smaller spacer. A move to row 49 before its event won't be.
			const top = 32 + row * 80 + 17;
			element.scrollTop = top;
			const before = element.scrollHeight;
			rest.push({ key: "message:60" });
			draw(first, 60);
			await waitFor(() => assert.ok(element.querySelector('[data-row-key="message:60"]')));
			// Only the new 80px row is below the reader; the rest of the change is above.
			assert.equal(element.scrollTop, top + element.scrollHeight - before - 80);
		});
	}

	it("a height change, a hidden column and repeated sizes do not re-estimate the list", async (t) => {
		const { viewport, column, resize, estimates } = await atStart(t);
		assert.deepEqual([...new Set(estimates)], [640], "only the laid-out column needs estimates");
		const before = estimates.length;
		viewport.height = 400;
		resize();
		column.width = 0;
		resize();
		column.width = 640;
		resize();
		assert.equal(estimates.length, before);
	});

	it("reopening at a new width discards measurements from the old column", async (t) => {
		const { draw, column, first } = await atStart(t);
		page!.render(null);
		await waitFor(() => assert.ok(!document.querySelector("[data-transcript-scroller]")));
		column.width = 320;
		column.height = 160;
		draw(first);
		await waitFor(() => assert.ok(document.querySelector('[data-row-key="message:59"]')));
		const mounted = document.querySelectorAll("[data-row-key]").length;
		const spacer = document.querySelector<HTMLElement>('[data-transcript-spacer="top"]')!;
		assert.equal(spacer.style.height, `${(63 - mounted) * column.height}px`, "the unseen start at the new width");
	});

	it("covers a jump past the drawn rows before the next frame, in either direction", async (t) => {
		const { element } = await atStart(t);
		const count = () => element.querySelectorAll("[data-row-key]").length;
		const initial = count();
		element.scrollTop = 168;
		fireEvent.scroll(element);
		assert.equal(count(), initial, "a scroll within the drawn rows can wait");
		// Two heights down exposes part of the bottom spacer. The next jump and its reverse show only spacer.
		for (const top of [960, 2544, 960]) {
			element.scrollTop = top;
			fireEvent.scroll(element);
			// The messages start below 32 px of padding and three 80 px rows.
			const start = top - 32 - 3 * 80;
			for (let i = Math.floor(start / 80); i < (start + element.clientHeight) / 80; i++) {
				assert.ok(element.querySelector(`[data-row-key="message:${i}"]`), `message ${i} missing at ${top} px`);
			}
			assert.ok(count() <= 25, "only the new viewport and its overscan");
		}
	});

	it("covers the next row even when a pending render already asked for it", async (t) => {
		const { element } = await atStart(t);
		// Ask for the next band without leaving this one, then leave it before React commits.
		element.scrollTop = 32 + 15 * 80 - element.clientHeight - 1;
		fireEvent.scroll(element);
		element.scrollTop += 2;
		fireEvent.scroll(element);
		assert.ok(element.querySelector('[data-row-key="message:12"]'), "the first pixel of message 12");
	});

	it("pads only rows with content, not a missing entry renderer or one that draws nothing", async (t) => {
		const { element } = await atStart(t, ({ key }) => {
			if (key === "edge") return <div>Start</div>;
			if (key === "act:edge") return null;
			return <div data-transcript-entry="probe">{key === "live" ? null : key}</div>;
		});
		// Stand-ins import class names only. Load the list's rules to check the padding, not jsdom's box sizes.
		const rules = readFileSync(new URL("../list/virtual-list.module.css", import.meta.url), "utf8");
		const style = document.createElement("style");
		style.textContent = `:root { --semantic-dimension-space-gap-small: 8px; } ${rules}`;
		document.head.append(style);
		const padding = (key: string) => {
			const row = element.querySelector(`[data-row-key="${key}"]`)!;
			return [row, ...row.children].reduce((sum, node) => {
				const css = getComputedStyle(node);
				return (
					sum + Number.parseFloat(css.paddingBlockStart || "0") + Number.parseFloat(css.paddingBlockEnd || "0")
				);
			}, 0);
		};
		assert.equal(padding("edge"), 16);
		assert.equal(padding("message:0"), 16);
		assert.equal(padding("act:edge"), 0);
		assert.equal(padding("live"), 0);
	});

	it("keeps the same run in view when an earlier run takes its render key", async (t) => {
		const { draw, element, earlier, heights } = await atStart(t);
		const before = element.scrollHeight;
		draw([activity("act:edge", 1), ...earlier, activity("act:other", 100), { key: "live" }]);
		await waitFor(() => assert.ok(element.scrollHeight > before));
		assert.deepEqual(
			{ top: element.scrollTop, measured: earlier.filter((row) => heights.current?.rows.has(row.key)).length },
			{ top: (earlier.length + 1) * 80, measured: element.querySelectorAll('[data-row-key^="earlier:"]').length },
		);
		assert.ok(element.querySelector('[data-row-key="act:other"]'));
	});

	it("keeps the next visible row at its own offset when paging replaces the first activity", async (t) => {
		const { draw, element, earlier } = await atStart(t);
		draw([...earlier, { key: "committed", alias: "live" }]);
		await waitFor(() => assert.ok(!element.querySelector('[data-row-key="act:edge"]')));
		assert.equal(element.scrollTop, (earlier.length - 1) * 80, "the old activity's height is no longer above it");
		assert.ok(element.querySelector('[data-row-key="committed"]'));
	});

	it("mounts only the nearby part of a page inserted below the edge, even before paint", async (t) => {
		const { draw, element, earlier, first, heights } = await atStart(t);
		draw([...earlier, ...first]);
		await waitFor(() => assert.ok(element.scrollTop > 0));
		assert.equal(element.scrollTop, earlier.length * 80);
		// Each mount records its height, even if a second render immediately drops it. With exact estimates only
		// the rows still drawn (six visible, nine each side and a partial row) need to mount.
		const mounted = earlier.filter((row) => heights.current?.rows.has(row.key)).length;
		assert.equal(mounted, element.querySelectorAll('[data-row-key^="earlier:"]').length);
		assert.ok(element.querySelectorAll("[data-row-key]").length <= 25);
	});

	for (const change of ["replaces", "follows"] as const) {
		it(`bounds mounts when a page ${change} the first overscan row below the edge`, async (t) => {
			const { draw, element, earlier, first, heights } = await atStart(t);
			// Message 7 at the viewport top, the activity nine rows above it, the edge no longer drawn.
			const top = 32 + 10 * 80;
			element.scrollTop = top;
			fireEvent.scroll(element);
			assert.equal(element.querySelector<HTMLElement>("[data-row-key]")?.dataset.rowKey, "act:edge");
			const before = element.scrollHeight;
			const visible = element.querySelector('[data-row-key="message:7"]')!;
			draw(change === "replaces" ? [...earlier, first[1]!] : [first[0]!, ...earlier, first[1]!]);
			await waitFor(() => assert.ok(element.scrollHeight > before));
			assert.equal(element.scrollTop, top + element.scrollHeight - before);
			const mounted = earlier.filter((row) => heights.current?.rows.has(row.key)).length;
			assert.equal(mounted, element.querySelectorAll('[data-row-key^="earlier:"]').length);
			assert.ok(visible.isConnected, "the visible message stayed mounted");
		});
	}

	// A held frame of the list's would read the props through `latest`, keeping the transcript's render scope and its
	// tool cards.
	it("queues no frame for a scroll, and keeps nothing of its props once unmounted", async () => {
		const standIns = await pageStandIns(
			{ tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" }, as: { person: anna, name: "Anna" } },
			context,
		);
		page = standIns;
		// What the list's props close over: a retired generation's code, in the transcript.
		const kept = (() => {
			const generation = { estimate: 40 };
			standIns.render(
				<VirtualList<Row>
					rows={NO_ROWS}
					heights={{}}
					estimate={() => generation.estimate}
					measured={() => {}}
					renderRow={() => null}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>,
			);
			return new WeakRef(generation);
		})();
		// A scroll of the reader's (the element not kept here: React's own records on it reach the list's props).
		await waitFor(() => assert.ok(document.querySelector("[data-transcript-scroller]") !== null, "the list drawn"));
		const frames = heldFrames(() =>
			document.querySelector("[data-transcript-scroller]")!.dispatchEvent(new window.Event("scroll")),
		);
		restore = frames.restore;
		assert.equal(frames.held.size, 0, "the scroll placed the rows at once");
		standIns.render(null);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-transcript-scroller]") === null, "the list unmounted"),
		);
		// React's own leftovers of the tree it replaced (the root's previous tree, the last event's target) go with its
		// next commit and the next event, as on a page after an apply: the remount, then the reader's next input.
		standIns.render(<button data-next="" type="button" />);
		await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next commit"));
		document.querySelector("[data-next]")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
		assert.ok(await collected([kept]), "nothing the props closed over kept");
	});
});
