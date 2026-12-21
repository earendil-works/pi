// What the pane layout hands its host (`PaneLayoutProps.onChange`, `PaneEdit`), on page stand-ins with the layout's
// real page facet: edits by ids, which the host applies to its whole tree (`applyPaneEdit`), the tree holding a pane
// the host doesn't list (`h`, hidden: its plugin away). A tab shown (desktop) and a chip pressed (phone) keep the
// hidden pane, and so does a divider stepped from the keyboard (the contexts report's C3). A divider dragged while the
// host adds a pane hands, at release, an edit the host applies to its tree as it is then, so the new pane stays (C4). A
// tab dropped on a band lands before the drawn tab under the pointer, a hidden tab before them in the group counting
// for nothing (page audit round 2: the drop's index counted drawn tabs against the stored group). A tab's or a
// divider's drag captures the pointer until its release, so a frame under it takes neither. A drag under way when
// the layout unmounts hands nothing at release. A tree with no tab at all is drawn as its one empty group.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	applyPaneEdit,
	groupOf,
	openPane,
	type PaneEdit,
	type PaneId,
	PaneLayout,
	type PaneNode,
	panesOf,
	paneTree,
	parsePaneTree,
} from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { useEffect, useLayoutEffect, useState } from "react";

/** A row of `g1` (p1, hidden h, p3; p1 shown) and `g2` (p2), half each. */
const TREE: PaneNode = parsePaneTree({
	kind: "split",
	direction: "row",
	sizes: [0.5, 0.5],
	children: [
		{ kind: "group", paneGroup: "g1", tabs: ["p1", "h", "p3"], active: "p1" },
		{ kind: "group", paneGroup: "g2", tabs: ["p2"], active: "p2" },
	],
})!;

/** What a case reads of its host: the edits it got and its tree after each render. */
type Seen = { readonly edits: PaneEdit[]; tree: PaneNode };

/**
 * A host of `TREE`'s listed panes (p1, p2, p3, and p4 once added), applying each edit to its whole tree. Keys while a
 * pointer is held: `a` adds p4 to g2 (as the agent opens a view), `u` unmounts the layout.
 */
function Host({ seen }: { readonly seen: Seen }) {
	const [tree, setTree] = useState<PaneNode>(TREE);
	const [mounted, setMounted] = useState(true);
	useLayoutEffect(() => {
		seen.tree = tree;
	});
	// The window's: a press may have focused a tab.
	useEffect(() => {
		const key = (event: KeyboardEvent) => {
			if (event.key === "a") setTree((now) => openPane(now, "p4" as PaneId, "p1" as PaneId));
			if (event.key === "u") setMounted(false);
		};
		window.addEventListener("keydown", key);
		return () => window.removeEventListener("keydown", key);
	}, []);
	const listed = (["p1", "p2", "p3", "p4"] as PaneId[]).filter((pane) => panesOf(tree).includes(pane));
	const panes = listed.map((pane) => ({ pane, title: pane, closable: false, content: <p data-content={pane} /> }));
	return (
		<div>
			<input data-keys="" />
			{mounted ? (
				<PaneLayout
					focused={"p1" as PaneId}
					onChange={(edit) => {
						seen.edits.push(edit);
						setTree((now) => applyPaneEdit(now, edit));
					}}
					onClose={() => undefined}
					onFocus={() => undefined}
					panes={panes}
					tree={tree}
				/>
			) : null}
		</div>
	);
}

/** The first element `selector` matches, once drawn. */
async function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

/** `element`'s box, as jsdom has none: `left` and `width` along the row, the rest fixed. */
function boxed(element: Element, left: number, width: number): void {
	element.getBoundingClientRect = () => new DOMRect(left, 0, width, 100);
}

describe("the layout's edits", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("keeps a hidden pane when a tab is shown and a divider is stepped (desktop)", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const seen: Seen = { edits: [], tree: TREE };
		page.render(<Host seen={seen} />);
		await page.user.click(await drawn("[data-pane-tab='p3'] [role='tab']"));
		await waitFor(() => assert.equal(groupOf(seen.tree, "p3" as PaneId)?.active, "p3"));
		assert.deepEqual(seen.edits, [{ kind: "activate", pane: "p3" }]);
		(await drawn("[data-pane-divider]")).focus();
		await page.user.keyboard("{ArrowRight}");
		await waitFor(() => assert.equal(seen.tree.kind === "split" ? seen.tree.sizes[0]?.toFixed(2) : "", "0.55"));
		assert.deepEqual(panesOf(seen.tree), ["p1", "h", "p3", "p2"], "the hidden pane kept");
		assert.equal(document.querySelectorAll("[data-pane-tab='h']").length, 0, "and not drawn");
		assert.deepEqual(page.errors, []);
	});

	it("keeps a hidden pane when a chip is pressed (phone)", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: PHONE }, context);
		const seen: Seen = { edits: [], tree: TREE };
		page.render(<Host seen={seen} />);
		assert.equal(document.querySelectorAll("[data-pane-chip='h']").length, 0, "no chip of the hidden pane");
		await page.user.click(await drawn("[data-pane-chip='p3'] [role='tab']"));
		await waitFor(() => assert.equal(groupOf(seen.tree, "p3" as PaneId)?.active, "p3"));
		assert.deepEqual(seen.edits, [{ kind: "activate", pane: "p3" }]);
		assert.deepEqual(panesOf(seen.tree), ["p1", "h", "p3", "p2"]);
		assert.deepEqual(page.errors, []);
	});

	it("applies a divider's drag at release to the tree as it is then: a pane added during the drag stays", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const seen: Seen = { edits: [], tree: TREE };
		page.render(<Host seen={seen} />);
		const keys = await drawn("[data-keys]");
		await page.user.click(keys);
		const divider = await drawn("[data-pane-divider]");
		boxed(divider.parentElement!, 0, 1000);
		await page.user.pointer([
			{ keys: "[MouseLeft>]", target: divider, coords: { clientX: 500, clientY: 50 } },
			{ target: divider, coords: { clientX: 700, clientY: 50 } },
		]);
		await page.user.keyboard("a");
		await waitFor(() => assert.ok(panesOf(seen.tree).includes("p4" as PaneId), "p4 added"));
		await page.user.pointer({ keys: "[/MouseLeft]", target: divider, coords: { clientX: 700, clientY: 50 } });
		await waitFor(() => assert.equal(seen.edits.length, 1));
		assert.equal(seen.edits[0]?.kind, "resize");
		assert.deepEqual(panesOf(seen.tree), ["p1", "h", "p3", "p2", "p4"], "p4 kept, h kept");
		assert.equal(seen.tree.kind === "split" ? seen.tree.sizes[0]?.toFixed(2) : "", "0.70");
		assert.deepEqual(page.errors, []);
	});

	it("drops a tab before the drawn tab under the pointer, a hidden tab before it counting for nothing", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const seen: Seen = { edits: [], tree: TREE };
		page.render(<Host seen={seen} />);
		const p1 = await drawn("[data-pane-tab='p1']");
		const p3 = await drawn("[data-pane-tab='p3']");
		boxed(p1, 0, 100);
		boxed(p3, 100, 100);
		const dragged = await drawn("[data-pane-tab='p2'] [role='tab']");
		// The point is on g1's band, left of p3's middle: p2 goes before p3 (drawn: p1, p3; stored: p1, h, p3).
		document.elementFromPoint = () => p3;
		await page.user.pointer([
			{ keys: "[MouseLeft>]", target: dragged, coords: { clientX: 600, clientY: 10 } },
			{ target: p3, coords: { clientX: 120, clientY: 10 } },
			{ keys: "[/MouseLeft]", target: p3, coords: { clientX: 120, clientY: 10 } },
		]);
		await waitFor(() => assert.equal(seen.edits.length, 1));
		assert.deepEqual(
			seen.edits,
			[{ kind: "move", pane: "p2", paneGroup: "g1", before: "p3" }],
			"the drop lands before the drawn tab under the pointer",
		);
		assert.deepEqual(panesOf(seen.tree), ["p1", "h", "p2", "p3"]);
		assert.deepEqual(page.errors, []);
	});

	// A widget's frame under the pointer took a tab drag's moves and its release: the drag never ended, its preview
	// stayed. The pressed element captures the pointer, so the page keeps both.
	for (const what of ["a tab's", "a divider's"] as const)
		it(`captures the pointer for ${what} drag until its release`, async () => {
			page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
			page.render(<Host seen={{ edits: [], tree: TREE }} />);
			const target =
				what === "a tab's" ? await drawn("[data-pane-tab='p2'] [role='tab']") : await drawn("[data-pane-divider]");
			boxed(target.closest("[data-pane-layout]")!, 0, 1000);
			const pointerIds: number[] = [];
			target.addEventListener("pointerdown", (event) => pointerIds.push(event.pointerId));
			await page.user.pointer({ keys: "[MouseLeft>]", target, coords: { clientX: 500, clientY: 10 } });
			const [pointerId] = pointerIds;
			assert.ok(pointerId !== undefined && target.hasPointerCapture(pointerId), "captured while pressed");
			await page.user.pointer({ keys: "[/MouseLeft]", target, coords: { clientX: 500, clientY: 10 } });
			assert.equal(target.hasPointerCapture(pointerId), false, "released with the pointer");
			assert.deepEqual(page.errors, []);
		});

	// Opus, ERNDL-1790 round 1: a tree with no tab at all drew nothing, so a host starting empty took no outside drop.
	it("draws a tree with no tab at all as its one empty group", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		page.render(
			<PaneLayout
				focused={undefined}
				onChange={() => undefined}
				onClose={() => undefined}
				onExternalDrop={() => undefined}
				onFocus={() => undefined}
				panes={[]}
				tree={paneTree([])}
			/>,
		);
		await drawn("[data-pane-group] [data-pane-body]");
		assert.equal(document.querySelectorAll("[data-pane-group]").length, 1, "one empty group");
		assert.deepEqual(page.errors, []);
	});

	for (const what of ["a tab's", "a divider's"] as const)
		it(`hands nothing for ${what} drag released after the layout unmounted`, async () => {
			page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
			const seen: Seen = { edits: [], tree: TREE };
			page.render(<Host seen={seen} />);
			const keys = await drawn("[data-keys]");
			await page.user.click(keys);
			const divider = await drawn("[data-pane-divider]");
			boxed(divider.parentElement!, 0, 1000);
			const p1 = await drawn("[data-pane-tab='p1']");
			boxed(p1, 0, 100);
			document.elementFromPoint = () => p1;
			const target = what === "a tab's" ? await drawn("[data-pane-tab='p2'] [role='tab']") : divider;
			await page.user.pointer([
				{ keys: "[MouseLeft>]", target, coords: { clientX: 500, clientY: 10 } },
				{ target, coords: { clientX: 20, clientY: 10 } },
			]);
			// The drag is under way: its ghost follows the pointer, or its sizes show.
			await waitFor(() =>
				assert.ok(
					what === "a tab's"
						? document.querySelector("[data-pane-ghost]") !== null
						: document.querySelector<HTMLElement>("[data-share]")?.dataset.share !== "0.500",
					"dragging",
				),
			);
			await page.user.keyboard("u");
			await waitFor(() => assert.equal(document.querySelectorAll("[data-pane-layout]").length, 0, "unmounted"));
			await page.user.pointer({ keys: "[/MouseLeft]", target: keys, coords: { clientX: 20, clientY: 10 } });
			assert.deepEqual(seen.edits, [], "no edit after the unmount");
			assert.deepEqual(panesOf(seen.tree), panesOf(TREE));
			assert.deepEqual(page.errors, []);
		});
});
