// A group's band (`tab-bar.tsx`) on page stand-ins with the layout's real page facet on a desktop: one group of `p1`
// (with an icon) and `p2`, both closable, its host closing what `onClose` names. A tab draws its pane's icon before its
// title, nothing for a pane without one. A tab's close menu (a right press on it) offers Close to the right where a
// closable tab is to its right, and Close others closes the others through the host; a pane left alone has Close in
// its menu only; a middle press on a closable tab closes it through the host. The band's ⋯ holds the close menu of the
// tab in use, closing through the host. In a browser (`pane-layout.test.ts`): the host's history on a close, the
// drags, the focus marks and the forms by the viewport (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type PaneId, PaneLayout, paneTree } from "@earendil-works/p4/v1/web/layout";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";

const p1 = "p1" as PaneId;
const p2 = "p2" as PaneId;

/** `p1`'s icon. */
function Icon() {
	return <svg data-icon="p1" />;
}

/** A host of `p1` and `p2` in one group, `p1` in use; each close it gets recorded in `closes`, then applied. */
function Host({ closes }: { readonly closes: PaneId[][] }) {
	const [open, setOpen] = useState<readonly PaneId[]>([p1, p2]);
	const panes = open.map((pane) => ({
		pane,
		title: pane,
		closable: true,
		...(pane === p1 ? { icon: Icon } : {}),
		content: <p data-content={pane} />,
	}));
	return (
		<PaneLayout
			focused={p1}
			onChange={() => undefined}
			onClose={(closed) => {
				closes.push([...closed]);
				setOpen((now) => now.filter((pane) => !closed.includes(pane)));
			}}
			onFocus={() => undefined}
			panes={panes}
			tree={paneTree(open)}
		/>
	);
}

/** The first element `selector` matches, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

/** The texts of the items of `pane`'s open close menu, once it shows. */
async function items(pane: PaneId): Promise<readonly (string | null)[]> {
	await drawn(`[data-pane-menu='${pane}'][data-open] [role='menuitem']`);
	return [...document.querySelectorAll(`[data-pane-menu='${pane}'] [role='menuitem']`)].map(
		(item) => item.textContent,
	);
}

/** The item of `pane`'s open close menu reading `text`. */
const item = (pane: PaneId, text: string) =>
	[...document.querySelectorAll<HTMLElement>(`[data-pane-menu='${pane}'] [role='menuitem']`)].find(
		(each) => each.textContent === text,
	);

describe("a group's band", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The host drawn on a desktop; the closes it gets. */
	async function opened(): Promise<PaneId[][]> {
		page = await pageStandIns({ builtIns: ["layout"], viewport: DESKTOP }, context);
		const closes: PaneId[][] = [];
		page.render(<Host closes={closes} />);
		await drawn("[data-pane-tab='p2']");
		return closes;
	}

	it("draws a pane's icon before its title, nothing for a pane without one", async () => {
		await opened();
		assert.deepEqual(
			[p1, p2].map((pane) =>
				[...(document.querySelector(`[data-pane-tab='${pane}'] [role='tab']`)?.children ?? [])].map((child) =>
					child.querySelector("[data-icon]") !== null
						? "icon"
						: child.hasAttribute("data-pane-title")
							? "title"
							: "",
				),
			),
			[["icon", "title"], ["title"]],
			"p1's icon before its title; p2 its title alone",
		);
		assert.deepEqual(page!.errors, []);
	});

	it("closes through the host: the close menu's Close others, and a middle press", async () => {
		const closes = await opened();
		fireEvent.contextMenu(await drawn("[data-pane-tab='p1']"));
		assert.deepEqual(await items(p1), ["Close", "Close others", "Close to the right", "Close all"]);
		assert.equal(item(p1, "Close to the right")?.hasAttribute("data-disabled"), false, "p2, closable, to its right");
		await page!.user.click(item(p1, "Close others")!);
		await waitFor(() => assert.ok(document.querySelector("[data-pane-tab='p2']") === null, "p2 closed"));
		assert.deepEqual(closes, [[p2]], "the others closed through the host");
		await waitFor(() => assert.ok(document.querySelector("[data-pane-menu='p1'][data-open]") === null, "menu gone"));
		// The pane left alone has its one tab, whose menu closes it only.
		await drawn("[data-pane-solo='p1']");
		fireEvent.contextMenu(await drawn("[data-pane-tab='p1']"));
		assert.deepEqual(await items(p1), ["Close"], "a lone pane's menu");
		await page!.user.keyboard("{Escape}");
		await waitFor(() => assert.ok(document.querySelector("[data-pane-menu='p1'][data-open]") === null, "closed"));
		fireEvent(
			document.querySelector("[data-pane-tab='p1'] button")!,
			new MouseEvent("auxclick", { bubbles: true, button: 1 }),
		);
		await waitFor(() => assert.deepEqual(closes, [[p2], [p1]], "a middle press closes its tab through the host"));
		assert.deepEqual(page!.errors, []);
	});

	it("holds the close menu of the tab in use under its ⋯, closing through the host", async () => {
		const closes = await opened();
		await page!.user.click(await drawn("[data-pane-group-menu]"));
		assert.deepEqual(await items(p1), ["Close", "Close others", "Close to the right", "Close all"], "p1's menu");
		await page!.user.click(item(p1, "Close others")!);
		await waitFor(() => assert.deepEqual(closes, [[p2]], "the others closed through the host"));
		await waitFor(() => assert.ok(document.querySelector("[data-pane-tab='p2']") === null, "p2 closed"));
		assert.deepEqual(page!.errors, []);
	});
});
