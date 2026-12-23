// A pane kept mounted (`Pane.keepMounted`, `pane-splits.tsx`, `pane-chips.tsx`) in a page of its own with the layout's
// real page facet, on a desktop (one group's tabs) and on a phone (chips): one group of `k`, kept mounted, and `p`, not.
// Each pane's content holds state of its own (a field's text). Showing `p` keeps `k`'s content mounted, hidden (the same
// element, its text kept, never taken out of the document: a frame moved there loads anew), and showing `k` again shows
// that mount, each knowing whether it shows (`usePaneShown`); showing `k` unmounts `p`, whose text is gone when it
// shows again. The shown pane is the only body the layout marks as one (`data-pane-body` on a phone). Closed while
// hidden, `k` is unmounted and its element gone.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, closePage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	applyPaneEdit,
	closePanes,
	type PaneId,
	PaneLayout,
	type PaneNode,
	panesOf,
	parsePaneTree,
	usePaneShown,
} from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

/** One group of two tabs, `k` shown. */
const ONE_GROUP: PaneNode = parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["k", "p"], active: "k" })!;

/** A pane's content with state of its own (a field's text), saying whether its pane shows (`usePaneShown`). */
function Field({ pane }: { readonly pane: string }) {
	const [text, setText] = useState("");
	const shown = usePaneShown();
	return (
		<input
			data-shown={shown ? "yes" : "no"}
			data-text={pane}
			onChange={(event) => setText(event.target.value)}
			value={text}
		/>
	);
}

/** A host of `k` (kept mounted) and `p` (not), showing the pane the person picks, closing the ones they close. */
function Host() {
	const [tree, setTree] = useState<PaneNode>(ONE_GROUP);
	const [focused, setFocused] = useState("k" as PaneId);
	const panes = panesOf(tree).map((pane) => ({
		pane,
		title: pane,
		closable: true,
		keepMounted: pane === "k",
		content: <Field pane={pane} />,
	}));
	return (
		<PaneLayout
			focused={focused}
			onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
			onClose={(closed) => setTree((now) => closePanes(now, closed, focused).tree)}
			onFocus={(pane) => {
				setFocused(pane);
				setTree((now) => (now.kind === "group" ? { ...now, active: pane } : now));
			}}
			panes={panes}
			tree={tree}
		/>
	);
}

/** Pane `pane`'s field, once it is drawn. */
async function field(pane: string): Promise<HTMLInputElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLInputElement>(`[data-text='${pane}']`);
		assert.ok(element !== null, `${pane}'s content is mounted`);
		return element;
	});
}

/** Records whether `element` is taken out of the document (it or an ancestor removed, also to be put back elsewhere). */
function watchRemoval(element: Element): { readonly removed: () => boolean; readonly stop: () => void } {
	let removed = false;
	const observer = new MutationObserver((records) => {
		for (const record of records)
			for (const node of record.removedNodes) if (node === element || node.contains(element)) removed = true;
	});
	observer.observe(document.body, { childList: true, subtree: true });
	return {
		removed: () => {
			for (const record of observer.takeRecords())
				for (const node of record.removedNodes) if (node === element || node.contains(element)) removed = true;
			return removed;
		},
		stop: () => observer.disconnect(),
	};
}

/** Whether `element` is drawn: no ancestor kept hidden. */
function drawn(element: Element): boolean {
	return element.closest("[data-pane-kept]") === null;
}

/** Each form: its name, its viewport and the selector of a pane's tab (on a phone, its chip). */
const FORMS = [
	["a group's tabs on a desktop", DESKTOP, (pane: string) => `[data-pane-tab='${pane}'] [role='tab']`],
	["the chips on a phone", PHONE, (pane: string) => `[data-pane-chip='${pane}'] [role='tab']`],
] as const;

describe("a pane kept mounted", () => {
	let page: ComponentPage | undefined;
	afterEach(() => closePage());

	for (const [form, viewport, tab] of FORMS) {
		it(`stays mounted, hidden, while another pane shows, and an unkept one doesn't: ${form}`, async () => {
			page = await componentPage({ builtIns: ["layout"], viewport });
			page.render(<Host />);
			const kept = await field("k");
			await page.user.type(kept, "kept");
			const removal = watchRemoval(kept);
			await page.user.click(document.querySelector(tab("p"))!);
			const other = await field("p");
			assert.ok(drawn(other), "p shows");
			assert.ok(document.querySelector("[data-text='k']") === kept, "k's content is the same mount");
			assert.ok(!drawn(kept), "k is hidden");
			assert.equal(kept.value, "kept", "k's state survives");
			await waitFor(() => assert.equal(kept.dataset.shown, "no", "k knows it is hidden"));
			assert.equal(other.dataset.shown, "yes", "p knows it shows");
			if (viewport === PHONE)
				assert.deepEqual(
					[...document.querySelectorAll("[data-pane-body]")].map((body) => body.getAttribute("data-pane")),
					["p"],
					"only the shown pane is the body",
				);
			await page.user.type(other, "gone");
			await page.user.click(document.querySelector(tab("k"))!);
			await waitFor(() => assert.ok(document.querySelector("[data-text='p']") === null, "p is unmounted"));
			assert.ok(document.querySelector("[data-text='k']") === kept, "k shows the same mount again");
			assert.ok(drawn(kept), "k shows");
			assert.equal(kept.value, "kept");
			await waitFor(() => assert.equal(kept.dataset.shown, "yes", "k knows it shows again"));
			assert.equal(removal.removed(), false, "k never left the document");
			removal.stop();
			await page.user.click(document.querySelector(tab("p"))!);
			assert.equal((await field("p")).value, "", "p starts afresh");
			assert.deepEqual(page.errors, []);
		});

		it(`goes when it is closed while hidden: ${form}`, async () => {
			page = await componentPage({ builtIns: ["layout"], viewport });
			page.render(<Host />);
			await field("k");
			await page.user.click(document.querySelector(tab("p"))!);
			const other = await field("p");
			assert.ok(document.querySelector("[data-pane-kept='k']") !== null, "k is kept, hidden");
			// A tab not in use has its × only under the pointer, which shows no other pane.
			if (viewport === DESKTOP) await page.user.hover(document.querySelector(tab("k"))!);
			assert.ok(document.querySelector("[data-pane-kept='k']") !== null, "k is still kept, hidden");
			assert.ok(other.isConnected && drawn(other), "p still shows");
			await page.user.click(document.querySelector("[data-pane-close='k']")!);
			await waitFor(() => assert.ok(document.querySelector("[data-text='k']") === null, "k is unmounted"));
			assert.ok(document.querySelector("[data-pane-kept]") === null, "its element is gone");
			assert.ok(document.querySelector("[data-text='p']") === other && drawn(other), "p shows, the same mount");
			assert.deepEqual(page.errors, []);
		});
	}
});
