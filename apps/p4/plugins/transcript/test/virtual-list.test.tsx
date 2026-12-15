// The transcript's virtual list (`list/virtual-list.tsx`) on page stand-ins: what only its life shows. A scroll queues
// the rows' placing for the next frame; the list unmounting cancels it, so a frame the browser holds back (a suspended
// frame queue) keeps nothing of the list: not its props, nor what they close over (after an apply of plugins, the code
// of the generation it was rendered by). Scrolling, geometry and paint stay in the browser: `transcript-view.test.ts`.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { collected } from "../../../test/until.ts";
import { VirtualList } from "../list/virtual-list.tsx";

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

describe("the transcript's virtual list", () => {
	let page: PageStandIns | undefined;
	let restore: (() => void) | undefined;

	afterEach(async () => {
		restore?.();
		restore = undefined;
		await page?.close(context);
		page = undefined;
	});

	// Hot swap review of the reverts (Astra): the unmount stopped the glide and the stay timer but not a queued placing
	// frame, whose `place` read the list's props through `latest`: a frame held back kept the transcript's render scope
	// and the retired tool cards in it.
	it("cancels a queued placing frame as it unmounts, keeping nothing of its props", async () => {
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
					heights={new Map()}
					estimate={() => generation.estimate}
					measured={() => {}}
					renderRow={() => null}
					anchorOf={(row) => row.key}
					anchorAliasOf={() => undefined}
					restoreAnchor={() => false}
					holding={false}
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
		assert.equal(frames.held.size, 1, "the scroll queued the placing");
		standIns.render(null);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-transcript-scroller]") === null, "the list unmounted"),
		);
		assert.equal(frames.held.size, 0, "the unmount cancelled the queued frame");
		// React's own leftovers of the tree it replaced (the root's previous tree, the last event's target) go with its
		// next commit and the next event, as on a page after an apply: the remount, then the reader's next input.
		standIns.render(<button data-next="" type="button" />);
		await waitFor(() => assert.ok(document.querySelector("[data-next]") !== null, "the next commit"));
		document.querySelector("[data-next]")!.dispatchEvent(new window.MouseEvent("click", { bubbles: true }));
		assert.ok(await collected([kept]), "nothing the props closed over kept");
	});
});
