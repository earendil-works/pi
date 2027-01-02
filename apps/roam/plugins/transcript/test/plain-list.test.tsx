// The transcript's list (`list/plain-list.tsx`) in a page: what only its life shows. A scroll places
// the rows at once, queueing no frame, so a frame the browser holds back (a suspended frame queue) keeps nothing of the
// list once it unmounted: not its props, nor what they close over (after an apply of plugins, the code of the
// generation it was rendered by); when a row counts as laid out (`data-seen`); and that WebKit's moves of the position
// right after a layout or the list's own write (a clamp, a position from before put back: made here) don't leave the end. Scrolling, geometry and paint as a reader sees
// them stay in the browser: `transcript-view.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { Scrollers } from "../../chrome/scrollers.ts";
import { SETTLE_MS } from "../list/gesture.ts";
import { PlainList } from "../list/plain-list.tsx";

/** A row of the list. */
type Row = { readonly key: string };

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

describe("the transcript's list", () => {
	let restore: (() => void) | undefined;

	afterEach(() => {
		restore?.();
		restore = undefined;
	});

	// A held frame of the list's would read the props through `latest`, keeping the transcript's render scope and its
	// tool cards.
	it("queues no frame for a scroll, and keeps nothing of its props once unmounted", async () => {
		const page = await componentPage({ builtIns: [] });
		// What the list's props close over: a retired generation's code, in the transcript.
		const kept = (() => {
			const generation = { label: "Scroll to the end" };
			page.render(
				<PlainList<Row>
					rows={NO_ROWS}
					renderRow={() => (generation.label === "" ? null : null)}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={false}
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
		page.render(null);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-transcript-scroller]") === null, "the list unmounted"),
		);
		// React's own leftovers of the tree it replaced (the root's previous tree, the last event's target) go with its
		// next commit and the next event, as on a page after an apply: the remount, then the reader's next input.
		page.render(<button data-next="" type="button" />);
		await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next commit"));
		document.querySelector("[data-next]")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
		await page.collectGarbage();
		assert.equal(kept.deref(), undefined, "nothing the props closed over kept");
	});

	// Skipped before it was laid out, a row takes the placeholder's height, and the browser moves the reader as the rows
	// above them shrink (a reload into a gap of the conversation: `rail-search.test.ts`, "reload restores the visible
	// committed row inside a manually loaded gap").
	it("marks a row seen only once a frame laid it out, also one arriving while the first rows wait for theirs", async () => {
		const page = await componentPage({ builtIns: [] });
		const frames: FrameRequestCallback[] = [];
		const request = window.requestAnimationFrame;
		window.requestAnimationFrame = (callback) => frames.push(callback);
		restore = () => {
			window.requestAnimationFrame = request;
		};
		/** One frame: what was asked for before it. */
		const frame = () => {
			for (const callback of frames.splice(0)) callback(performance.now());
		};
		const list = (keys: readonly string[]) => (
			<div style={{ height: 600 }}>
				<PlainList<Row>
					rows={["edge", ...keys].map((key) => ({ key }))}
					renderRow={({ key }) => <p data-row={key} />}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>
		);
		const seen = () =>
			[...document.querySelectorAll("[data-seen] > [data-row]")].map((row) => row.getAttribute("data-row"));
		const drawn = (key: string) =>
			waitFor(() => assert.ok(document.querySelector(`[data-row="${key}"]`) !== null, `${key} drawn`));
		page.render(list(["b", "c"]));
		await drawn("c");
		frame();
		page.render(list(["b", "c", "d"]));
		await drawn("d");
		assert.deepEqual(seen(), []);
		frame();
		assert.deepEqual(seen(), ["edge", "b", "c"], "the first rows, not the one no frame laid out yet");
		frame();
		frame();
		assert.deepEqual(seen(), ["edge", "b", "c", "d"]);
	});

	// WebKit reports a scroll position past the top, then the top while the trackpad still sends momentum.
	// An immediate second wheel must find the same row, even with three ten-row steps drawn above it.
	it("draws above a bounce during a run and keeps the row without a write through the next wheel", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const rows = ["edge", ...Array.from({ length: 60 }, (_, i) => String(i))].map((key) => ({ key }));
		let asked = false;
		let resumedAt: number | undefined;
		const wheel = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10 }));
		const earlier = () => {
			if (asked) return;
			asked = true;
			queueMicrotask(() => {
				wheel();
				resumedAt = row.getBoundingClientRect().top;
			});
		};
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={rows}
					renderRow={({ key }) => <div style={{ height: 150.046875 }}>{key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier
					growing
					onEarlier={earlier}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		assert.equal(getComputedStyle(scroller).overflowAnchor, "none");
		const row = scroller.querySelector<HTMLElement>('[data-row-key="30"]')!;
		const count = () => scroller.querySelectorAll("[data-row-key]").length;
		assert.equal(count(), 31);
		// Chromium has no rubber band. Report its position ourselves, and count only the list's writes.
		const own = Object.getOwnPropertyDescriptor(Element.prototype, "scrollTop")!;
		let rubber = 0;
		let writes = 0;
		Object.defineProperty(scroller, "scrollTop", {
			get: () => own.get!.call(scroller) + rubber,
			set: (top: number) => {
				writes++;
				own.set!.call(scroller, top);
			},
		});
		// Fire the quiet timer once, with the position stationary but still past the edge.
		const start = window.setTimeout;
		let quiet: (() => void) | undefined;
		t.mock.method(window, "setTimeout", (run: () => void, ms?: number, ...args: unknown[]) => {
			if (ms === SETTLE_MS) quiet = run;
			return start(run, ms, ...args);
		});
		wheel();
		own.set!.call(scroller, scroller.clientHeight - scroller.scrollHeight);
		const before = row.getBoundingClientRect().top;
		rubber = -82;
		scroller.dispatchEvent(new Event("scroll"));
		const first = quiet;
		assert.ok(first);
		first();
		assert.notEqual(quiet, first, "still in the rubber band, the quiet starts again");
		rubber = 0;
		scroller.dispatchEvent(new Event("scroll"));
		await waitFor(() => assert.ok(resumedAt !== undefined && count() === 61, "next wheel and all three steps"));
		assert.equal(writes, 0, "no position to undo in the rubber band");
		assert.ok(Math.abs(resumedAt! - before) <= 0.5, "same row at the next wheel");
		assert.ok(Math.abs(row.getBoundingClientRect().top - before) <= 0.5, "no accumulated rounding");
	});

	it("holds the reader when a run starts during a flick, even as history arrives above", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const list = (earlier: number, answer: number) => (
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[
						{ key: "edge" },
						...Array.from({ length: 20 + earlier }, (_, i) => ({ key: String(i - earlier) })),
						...(answer === 0 ? [] : [{ key: "answer" }]),
					]}
					renderRow={({ key }) => <div style={{ height: key === "answer" ? answer : 100 }}>{key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={answer > 0}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>
		);
		page.render(list(0, 0));
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const row = scroller.querySelector<HTMLElement>('[data-row-key="12"]')!;
		const back = new Scrollers(scroller.parentElement!.parentElement!);
		t.after(() => back.close());
		const y = () => row.getBoundingClientRect().top;
		scroller.dispatchEvent(new Event("touchstart"));
		scroller.dispatchEvent(Object.assign(new Event("touchmove"), { touches: [{ clientY: 100 }] }));
		scroller.scrollTop = -600;
		scroller.dispatchEvent(new Event("scroll"));
		const before = y();
		assert.ok(before > 0 && before < 400);
		page.render(list(0, 40));
		await waitFor(() => assert.ok(scroller.querySelector('[data-row-key="answer"]')));
		assert.equal(y(), before, "the first line didn't push");
		page.render(list(5, 340));
		await waitFor(() => assert.ok(scroller.querySelector('[data-row-key="-5"]')));
		assert.equal(scroller.scrollTop, -600, "no write");
		assert.equal(y(), before, "growth on both sides");
		// Scroll down to the old end. There is more now, so the list must not start following it there.
		scroller.scrollTop = 0;
		scroller.dispatchEvent(new Event("scroll"));
		assert.equal(y(), before - 600);
		assert.equal(back.take()[0]?.[3], false, "Back keeps a row at the old end, not the new end");
		scroller.dispatchEvent(new Event("touchend"));
		scroller.dispatchEvent(new Event("scrollend"));
		// Before the 5 s fallback for a lost scrollend.
		await waitFor(() => assert.ok(!scroller.hasAttribute("data-capped"), "the old end released at scrollend"), {
			timeout: 3000,
		});
		assert.ok(scroller.scrollTop < -300, "the new bottom is reachable in Chromium");
		assert.equal(y(), before - 600, "same place after the release");
	});

	it("keeps a row under a finger through a fold, a resize and a tail shrinking, with no blank on the way down", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div data-pane="" style={{ height: 600, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={["edge", ...Array.from({ length: 20 }, (_, i) => String(i)), "answer"].map((key) => ({ key }))}
					renderRow={({ key }) => <div style={{ height: key === "answer" ? 2600 : 134 }}>{key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const part = (key: string) => scroller.querySelector<HTMLElement>(`[data-row-key="${key}"] > div`)!;
		const row = part("12");
		const y = () => row.getBoundingClientRect().top;
		const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		scroller.dispatchEvent(new Event("touchstart"));
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -3300 }));
		scroller.scrollTop = -3300;
		scroller.dispatchEvent(new Event("scroll"));
		const before = y();
		assert.ok(before > 0 && before < 600);
		part("2").style.height = "600px";
		await frame();
		assert.equal(y(), before, "the fold above it");
		document.querySelector<HTMLElement>("[data-pane]")!.style.height = "390px";
		await frame();
		assert.equal(y(), before, "the keyboard came up");
		part("answer").style.height = "80px";
		await frame();
		assert.equal(scroller.scrollTop, -3300);
		assert.equal(y(), before, "the tail shrank");
		const gap = () =>
			part("answer").parentElement!.getBoundingClientRect().bottom - scroller.getBoundingClientRect().bottom;
		scroller.scrollTop = -870;
		scroller.dispatchEvent(new Event("scroll"));
		await frame();
		assert.ok(Math.abs(gap()) <= 1, "no blank when the flick reaches the end");
		scroller.dispatchEvent(new Event("touchend"));
		await waitFor(() => assert.equal(scroller.scrollTop, 0, "back to following at rest"));
		assert.ok(Math.abs(gap()) <= 1);
	});

	// The activity line turns its steps by the wheel and cancels it (#13888): read as the reader scrolling up, the list
	// stopped following its end with nothing scrolled.
	it("keeps following its end when a row takes the wheel for itself", async () => {
		const page = await componentPage({ builtIns: [] });
		const list = (count: number) => (
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={["edge", ...Array.from({ length: count }, (_, i) => `row ${i}`)].map((key) => ({ key }))}
					renderRow={({ key }) => <p data-row={key} style={{ height: 60, margin: 0 }} />}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>
		);
		page.render(list(40));
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const fromEnd = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		await waitFor(() => assert.ok(scroller.scrollHeight > 1000 && fromEnd() <= 4, "drawn, at its end"));
		const row = document.querySelector('[data-row="row 39"]')!;
		row.addEventListener("wheel", (event) => event.preventDefault(), { passive: false });
		const wheel = new WheelEvent("wheel", { deltaY: -50, bubbles: true, cancelable: true });
		row.dispatchEvent(wheel);
		assert.equal(wheel.defaultPrevented, true, "the row took the wheel");
		page.render(list(41));
		await waitFor(() => assert.ok(document.querySelector('[data-row="row 40"]') !== null, "the next row drawn"));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(fromEnd(), 0, "still at the end");
		assert.ok(document.querySelector("[data-transcript-to-end][data-shown]") === null, "no to-end button");
	});

	// WebKit lays out the session view once with the list's viewport taller while the dock's row comes in under it, and
	// clamps the position to that layout's end; the scroll event comes once the viewport is back and the row's room at
	// the list's end is in, short of the end. Read as the reader leaving, the list stayed there with its to-end button.
	it("keeps following its end when a layout with a taller viewport clamped its position", async () => {
		const page = await componentPage({ builtIns: [] });
		const rows = ["edge", ...Array.from({ length: 40 }, (_, i) => `row ${i}`)].map((key) => ({ key }));
		page.render(
			<div data-box="" style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={rows}
					renderRow={({ key }) => <p style={{ height: 60, margin: 0 }}>{key}</p>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		const box = document.querySelector<HTMLElement>("[data-box]")!;
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const fromEnd = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		await waitFor(() => assert.ok(scroller.scrollHeight > 1000 && fromEnd() <= 4, "drawn, at its end"));
		box.style.height = "500px";
		const clamped = scroller.scrollTop;
		(scroller.firstElementChild as HTMLElement).style.paddingBlockEnd = "40px";
		box.style.height = "400px";
		assert.ok(fromEnd() > 100, `the clamp left it short of the end (${fromEnd()} px, from ${clamped})`);
		// WebKit's order: the clamp's scroll event before the resize observers. Chromium sends it after them, once the
		// list's observer pinned the end again.
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(fromEnd(), 0, "at the end again");
		assert.ok(document.querySelector("[data-transcript-to-end][data-shown]") === null, "no to-end button");
	});

	// WebKit scrolls a nested scroller on a thread of its own: as a session opens and its composer comes in, the list pins
	// its end, and a frame later that thread puts back a position it worked out from the layout before, 24 to 96 px
	// higher, the heights the same (traced in the Mac app). Read as the reader leaving, the list stayed there, and an
	// earlier page drawn above carried it screens away from the end.
	it("keeps following its end when a position from before its write comes back with the same heights", async () => {
		const page = await componentPage({ builtIns: [] });
		const rows = ["edge", ...Array.from({ length: 40 }, (_, i) => `row ${i}`)].map((key) => ({ key }));
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={rows}
					renderRow={({ key }) => <p style={{ height: 60, margin: 0 }}>{key}</p>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={false}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>,
		);
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const content = scroller.firstElementChild as HTMLElement;
		const fromEnd = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		await waitFor(() => assert.ok(scroller.scrollHeight > 1000 && fromEnd() <= 4, "drawn, at its end"));
		// Made after the list's, this observer is told right after it in the same delivery: the list has just pinned the
		// end for the room coming in at its end, and the old position comes back.
		const putBack = new Promise<number>((resolve) => {
			let reports = 0;
			const watch = new ResizeObserver(() => {
				// Its first report is the size the rows box has now; the room comes after it.
				reports += 1;
				if (reports === 1) {
					content.style.paddingBlockEnd = "40px";
					return;
				}
				watch.disconnect();
				const pinned = fromEnd();
				scroller.scrollTop -= 24;
				scroller.dispatchEvent(new Event("scroll"));
				resolve(pinned);
			});
			watch.observe(content, { box: "border-box" });
		});
		assert.equal(await putBack, 0, "the list pinned the end before the old position came back");
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(fromEnd(), 0, "at the end again");
		assert.ok(document.querySelector("[data-transcript-to-end][data-shown]") === null, "no to-end button");
	});
});
