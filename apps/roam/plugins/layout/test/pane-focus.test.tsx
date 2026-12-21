// How the pane layout tells its host the person chose another pane (`PaneLayoutProps.onFocus`, `PaneFocus`), on page
// stand-ins with the layout's real page facet on a desktop, two panes side by side: a press in another pane's body or
// header focuses it by press (the host moves the focus in place), a press on another pane's tab by tab (a step, and no
// press before it: the band is the tabs' own), and a press in the focused pane calls nothing. A press on a control in
// another pane (a button, a link, a file tree's row: `role="treeitem"`) calls nothing: it is that control's act alone;
// one on its text or in a field there focuses by press; a middle or right press calls nothing. The history moves a host
// makes of them: `pane-layout.test.ts`, in a browser. A group the host gives no `Pane` of is not drawn, one whose
// active pane it gives none for shows its first given tab; a press in a nested layout that draws nothing focuses the
// pane it is in only.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	applyPaneEdit,
	type PaneFocus,
	type PaneId,
	PaneLayout,
	type PaneNode,
	parsePaneTree,
} from "@earendil-works/pi-roam/v1/web/layout";
import { waitFor } from "@testing-library/dom";
import { useState } from "react";

/** Two groups side by side, p1's and `second`'s, each its pane active. */
function sideBySide(second: string): PaneNode {
	return parsePaneTree({
		kind: "split",
		direction: "row",
		sizes: [0.5, 0.5],
		children: [
			{ kind: "group", paneGroup: "g1", tabs: ["p1"], active: "p1" },
			{ kind: "group", paneGroup: "g2", tabs: [second], active: second },
		],
	})!;
}

const TWO = sideBySide("p2");

/**
 * A host of the two panes, p1 focused at first, p1 with a header, p2 with a button (`data-button`), a link
 * (`data-link`), a file tree's row (`data-row`, a `treeitem`), a field (`data-field`), a select and a checkbox; each
 * focus change recorded in `calls`.
 */
function Host({ calls }: { readonly calls: [PaneId, PaneFocus["by"]][] }) {
	const [tree, setTree] = useState<PaneNode>(TWO);
	const [focused, setFocused] = useState("p1" as PaneId);
	const panes = (["p1", "p2"] as PaneId[]).map((pane) => ({
		pane,
		title: pane,
		closable: false,
		header: pane === "p1" ? <span data-head="p1">head</span> : undefined,
		content: (
			<div>
				<p data-content={pane}>{pane}</p>
				{pane === "p2" && (
					<>
						<button data-button="" type="button">
							open
						</button>
						<a data-link="" href="/elsewhere" onClick={(event) => event.preventDefault()}>
							link
						</a>
						<div data-row="" role="treeitem" tabIndex={-1} aria-selected={false}>
							row
						</div>
						<input data-field="" />
						<select data-select="">
							<option>one</option>
						</select>
						<input data-check="" type="checkbox" />
					</>
				)}
			</div>
		),
	}));
	return (
		<PaneLayout
			focused={focused}
			onChange={(edit) => setTree((now) => applyPaneEdit(now, edit))}
			onClose={() => undefined}
			onFocus={(pane, { by }) => {
				calls.push([pane, by]);
				setFocused(pane);
			}}
			panes={panes}
			tree={tree}
		/>
	);
}

/** The first element `selector` matches, once drawn. */
async function drawn(selector: string): Promise<Element> {
	return waitFor(() => {
		const element = document.querySelector(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

describe("a pane's focus by press and by tab", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("focuses by press in another pane's body or header, by tab on its tab; a press in the focused pane calls nothing", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		await page.user.click(await drawn("[data-content='p2']"));
		assert.deepEqual(calls, [["p2", "press"]], "a press in another pane's body");
		await page.user.click(await drawn("[data-content='p2']"));
		assert.deepEqual(calls, [["p2", "press"]], "a press in the focused pane: nothing");
		await page.user.click(await drawn("[data-head='p1']"));
		assert.deepEqual(calls.slice(1), [["p1", "press"]], "a press in another pane's header");
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		assert.deepEqual(calls.slice(2), [["p2", "tab"]], "a press on another pane's tab: by tab alone");
		assert.deepEqual(page.errors, []);
	});

	for (const [what, selector] of [
		["a button", "[data-button]"],
		["a link", "[data-link]"],
		["a file tree's row", "[data-row]"],
		["a select", "[data-select]"],
		["a checkbox", "[data-check]"],
	] as const)
		it(`focuses nothing by a press on ${what} in another pane: it is that control's act alone`, async () => {
			page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
			const calls: [PaneId, PaneFocus["by"]][] = [];
			page.render(<Host calls={calls} />);
			await page.user.click(await drawn(selector));
			// p2's tab then focuses it by tab: the press focused nothing.
			await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
			assert.deepEqual(calls, [["p2", "tab"]], "a press on a control focuses nothing");
			assert.deepEqual(page.errors, []);
		});

	it("focuses nothing by a middle or a right press in another pane", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		const content = await drawn("[data-content='p2']");
		await page.user.pointer({ keys: "[MouseMiddle]", target: content });
		await page.user.pointer({ keys: "[MouseRight]", target: content });
		// p2's tab then focuses it by tab: neither press focused it.
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		assert.deepEqual(calls, [["p2", "tab"]], "only the primary button presses");
		assert.deepEqual(page.errors, []);
	});

	it("focuses by press for a press in a field in another pane", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		await page.user.click(await drawn("[data-field]"));
		assert.deepEqual(calls, [["p2", "press"]], "a field's press focuses its pane");
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1734 round 1: the press focused the tree's active pane, which the host gave no `Pane`. A group none of
	// whose panes the host gives is not drawn at all now; one whose active pane it doesn't give shows its first given tab.
	it("draws no group the host gives no pane of, and shows a group's first given tab where its active one isn't", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: PaneId[] = [];
		const p1 = "p1" as PaneId;
		const tree = parsePaneTree({ kind: "group", paneGroup: "g1", tabs: ["missing", "p1"], active: "missing" })!;
		page.render(
			<>
				<PaneLayout
					focused={undefined}
					onChange={() => undefined}
					onClose={() => undefined}
					onFocus={(pane) => calls.push(pane)}
					panes={[{ pane: p1, title: "p1", closable: false, content: <p data-content="p1">p1</p> }]}
					tree={tree}
				/>
				<PaneLayout
					focused={p1}
					onChange={() => undefined}
					onClose={() => undefined}
					onFocus={(pane) => calls.push(pane)}
					panes={[{ pane: p1, title: "p1", closable: false, content: <p>p1</p> }]}
					tree={sideBySide("missing")}
				/>
			</>,
		);
		await drawn("[data-pane-group='g1'] [data-content='p1']");
		assert.equal(document.querySelectorAll("[data-pane-group='g2']").length, 0, "no group of no given pane");
		assert.equal(document.querySelectorAll("[data-pane-divider]").length, 0, "no divider beside it");
		await page.user.click(await drawn("[data-content='p1']"));
		assert.deepEqual(calls, ["p1"], "the shown tab focuses");
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1734 round 1 recheck: the press is inside the outer pane, which the host gives, so it focuses that
	// one; the nested layout, which draws no group (it gives no pane), calls nothing.
	it("focuses the outer pane by a press in a nested layout that draws no group", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: PaneId[] = [];
		const p1 = "p1" as PaneId;
		const blank = parsePaneTree({ kind: "group", paneGroup: "blank", tabs: ["missing"], active: "missing" })!;
		const props = {
			onChange: () => undefined,
			onClose: () => undefined,
			onFocus: (pane: PaneId) => calls.push(pane),
		};
		page.render(
			<PaneLayout
				{...props}
				focused={p1}
				panes={[
					{ pane: p1, title: "p1", closable: false, content: <p>p1</p> },
					{
						pane: "p2" as PaneId,
						title: "p2",
						closable: false,
						content: <PaneLayout {...props} focused={undefined} panes={[]} tree={blank} />,
					},
				]}
				tree={TWO}
			/>,
		);
		await page.user.click(await drawn("[data-pane-group='g2'] [data-pane-layout]"));
		assert.deepEqual(calls, ["p2"]);
		assert.equal(document.querySelectorAll("[data-pane-group='blank']").length, 0, "the blank group is not drawn");
		assert.deepEqual(page.errors, []);
	});
});
