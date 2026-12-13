// How the pane layout tells its host the person chose another pane (`PaneLayoutProps.onFocus`, `PaneFocus`), on page
// stand-ins with the layout's real page facet on a desktop, two panes side by side: a press in another pane's body or
// header focuses it by press once its click is over (the host moves the focus in place), also where the view stops the
// click; a press whose click opens something (moves the page to another history entry) focuses nothing, the open's step
// being the only one, also when Back returned to the press's entry before the click was over; a press on another pane's tab focuses by tab (a step, and no press before it: the band is the
// tabs' own), and a press in the focused pane calls nothing. The history moves a host makes of them:
// `pane-layout.test.ts`, in a browser. A group whose active pane the host gives no `Pane` (its body blank) focuses
// nothing; nested in a pane, a press there focuses that pane only.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { navigate, useScreenId } from "@earendil-works/p4/v1/web";
import {
	type PaneFocus,
	type PaneId,
	PaneLayout,
	type PaneNode,
	parsePaneTree,
} from "@earendil-works/p4/v1/web/layout";
import { fireEvent, waitFor } from "@testing-library/dom";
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
 * A host of the two panes, p1 focused at first, p1 with a header, p2 with a button that opens another address
 * (`data-open`) and one that stops its click (`data-stops`), and the history entry it was drawn at (`data-screen`);
 * each focus change recorded in `calls`.
 */
function Host({ calls }: { readonly calls: [PaneId, PaneFocus["by"]][] }) {
	const [tree, setTree] = useState<PaneNode>(TWO);
	const [focused, setFocused] = useState("p1" as PaneId);
	const panes = (["p1", "p2"] as PaneId[]).map((pane) => ({
		pane,
		title: pane,
		closable: false,
		header: pane === "p1" ? <span data-head="p1">head</span> : undefined,
		render: () => (
			<div>
				<p data-content={pane}>{pane}</p>
				{pane === "p2" && (
					<>
						<button data-open="" onClick={() => navigate("/elsewhere")} type="button">
							open
						</button>
						<button data-stops="" onClick={(event) => event.stopPropagation()} type="button">
							stops
						</button>
					</>
				)}
			</div>
		),
	}));
	return (
		<>
			<i data-screen={useScreenId()} />
			<PaneLayout
				focused={focused}
				onChange={setTree}
				onClose={() => undefined}
				onFocus={(pane, { by }) => {
					calls.push([pane, by]);
					setFocused(pane);
				}}
				panes={panes}
				tree={tree}
			/>
		</>
	);
}

/** Waits until the host got `count` focus calls (a press's comes once its click is over). */
function focusCalls(calls: readonly unknown[], count: number): Promise<void> {
	return waitFor(() => assert.ok(calls.length >= count, `${count} focus calls`));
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
		await focusCalls(calls, 1);
		assert.deepEqual(calls, [["p2", "press"]], "a press in another pane's body");
		await page.user.click(await drawn("[data-content='p2']"));
		// The next focus is p1's alone: the press in the focused pane called nothing.
		await page.user.click(await drawn("[data-head='p1']"));
		await focusCalls(calls, 2);
		assert.deepEqual(
			calls.slice(1),
			[["p1", "press"]],
			"a press in the focused pane: nothing; one in another's header",
		);
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		await focusCalls(calls, 3);
		assert.deepEqual(calls.slice(2), [["p2", "tab"]], "a press on another pane's tab: by tab alone");
		assert.deepEqual(page.errors, []);
	});

	it("focuses nothing by a press whose click opens something: the open's step is the only one", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		const before = page.log.moves.length;
		await page.user.click(await drawn("[data-open]"));
		assert.deepEqual(page.log.moves.slice(before), [{ kind: "push", to: "/elsewhere" }], "the open's push alone");
		// p2's tab focuses it by tab: it wasn't focused by the press.
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		await focusCalls(calls, 1);
		assert.deepEqual(calls, [["p2", "tab"]], "the press's click opened: no focus");
		assert.deepEqual(page.errors, []);
	});

	it("focuses nothing by a press whose click opened something, also once Back returned before the click was over", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		const open = await drawn("[data-open]");
		const screen = () => document.querySelector("[data-screen]")!.getAttribute("data-screen");
		const before = screen();
		// The press and its click, the open drawn, then Back, all before the press's focus would be asked (a task after
		// the click): the page is on the entry the press began on again, yet the click opened something.
		fireEvent.pointerDown(open);
		fireEvent.click(open);
		await waitFor(() => assert.ok(screen() !== before, "the open drawn"));
		page.back();
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		await focusCalls(calls, 1);
		assert.deepEqual(calls, [["p2", "tab"]], "the press's click opened, Back or not: no focus");
		assert.deepEqual(page.errors, []);
	});

	it("focuses by a press whose click the view stops", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: [PaneId, PaneFocus["by"]][] = [];
		page.render(<Host calls={calls} />);
		await page.user.click(await drawn("[data-stops]"));
		// p2's tab then focuses nothing: the press did.
		await page.user.click(await drawn("[data-pane-tab='p2'] [role='tab']"));
		await focusCalls(calls, 1);
		assert.deepEqual(calls, [["p2", "press"]], "a stopped click's press focuses");
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1734 round 1: the press focused the tree's active pane, which the host gave no `Pane`.
	it("focuses nothing by a press in a group whose active pane the host doesn't give", async () => {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const calls: PaneId[] = [];
		const p1 = "p1" as PaneId;
		page.render(
			<PaneLayout
				focused={p1}
				onChange={() => undefined}
				onClose={() => undefined}
				onFocus={(pane) => calls.push(pane)}
				panes={[{ pane: p1, title: "p1", closable: false, render: () => <p>p1</p> }]}
				tree={sideBySide("missing")}
			/>,
		);
		await page.user.click(await drawn("[data-pane-group='g2'] [data-pane-body]"));
		assert.deepEqual(calls, []);
		assert.deepEqual(page.errors, []);
	});

	// Astra, ERNDL-1734 round 1 recheck: the press is inside the outer pane, which the host gives, so it focuses that
	// one; the blank group inside it calls nothing.
	it("focuses the outer pane by a press in a blank group nested in it, and nothing for the blank group", async () => {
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
					{ pane: p1, title: "p1", closable: false, render: () => <p>p1</p> },
					{
						pane: "p2" as PaneId,
						title: "p2",
						closable: false,
						render: () => <PaneLayout {...props} focused={undefined} panes={[]} tree={blank} />,
					},
				]}
				tree={TWO}
			/>,
		);
		await page.user.click(await drawn("[data-pane-group='blank'] [data-pane-body]"));
		await focusCalls(calls, 1);
		assert.deepEqual(calls, ["p2"]);
		assert.deepEqual(page.errors, []);
	});
});
