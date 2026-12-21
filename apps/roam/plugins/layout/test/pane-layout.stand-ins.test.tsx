// A group's band (`tab-bar.tsx`) on page stand-ins with the layout's real page facet on a desktop: one group of `p1`
// (with an icon) and `p2`, both closable, its host closing what `onClose` names. A tab draws its pane's icon before its
// title, nothing for a pane without one. A tab's close menu (a right press on it) offers Close to the right where a
// closable tab is to its right, and Close others closes the others through the host; a pane left alone has Close in its
// menu only; a middle press on a closable tab closes it through the host. The band's ⋯ holds the close menu of the tab
// in use, closing through the host. The host's end for a group (`groupEnd`) follows each group's tabs, before its ⋯; on
// a phone the shown pane's group's follows the chips. A plugin's `PaneTab` with `replaces` draws each tab inside the
// built-in band, its × closing through the host; a plugin's `PaneTabBar` with `replaces` draws the band, marked as the
// layout's (`band`, each tab's `mark`), the host's end in it. In a browser (`pane-layout.test.ts`): the host's history on
// a close, the drags (a replaced band's tab among them), the focus marks and the forms by the viewport (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import {
	groupOf,
	type PaneGroupId,
	type PaneId,
	PaneLayout,
	paneTree,
	splitPane,
} from "@earendil-works/pi-roam/v1/web/layout";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useState } from "react";
import layoutBandReplaced from "../../../test/plugins/layout-band-replaced/web.tsx";
import layoutTabReplaced from "../../../test/plugins/layout-tab-replaced/web.tsx";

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

	it("lists the group's tabs and the shown tab's close actions under ⋯, closing through the host", async () => {
		const closes = await opened();
		await page!.user.click(await drawn("[data-pane-group-menu]"));
		assert.deepEqual(await items(p1), ["p1", "p2", "Close", "Close others", "Close to the right", "Close all"]);
		assert.equal((await drawn("[data-pane-pick='p1']")).getAttribute("aria-current"), "true");
		await page!.user.click(item(p1, "Close others")!);
		await waitFor(() => assert.deepEqual(closes, [[p2]], "the others closed through the host"));
		await waitFor(() => assert.ok(document.querySelector("[data-pane-tab='p2']") === null, "p2 closed"));
		await waitFor(() => assert.ok(document.querySelector("[data-pane-menu][data-open]") === null));
		await page!.user.click(await drawn("[data-pane-group-menu]"));
		assert.deepEqual(await items(p1), ["Close"], "the same menu for one tab");
		assert.deepEqual(page!.errors, []);
	});
});

/** `p1` and `p2` in one group. */
const ONE = paneTree([p1, p2]);

/** `p1` and `p2` split side by side. */
const SPLIT = splitPane(ONE, p2, groupOf(ONE, p1)!.paneGroup, "right");

/** `SPLIT`, `p2` focused, each group's end naming its group. */
function Split() {
	return (
		<PaneLayout
			focused={p2}
			groupEnd={(group: PaneGroupId) => <button data-end={group} type="button" />}
			onChange={() => undefined}
			onClose={() => undefined}
			onFocus={() => undefined}
			panes={[p1, p2].map((pane) => ({ pane, title: pane, closable: true, content: <p data-content={pane} /> }))}
			tree={SPLIT}
		/>
	);
}

describe("a group's end", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	/** The split host drawn at `viewport`. */
	async function opened(viewport: Viewport): Promise<void> {
		page = await pageStandIns({ builtIns: ["layout"], viewport }, context);
		page.render(<Split />);
		await drawn("[data-content='p2']");
	}

	it("follows each group's tabs, before its ⋯ (desktop)", async () => {
		await opened(DESKTOP);
		const bands = [...document.querySelectorAll<HTMLElement>("[data-pane-group]")];
		assert.equal(bands.length, 2);
		for (const band of bands) {
			const parts = [...band.querySelector("[data-pane-tabs]")!.children].map((child) =>
				child.hasAttribute("data-pane-group-end")
					? `end ${child.querySelector<HTMLElement>("[data-end]")?.dataset.end}`
					: child.querySelector("[role='tablist']") !== null
						? "tabs"
						: child.hasAttribute("data-pane-group-menu")
							? "menu"
							: "",
			);
			assert.deepEqual(parts, ["tabs", `end ${band.dataset.paneGroup}`, "menu"], "its own end after its tabs");
		}
		assert.deepEqual(page!.errors, []);
	});

	it("follows the chips with the shown pane's group's (phone)", async () => {
		await opened(PHONE);
		const shown = document.querySelector<HTMLElement>("[data-pane-group-end] [data-end]");
		assert.equal(document.querySelectorAll("[data-end]").length, 1, "one end after the chips");
		assert.equal(shown?.dataset.end, groupOf(SPLIT, p2)!.paneGroup, "the shown pane's group's");
		assert.deepEqual(page!.errors, []);
	});
});

describe("a redesigned band", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	it("draws a plugin's PaneTab, replaced with replaces, in the built-in band; its × closes through the host", async () => {
		page = await pageStandIns(
			{
				builtIns: ["layout"],
				viewport: DESKTOP,
				facets: [{ name: "layout-tab-replaced", facet: layoutTabReplaced }],
			},
			context,
		);
		const closes: PaneId[][] = [];
		page.render(<Host closes={closes} />);
		await drawn("[role='tablist'] [data-pane-tab='p2'][data-test-my-tab='']");
		assert.equal(document.querySelector("[data-pane-tab='p1']")?.getAttribute("data-test-my-tab"), "active");
		assert.ok(document.querySelector("[role='tab']") === null, "the built-in tabs replaced");
		assert.ok(document.querySelector("[data-pane-tabs] [data-pane-group-menu]") !== null, "the built-in band's ⋯");
		await page.user.click(await drawn("[data-test-my-close='p2']"));
		await waitFor(() => assert.ok(document.querySelector("[data-pane-tab='p2']") === null, "p2 closed"));
		assert.deepEqual(closes, [[p2]]);
		assert.deepEqual(page.errors, []);
	});

	it("draws a plugin's PaneTabBar, replaced with replaces, marked as the layout's, the host's end in it", async () => {
		page = await pageStandIns(
			{
				builtIns: ["layout"],
				viewport: DESKTOP,
				facets: [{ name: "layout-band-replaced", facet: layoutBandReplaced }],
			},
			context,
		);
		page.render(<Split />);
		const band = await drawn("[data-pane-group] > [data-pane-tabs][data-test-my-band]");
		assert.equal(document.querySelectorAll("[data-test-my-band]").length, 2, "one band a group");
		assert.ok(document.querySelector("[role='tablist']") === null, "the built-in band replaced");
		assert.ok(band.querySelector("[data-pane-tab] + [data-test-my-close]") !== null, "each tab marked");
		assert.equal(document.querySelectorAll("[data-test-my-band] [data-end]").length, 2, "each group's end");
		assert.deepEqual(page.errors, []);
	});
});
