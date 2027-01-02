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

	// While an answer streams, a continuous wheel can hold off drawing above the reader for seconds.
	// Use rows a fraction of a pixel high beyond their whole pixels: rounding every step would drift.
	it("stocks thirty views in small steps during a run, at the end and at a reader's place", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		const rows = ["edge", ...Array.from({ length: 300 }, (_, i) => String(i))].map((key) => ({ key }));
		const list = (growing: boolean) => (
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={rows}
					renderRow={({ key }) => <div style={{ height: 140.1875 }}>{key}</div>}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					deferEarlier={false}
					earlier={false}
					growing={growing}
					onEarlier={() => {}}
					toEndLabel="Scroll to the end"
				/>
			</div>
		);
		page.render(list(false));
		await page.loaded();
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		const box = scroller.querySelector<HTMLElement>("[data-selectable]")!;
		const stocked = () =>
			waitFor(() => assert.ok(scroller.scrollTop >= 30 * scroller.clientHeight, "thirty views ready"), {
				timeout: 8000,
			});
		// A wheel that leaves the end but not by a whole pixel: no scroll event read the reader's row.
		const tiny = new MutationObserver(() => {
			if (scroller.scrollTop < 14 * scroller.clientHeight) return;
			tiny.disconnect();
			scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -0.1 }));
		});
		tiny.observe(box, { childList: true, subtree: true });
		page.render(list(true));
		try {
			await stocked();
		} finally {
			tiny.disconnect();
		}
		assert.ok(
			scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop <= 1,
			"no jump after the tiny wheel",
		);

		const drawn = () => box.querySelectorAll("[data-row-key]");
		const before = drawn().length;
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -4000 }));
		scroller.scrollTop = 12 * scroller.clientHeight;
		scroller.dispatchEvent(new Event("scroll"));
		const row = [...drawn()].find(
			(item) => item.getBoundingClientRect().bottom > scroller.getBoundingClientRect().top,
		)!;
		const top = row.getBoundingClientRect().top;
		let last = before;
		let largest = 0;
		const sizes = new MutationObserver(() => {
			largest = Math.max(largest, drawn().length - last);
			last = drawn().length;
		});
		sizes.observe(box, { childList: true, subtree: true });
		try {
			await stocked();
		} finally {
			sizes.disconnect();
		}
		assert.ok(drawn().length > before, "more rows drawn");
		assert.equal(largest, 2, "two at a time");
		assert.ok(Math.abs(row.getBoundingClientRect().top - top) <= 1, "the reader did not drift");
	});

	// A wheel pressed against the loaded top may keep going for seconds without another scroll event.
	it("gives a wheel still at the top another step, by the distance added, not an absolute position", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={["edge", ...Array.from({ length: 100 }, (_, i) => String(i))].map((key) => ({ key }))}
					renderRow={({ key }) => <div style={{ height: key === "edge" ? 32 : 500 }}>{key}</div>}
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
		const count = () => scroller.querySelectorAll("[data-row-key]").length;
		assert.equal(count(), 31);
		const wheel = () => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -10 }));
		let now = performance.now();
		t.mock.method(performance, "now", () => now);
		const by = scroller.scrollBy.bind(scroller);
		const steps: number[] = [];
		t.mock.method(scroller, "scrollBy", (x: number, y: number) => {
			steps.push(y);
			by(x, y);
		});
		wheel();
		scroller.scrollTop = 0;
		scroller.dispatchEvent(new Event("scroll"));
		const row = scroller.querySelector<HTMLElement>('[data-row-key="70"]')!;
		const top = row.getBoundingClientRect().top;

		// One finger of two lifts. Further moves from the other aren't a wheel.
		const touch = (type: string, ...ys: number[]) =>
			scroller.dispatchEvent(
				new TouchEvent(type, {
					touches: ys.map((clientY, identifier) => new Touch({ identifier, target: scroller, clientY })),
				}),
			);
		touch("touchstart", 10);
		touch("touchstart", 10, 20);
		touch("touchmove", 40, 50);
		touch("touchend", 40);
		touch("touchmove", 80);
		now += 800;
		touch("touchmove", 120);
		assert.equal(count(), 31, "a touch never takes the wheel's step");
		touch("touchend");
		wheel();
		now += 699;
		wheel();
		assert.equal(count(), 31, "a short pause at the top is no stop");
		const height = scroller.scrollHeight;
		now += 1;
		wheel();
		assert.equal(count(), 61, "the wheel kept asking");
		assert.deepEqual(steps, [scroller.scrollHeight - height]);
		assert.equal(row.getBoundingClientRect().top, top, "the same row stays in place");
	});

	// WebKit reports a scroll position past the top, then zero while the trackpad still sends momentum. At rest
	// three ten-row steps fit before a paint. A new wheel in the first microtask must find them already put back.
	it("waits out a bounce during a run, then draws above and keeps the row in one write before the next wheel", async (t) => {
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
					// An addressed visit: no stocking before the bounce, however slow the page.
					deferEarlier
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
		let rubber = -82;
		let writes = 0;
		Object.defineProperty(scroller, "scrollTop", {
			get: () => (rubber < 0 ? rubber : own.get!.call(scroller)),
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
		own.set!.call(scroller, 0);
		scroller.dispatchEvent(new Event("scroll"));
		const first = quiet;
		assert.ok(first);
		first();
		assert.notEqual(quiet, first, "still in the rubber band, the quiet starts again");
		rubber = 0;
		scroller.dispatchEvent(new Event("scroll"));
		assert.equal(asked, false, "crossing the top is not rest");
		const before = row.getBoundingClientRect().top;
		wheel();
		await waitFor(() => assert.ok(resumedAt !== undefined, "the next wheel arrived"));
		assert.equal(count(), 61, "the whole step before the next wheel");
		assert.equal(writes, 1, "one correction, not one per ten rows");
		assert.ok(Math.abs(resumedAt! - before) <= 0.5, "no accumulated rounding");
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
		const y = () => row.getBoundingClientRect().top;
		scroller.dispatchEvent(new Event("touchstart"));
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -600 }));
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
		scroller.dispatchEvent(new Event("touchend"));
		scroller.dispatchEvent(new Event("scrollend"));
		await waitFor(() => assert.equal(scroller.dataset.reversed, undefined));
		assert.equal(y(), before - 600, "same place after turning");
	});

	// A key's smooth scroll in WebKit counts the place it goes to from the content's top: rows drawn above meanwhile made
	// one press of the up arrow go 2,400 to 7,200 px in a chat just opened (WebKit 27.2 on Linux).
	it("in WebKit draws no rows above while a key's smooth scroll runs, except for Home and Command-Up", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, ...Array.from({ length: 200 }, (_, i) => ({ key: String(i) }))]}
					renderRow={({ key }) => <div style={{ height: 100 }}>{key}</div>}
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
		const drawn = () => scroller.querySelectorAll("[data-row-key]").length;
		const before = drawn();
		const frame = () => new Promise((done) => requestAnimationFrame(done));
		const press = (key: KeyboardEventInit) =>
			scroller.dispatchEvent(new KeyboardEvent("keydown", { ...key, bubbles: true }));
		press({ key: "ArrowUp" });
		for (let n = 1; n <= 10; n++) {
			if (n === 4) press({ key: "PageUp" });
			if (n === 7) press({ key: " ", shiftKey: true });
			scroller.scrollTop = -6 * n;
			scroller.dispatchEvent(new Event("scroll"));
			await frame();
			assert.equal(drawn(), before, `${n} frames into the scroll`);
		}
		// Once it is over they come.
		await waitFor(() => assert.ok(drawn() > before, "at rest"), { timeout: 3000 });

		// Both keys are meant to run on into the rows coming above them, not to stop at the old top.
		for (const key of [{ key: "Home" }, { key: "ArrowUp", metaKey: true }]) {
			const after = drawn();
			press(key);
			const top = scroller.clientHeight - scroller.scrollHeight;
			for (let n = 0; n < 10 && drawn() === after; n++) {
				scroller.scrollTop = top + 600 - n * 40;
				scroller.dispatchEvent(new Event("scroll"));
				await frame();
			}
			assert.ok(
				drawn() > after,
				`${key.metaKey ? "Command-Up" : "Home"} drew older rows before reaching the old top`,
			);
		}
	});

	// Near the start of a chat something below folds: there is less below than the reader was from the end, the browser cuts
	// the position off, and WebKit tells of that scroll before the observer hears of the new height.
	it("in WebKit keeps the reader near the top as something below gets shorter", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, ...Array.from({ length: 8 }, (_, i) => ({ key: String(i) }))]}
					renderRow={({ key }) => <div id={`row-${key}`} style={{ height: key === "7" ? 500 : 100 }} />}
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
		const top = () => scroller.clientHeight - scroller.scrollHeight;
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -900 }));
		scroller.scrollTop = top() + 150;
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((done) => setTimeout(done, 400));
		const row = document.getElementById("row-2")!;
		const before = row.getBoundingClientRect().top;
		document.getElementById("row-7")!.style.height = "40px";
		// The layout cuts the position off, and its scroll is heard first.
		assert.ok(scroller.scrollHeight > 0);
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((done) => setTimeout(done, 400));
		assert.ok(
			Math.abs(row.getBoundingClientRect().top - before) < 2,
			`moved ${row.getBoundingClientRect().top - before} px`,
		);
	});

	// The page keeps a place by the rows in view, the first one still drawn. The upper edge always is: a reload with it in view
	// put the reader at the edge of the newest rows, near the chat's end.
	it("gives its upper edge no name to put a reader back by", async () => {
		const page = await componentPage({ builtIns: [] });
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, { key: "1" }, { key: "2" }]}
					renderRow={({ key }) => <div style={{ height: 100 }}>{key}</div>}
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
		const names = [...document.querySelectorAll<HTMLElement>("[data-row-key]")].map(
			(row) => row.dataset.scrollAnchor,
		);
		assert.deepEqual(names, [undefined, "1", "2"]);
	});

	// The layout moves the pane's element as another opens beside it, and a moved element's position is 0. Where the browser
	// keeps the reader's row by itself it kept none through that: they stood screens further up until the pane closed.
	it("keeps the reader's row as a pane opens beside it, which moves the list in the page", async (t) => {
		const page = await componentPage({ builtIns: [] });
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, ...Array.from({ length: 25 }, (_, i) => ({ key: String(i) }))]}
					renderRow={({ key }) => <div style={{ height: 120 }}>{key}</div>}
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
		const quiet = () => new Promise((done) => setTimeout(done, 400));
		const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
		scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -900 }));
		scroller.scrollTop -= 900;
		await quiet();
		const row = document.querySelector('[data-row-key="17"]')!;
		const before = row.getBoundingClientRect().top;
		const view = scroller.parentElement!;
		const home = view.parentElement!;
		const pane = document.createElement("div");
		pane.style.cssText =
			"display: flex; flex-direction: column; height: 400px; width: 500px; position: absolute; inset-block-start: 0";
		pane.style.top = `${home.getBoundingClientRect().top}px`;
		home.append(pane);
		t.after(() => home.append(view));
		pane.append(view);
		await quiet();
		const moved =
			row.getBoundingClientRect().top -
			before -
			(pane.getBoundingClientRect().top - home.getBoundingClientRect().top);
		assert.ok(Math.abs(moved) < 2, `moved ${moved} px`);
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

	// WPE: the last downward step landed at 44,298, the answer grew 24 px, then the scroll
	// arrived. The resize observer can run on either side of that scroll.
	it("follows a growing answer when the reader reached the end before the scroll event", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, { key: "answer" }]}
					renderRow={({ key }) => <div style={{ height: key === "edge" ? 32 : 1200 }} />}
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
		const answer = scroller.querySelector<HTMLElement>('[data-row-key="answer"] > div')!;
		const gap = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		const wheel = (deltaY: number) => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY }));
		const away = () => document.querySelector("[data-transcript-to-end][data-shown]") !== null;
		const leave = async (by: number) => {
			wheel(-by);
			const scrolled = new Promise((resolve) => scroller.addEventListener("scroll", resolve, { once: true }));
			scroller.scrollTop -= by;
			await scrolled;
			await waitFor(() => assert.ok(away(), `the move up by ${by} px left the end`), { timeout: 5000 });
			assert.equal(gap(), by);
		};
		const land = (short: number) => {
			wheel(gap() - short);
			scroller.scrollTop += gap() - short;
			assert.equal(gap(), short);
			answer.style.height = `${answer.offsetHeight + 24}px`;
		};
		await leave(300);
		// Scroll first: no resize delivered yet.
		land(0);
		scroller.dispatchEvent(new Event("scroll"));
		assert.equal(gap(), 24, "no write under the wheel");
		await waitFor(() => assert.equal(gap(), 0, "followed once the wheel rested"), { timeout: 5000 });
		await leave(300);
		// In the frame callback the resize is delivered before the next scroll event.
		await new Promise((resolve) => requestAnimationFrame(resolve));
		land(0);
		await waitFor(() => assert.equal(gap(), 0, "still followed with the resize first"), { timeout: 5000 });
		// Mac Safari, notched wheel: during a 134 ms frame the answer grew
		// before even the position of the final step reached the page.
		const grow = (by: number) =>
			new Promise<void>((resolve) => {
				// The list's observer was made first. Wait until it has read the
				// new height with the scroll position still short of the end.
				const observer = new ResizeObserver(() => {
					observer.disconnect();
					resolve();
				});
				observer.observe(answer);
				answer.style.height = `${answer.offsetHeight + by}px`;
			});
		for (const steps of [[20, 72, 120], [20]]) {
			await leave(300);
			const end = scroller.scrollTop + gap();
			wheel(750);
			for (const by of steps) await grow(by);
			assert.equal(scroller.scrollTop, end - 300);
			// A second scroll event at the same position can arrive before the last step.
			// It has not used up the old ends.
			scroller.dispatchEvent(new Event("scroll"));
			scroller.scrollTop = end;
			scroller.dispatchEvent(new Event("scroll"));
			assert.equal(gap(), steps.length === 1 ? 20 : 212, "no write under the wheel");
			await waitFor(() => assert.equal(gap(), 0, "followed the old end after growth"), { timeout: 5000 });
		}

		// WebKit at 450 characters/s: 16989 at the last growth before
		// landing, 17050, 17063, then exactly the old end 17065.
		await leave(300);
		const last = scroller.scrollTop + gap();
		wheel(600);
		scroller.scrollTop = last - 76;
		scroller.dispatchEvent(new Event("scroll"));
		await grow(40);
		for (const short of [15, 2, 0]) {
			scroller.scrollTop = last - short;
			scroller.dispatchEvent(new Event("scroll"));
		}
		assert.equal(gap(), 40, "no write under the wheel");
		await waitFor(() => assert.equal(gap(), 0, "followed from the last step of the old wheel"), { timeout: 5000 });

		// Even a step that lands on an old end doesn't count if another
		// wheel step was needed to get there after the answer grew.
		await leave(300);
		const older = scroller.scrollTop + gap();
		wheel(180);
		await grow(179);
		scroller.scrollTop = older - 120;
		scroller.dispatchEvent(new Event("scroll"));
		wheel(120);
		scroller.scrollTop = older;
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 150));
		assert.equal(gap(), 179, "a fresh step stopped short of the end after growth");
		assert.ok(away(), "stale edge consumed by a fresh wheel");
		wheel(300);
		scroller.scrollTop += gap();
		await waitFor(() => assert.ok(!away()), { timeout: 5000 });

		await leave(300);
		const end = scroller.scrollTop + gap();
		wheel(750);
		await grow(20);
		await grow(72);
		scroller.scrollTop = end + 8;
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(gap(), 84);
		assert.ok(away(), "between two old ends is not an arrival");
		// Once the first scroll came, even the second old end is no longer an arrival.
		wheel(12);
		scroller.scrollTop = end + 20;
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.ok(away(), "old ends were consumed by the first scroll");
		wheel(gap());
		scroller.scrollTop += gap();
		await waitFor(() => assert.ok(!away()), { timeout: 5000 });

		await leave(2);
		wheel(-300);
		scroller.scrollTop -= 300;
		scroller.dispatchEvent(new Event("scroll"));
		land(12);
		scroller.dispatchEvent(new Event("scroll"));
		await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
		assert.equal(gap(), 36);
		assert.ok(away(), "stopping short did not rejoin the end");
	});

	// Safari on iOS: first 22, then 176 px past the end, back to that old end while
	// the answer grew. The browser need not report the old end on the way down.
	for (const first of [
		"scroll",
		"growth",
		"capped",
		"interrupted",
		"wheel",
		"touch",
		"unheard",
		"small pull",
		"later growth",
		"late scroll",
		"spring alone",
		"slow spring",
		"short creep",
		"long creep",
		"rounding",
		"returned",
		"past again",
		"growth past again",
		"short again",
		"shrunk",
	] as const) {
		it(`follows a growing answer through the rubber band past the old end (${first} first)`, async (t) => {
			const page = await componentPage({ builtIns: [] });
			const supports = CSS.supports.bind(CSS);
			t.mock.method(CSS, "supports", (key: string, value?: string) =>
				value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
			);
			const list = (growing: boolean) => (
				<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
					<PlainList<Row>
						rows={[{ key: "edge" }, { key: "answer" }]}
						renderRow={({ key }) => <div style={{ height: key === "edge" ? 32 : 1200 }} />}
						anchorOf={(row) => row.key}
						anchorAliasOf={() => undefined}
						restoreAnchor={() => false}
						deferEarlier={false}
						earlier={false}
						growing={growing}
						onEarlier={() => {}}
						toEndLabel="Scroll to the end"
					/>
				</div>
			);
			const capped = first === "capped";
			page.render(list(!capped));
			await page.loaded();
			const scroller = document.querySelector<HTMLElement>("[data-transcript-scroller]")!;
			const answer = scroller.querySelector<HTMLElement>('[data-row-key="answer"] > div')!;
			const end = () => scroller.scrollHeight - scroller.clientHeight;
			const oldEnd = capped ? 0 : end();
			assert.equal(scroller.scrollTop, oldEnd);
			let top = oldEnd;
			const writes: number[] = [];
			// Chromium clamps to the end. Report the spring ourselves, counting only the list's writes.
			Object.defineProperty(scroller, "scrollTop", {
				get: () => top,
				set: (value: number) => {
					writes.push(value);
					top = value;
				},
			});
			const touch = (type: string, clientY: number) =>
				scroller.dispatchEvent(
					new TouchEvent(type, { touches: [new Touch({ identifier: 1, target: scroller, clientY })] }),
				);
			const scroll = (value: number) => {
				top = value;
				scroller.dispatchEvent(new Event("scroll"));
			};
			const away = () => document.querySelector("[data-transcript-to-end][data-shown]") !== null;
			touch("touchstart", 120);
			touch("touchmove", 240);
			scroll(oldEnd - 300);
			scroller.dispatchEvent(new Event("touchend"));
			scroller.dispatchEvent(new Event("scrollend"));
			await waitFor(() => assert.ok(away(), "away before the fling"), { timeout: 5000 });

			touch("touchstart", 240);
			touch("touchmove", 120);
			scroller.dispatchEvent(new Event("touchend"));
			scroll(oldEnd - 80);
			if (capped) {
				page.render(list(true));
				await waitFor(() => assert.ok(scroller.hasAttribute("data-capped")), { timeout: 5000 });
			}
			if (
				first === "small pull" ||
				first === "later growth" ||
				first === "late scroll" ||
				first === "spring alone" ||
				first === "slow spring" ||
				first === "short creep" ||
				first === "long creep"
			) {
				// iOS 27.2: positions from frames, relative to the first end.
				// No touch event after the lift, even when a finger caught the spring.
				const frame = () => new Promise((resolve) => requestAnimationFrame(resolve));
				const move = (offset: number, growth: number) => {
					answer.style.height = `${1200 + growth}px`;
					scroll(oldEnd + offset);
				};
				if (first === "short creep" || first === "long creep") {
					if (first === "short creep") {
						// Edge 32614. From 32675 the spring crept down to 32676
						// and held there from 384 to 602 ms. The finger pulled up 33.
						for (const past of [13, 44, 63, 75]) move(past, 0);
						for (const past of [91, 96, 98, 97, 95, 92, 89, 86, 82, 79, 76, 73, 70, 68, 65, 63]) move(past, 48);
						for (const past of [61, 62]) move(past, 72);
						for (let i = 0; i < 6; i++) await frame();
						answer.style.height = "1296px";
						for (const past of [61, 59, 57, 56, 54, 52, 51, 49, 47, 45, 44, 42, 41, 39, 37, 36]) move(past, 96);
						for (const past of [35, 33, 32, 31, 30, 29]) move(past, 120);
						answer.style.height = "1344px";
					} else {
						// Edge 37157. After twenty steps down, the last to 37255,
						// it held from 569 to 772 ms. The finger pulled up 72.
						for (const past of [30, 55, 70, 79]) move(past, 0);
						for (const past of [83, 87, 88, 87, 84, 81]) move(past, 24);
						for (const past of [77, 79, 80, 79]) move(past, 64);
						for (const past of [78, 80, 81, 82, 84, 85, 86, 87, 88, 89, 90, 91]) move(past, 96);
						for (const past of [92, 93, 94, 95, 96, 97, 98]) move(past, 156);
						for (let i = 0; i < 6; i++) await frame();
						answer.style.height = "1376px";
						for (const past of [97, 95, 93, 91, 89, 87]) move(past, 176);
						for (const past of [85, 83, 81, 79, 77, 75]) move(past, 196);
						for (const past of [73, 71, 69, 67, 65, 63, 61, 59, 57, 55, 53, 51, 49, 47, 45, 43, 41, 39])
							move(past, 244);
						for (const past of [38, 36, 34, 33, 31, 30, 29, 27, 26]) move(past, 268);
						answer.style.height = "1492px";
					}
					scroller.dispatchEvent(new Event("scrollend"));
					if (first === "short creep") answer.style.height = "1384px";
					await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
					assert.deepEqual(writes, [], "no pull back after the spring crept down");
					assert.equal(end() - top, first === "short creep" ? 155 : 266);
					assert.ok(away());
				} else if (first !== "spring alone" && first !== "slow spring") {
					// Edge 39297. At 414 ms the position came to rest at 39327. At 434 ms
					// the answer grew beyond it. At 670 ms the finger began to drag.
					for (const past of [15, 44, 63, 75, 80, 82, 81, 78, 74, 69, 64, 58, 53, 47]) move(past, 0);
					for (const past of [42, 40, 39, 38, 37, 35, 34, 33, 32, 31, 30]) move(past, 24);
					// Or the answer grows later, while the finger still holds the spring.
					if (first === "later growth") for (let i = 0; i < 5; i++) await frame();
					answer.style.height = "1248px";
					for (let i = 0; i < 6; i++) await frame();
					// A busy page can hear only the last position.
					if (first === "late scroll") move(-1, 96);
					else {
						for (const past of [28, 26, 24, 22]) move(past, 48);
						for (const past of [20, 19, 17, 15, 13, 11, 10, 8, 6, 5, 4, 2]) move(past, 72);
						for (const past of [1, 0, -1]) move(past, 96);
					}
					answer.style.height = "1336px";
					scroller.dispatchEvent(new Event("scrollend"));
					answer.style.height = "1368px";
					await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
					assert.deepEqual(writes, [], "no pull back to the growing end");
					assert.equal(end() - top, 169, "held one pixel above the first end");
					assert.ok(away());
				} else {
					// Edge 32078. At 315 ms the spring turned at 32136 and
					// crept toward the new end until scrollend at 1047 ms.
					move(16, 0);
					for (const past of [41, 60, 72, 79, 83, 84, 83, 80, 73, 69, 65]) move(past, 24);
					move(61, 48);
					// The same spring with three still frames at 32139, and
					// the answer growing past it just before the last 3 px.
					if (first === "slow spring") for (let i = 0; i < 4; i++) await frame();
					for (const past of [60, 59]) move(past, first === "slow spring" ? 88 : 48);
					move(58, 88);
					for (let i = 0; i < 6; i++) await frame();
					for (const past of [59, 60, 61, 62, 63, 64]) move(past, 88);
					for (const past of [65, 66, 67, 68, 69]) move(past, 120);
					for (const past of [70, 71]) move(past, 180);
					for (const past of [72, 73, 74]) move(past, 200);
					assert.deepEqual(writes, [], "no write in the spring");
					scroller.dispatchEvent(new Event("scrollend"));
					await waitFor(() => assert.equal(end() - top, 0, "followed from the spring alone"), { timeout: 5000 });
					assert.ok(!away());
				}
				return;
			}
			top = oldEnd + 22;
			if (first !== "growth") scroll(top);
			answer.style.height = "1224px";
			await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
			if (!capped) assert.equal(end(), oldEnd + 24);
			if (first === "growth") scroll(top);
			else {
				if (first === "wheel" || first === "touch") {
					// The turn is heard before the scrolling thread's last step down.
					scroll(oldEnd + 128);
					if (first === "wheel") scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -120 }));
					else {
						touch("touchstart", 120);
						touch("touchmove", 240);
					}
					scroll(oldEnd + 176);
					scroll(oldEnd + 90);
					if (first === "touch") scroller.dispatchEvent(new Event("touchend"));
					scroll(oldEnd + 10);
					scroll(oldEnd);
					scroller.dispatchEvent(new Event("scrollend"));
					await waitFor(() => assert.ok(away() || writes.length > 0), { timeout: 5000 });
					await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
					assert.deepEqual(writes, [], "the late step did not take back the turn");
					assert.ok(away(), "still off the end");
					scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: 140 }));
					scroll(end());
					await waitFor(() => assert.ok(!away(), "a fresh downward wheel rejoins"), { timeout: 5000 });
					return;
				}
				if (first === "past again" || first === "growth past again" || first === "short again") {
					// iOS: back past the end by 20 to 183 px in the same gesture.
					// The second spring must follow its own edge while the answer grows.
					scroll(oldEnd + 176);
					touch("touchstart", 120);
					touch("touchmove", 240);
					scroll(oldEnd - 180);
					touch("touchmove", 80);
					const next = end();
					if (first === "past again") {
						scroll(next);
						scroll(next + 183);
					}
					scroller.dispatchEvent(new Event("touchend"));
					if (first === "short again") {
						scroll(next - 3);
						scroller.dispatchEvent(new Event("scrollend"));
						await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
						assert.equal(end() - top, 3, "stopping short did not rejoin");
						assert.ok(away());
						return;
					}
					if (first === "growth past again") top = next + 20;
					answer.style.height = "1320px";
					await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
					if (first === "growth past again") scroll(top);
					scroll(next + 7);
					scroll(next);
					assert.deepEqual(writes, [], "no write in either spring");
					scroller.dispatchEvent(new Event("scrollend"));
					await waitFor(() => assert.equal(end() - top, 0, "followed from the second arrival"), { timeout: 5000 });
					assert.ok(!away());
					return;
				}
				if (first === "returned" || first === "shrunk") {
					scroll(oldEnd + 176);
					scroll(oldEnd + 90);
					if (first === "returned") {
						// One finger catches the spring, goes up, and comes back down to the end before it lifts.
						touch("touchstart", 120);
						touch("touchmove", 240);
						scroll(oldEnd - 60);
						touch("touchmove", 100);
						scroll(end());
						scroller.dispatchEvent(new Event("touchend"));
					} else {
						// The answer gets shorter than it was at the flick: the spring rests above the end it ran past.
						answer.style.height = "1180px";
						await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
						scroll(oldEnd + 30);
						scroll(end());
					}
					scroller.dispatchEvent(new Event("scrollend"));
					await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
					const rested = end();
					answer.style.height = "1300px";
					await waitFor(() => assert.ok(end() > rested && end() - top === 0, "followed from the end"), {
						timeout: 5000,
					});
					assert.ok(!away(), "no to-end button");
					return;
				}
				scroll(oldEnd + 176);
				for (const past of [128, 88, 52, 33, 18]) {
					answer.style.height = `${answer.offsetHeight + 24}px`;
					scroll(oldEnd + past);
				}
			}
			if (first === "interrupted") {
				touch("touchstart", 120);
				touch("touchmove", 240);
				scroll(oldEnd + 16);
				scroller.dispatchEvent(new Event("touchend"));
				scroller.dispatchEvent(new Event("scrollend"));
				await waitFor(() => assert.ok(away()), { timeout: 5000 });
				await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				assert.deepEqual(writes, [], "the new finger took the list");
				return;
			}
			scroll(oldEnd + 12);
			scroll(oldEnd + 4);
			scroll(oldEnd);
			if (first === "rounding") scroll(oldEnd - 2);
			if (first === "unheard") {
				// iOS reported no touch events when a finger caught the fling. It held
				// the old end, dragged 82 px above it and rested 251 px short of the new one.
				answer.style.height = "1369px";
				await new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
				for (const by of [1, 3, 10, 40, 82]) scroll(oldEnd - by);
				assert.equal(end() - top, 251);
				scroller.dispatchEvent(new Event("scrollend"));
				await new Promise((resolve) => setTimeout(resolve, SETTLE_MS + 100));
				assert.deepEqual(writes, [], "scrollend left the unheard finger's position alone");
				assert.ok(away(), "still off the end");
				return;
			}
			assert.deepEqual(writes, [], "no write in the spring");
			scroller.dispatchEvent(new Event("scrollend"));
			await waitFor(
				() => {
					assert.equal(end() - top, 0, "followed once the spring rested");
					assert.ok(!away(), "no to-end button");
				},
				{ timeout: 5000 },
			);
			if (!capped) assert.deepEqual(writes, [end()]);

			scroller.dispatchEvent(new WheelEvent("wheel", { deltaY: -2 }));
			scroll(end() - 2);
			await waitFor(() => assert.ok(away(), "a real upward turn leaves the end"), { timeout: 5000 });
			assert.equal(end() - top, 2);
		});
	}

	// WebKit, traced: on opening, 45 inline paths became chips together and the position slipped up 360 px.
	// At the end of a wheel turned down, a block swap slipped 48 px. Both left the heights unchanged.
	it("keeps following a growing answer when WebKit slips up on opening, during a downward wheel or after a flick", async (t) => {
		const page = await componentPage({ builtIns: [] });
		const supports = CSS.supports.bind(CSS);
		t.mock.method(CSS, "supports", (key: string, value?: string) =>
			value === undefined ? supports(key) : value === "-apple-system-body" || supports(key, value),
		);
		page.render(
			<div style={{ height: 400, display: "flex", flexDirection: "column" }}>
				<PlainList<Row>
					rows={[{ key: "edge" }, { key: "answer" }]}
					renderRow={({ key }) =>
						key === "edge" ? (
							<div style={{ height: 32 }} />
						) : (
							<>
								<code style={{ display: "block", height: 360 }}>build.ts</code>
								<div style={{ height: 900 }}>Answer</div>
							</>
						)
					}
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
		const fromEnd = () => scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop;
		const wheel = (deltaY: number) => scroller.dispatchEvent(new WheelEvent("wheel", { deltaY }));
		const move = (by: number) => {
			scroller.scrollTop += by;
			scroller.dispatchEvent(new Event("scroll"));
		};
		const away = () => document.querySelector("[data-transcript-to-end][data-shown]") !== null;
		// Force layout between removing the old code and inserting its replacement. The list
		// cannot learn of the smaller height from its resize observer.
		const code = scroller.querySelector("code")!;
		const chip = document.createElement("span");
		chip.style.cssText = code.style.cssText;
		const row = code.parentElement!;
		code.remove();
		const clamped = scroller.scrollTop;
		row.prepend(chip);
		assert.equal(fromEnd(), 360, `clamped to ${clamped}`);
		await waitFor(() => assert.equal(fromEnd(), 0, "followed through the swap"), { timeout: 5000 });
		assert.equal(away(), false, "still at the end");
		const before = scroller.scrollHeight;
		row.style.paddingBottom = "64px";
		await waitFor(
			() => {
				assert.ok(scroller.scrollHeight > before, "answer grew");
				assert.equal(fromEnd(), 0, "still following it");
			},
			{ timeout: 5000 },
		);

		// The same move without a swap, as for Find, still leaves the end.
		move(-360);
		await waitFor(() => assert.ok(away(), "a jump took the reader up"), { timeout: 5000 });
		wheel(360);
		move(360);
		assert.equal(fromEnd(), 0, "back at the end");

		// In the same turn so the quiet cannot have passed, even on a slow page.
		move(-48);
		assert.equal(fromEnd(), 48, "no write while the wheel still moves");
		await waitFor(() => assert.equal(fromEnd(), 0, "following again once the wheel rests"), { timeout: 5000 });
		assert.equal(away(), false, "no to-end button");

		// The same small move, this time asked for by a key during a downward wheel's tail.
		wheel(20);
		scroller.dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowUp" }));
		move(-48);
		await waitFor(() => assert.ok(away(), "the key left the end"), { timeout: 5000 });
		assert.equal(fromEnd(), 48, "where the reader put it");

		// A flick down reaches the end, then WebKit slips by one line in the two frames
		// between scrollend and permission to write. No finger asked for that move.
		const touch = (type: string, clientY: number) =>
			scroller.dispatchEvent(
				new TouchEvent(type, { touches: [new Touch({ identifier: 1, target: scroller, clientY })] }),
			);
		const flick = () => {
			touch("touchstart", 240);
			touch("touchmove", 120);
			move(fromEnd());
			scroller.dispatchEvent(new Event("touchend"));
			scroller.dispatchEvent(new Event("scrollend"));
		};
		flick();
		move(-24);
		assert.equal(fromEnd(), 24, "no write in the first frame after the lift");
		await waitFor(() => assert.equal(fromEnd(), 0, "followed through the slip after scrollend"), { timeout: 5000 });

		// A new finger in those same frames still takes the list away.
		move(-360);
		flick();
		touch("touchstart", 120);
		touch("touchmove", 240);
		move(-24);
		scroller.dispatchEvent(new Event("touchend"));
		scroller.dispatchEvent(new Event("scrollend"));
		await waitFor(() => assert.ok(away(), "the finger left the end"), { timeout: 5000 });
		assert.equal(fromEnd(), 24);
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
