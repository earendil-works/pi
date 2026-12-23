// The transcript's list (`list/plain-list.tsx`) on page stand-ins: what only its life shows. A scroll places
// the rows at once, queueing no frame, so a frame the browser holds back (a suspended frame queue) keeps nothing of the
// list once it unmounted: not its props, nor what they close over (after an apply of plugins, the code of the
// generation it was rendered by); and when a row counts as laid out (`data-seen`). Scrolling, geometry and paint stay in the browser: `transcript-view.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { collected } from "../../../test/until.ts";
import { PlainList } from "../list/plain-list.tsx";

const pi = ids.workspace("pi");
const anna = ids.person("anna");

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
	let page: PageStandIns | undefined;
	let restore: (() => void) | undefined;

	afterEach(async () => {
		restore?.();
		restore = undefined;
		await page?.close(context);
		page = undefined;
	});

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
			const generation = { label: "Scroll to the end" };
			standIns.render(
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

	// Skipped before it was laid out, a row takes the placeholder's height, and the browser moves the reader as the rows
	// above them shrink (a reload into a gap of the conversation: `rail-search.test.ts`, "reload restores the visible
	// committed row inside a manually loaded gap").
	it("marks a row seen only once a frame laid it out, also one arriving while the first rows wait for theirs", async () => {
		const standIns = await pageStandIns(
			{
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				as: { person: anna, name: "Anna" },
				sizes: [{ selector: "[data-transcript-scroller]", height: 600 }],
			},
			context,
		);
		page = standIns;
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
		);
		const seen = () =>
			[...document.querySelectorAll("[data-seen] > [data-row]")].map((row) => row.getAttribute("data-row"));
		const drawn = (key: string) =>
			waitFor(() => assert.ok(document.querySelector(`[data-row="${key}"]`) !== null, `${key} drawn`));
		standIns.render(list(["b", "c"]));
		await drawn("c");
		frame();
		standIns.render(list(["b", "c", "d"]));
		await drawn("d");
		assert.deepEqual(seen(), []);
		frame();
		assert.deepEqual(seen(), ["edge", "b", "c"], "the first rows, not the one no frame laid out yet");
		frame();
		frame();
		assert.deepEqual(seen(), ["edge", "b", "c", "d"]);
	});
});
