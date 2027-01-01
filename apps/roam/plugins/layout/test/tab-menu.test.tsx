// A tab's own menu (`TabMenuActions`) in a page with the layout's real page facet, over a host of two or three groups
// side by side, its tabs a thing, a side entry, a workspace and one the host says nothing of (`Pane.shows`), the thing's
// focused. The items are a plugin's (`test/plugins/tab-menu`). On a desktop a right press on a tab, in use or not, in the
// focused group or another, offers the items for that tab, by their order, above the close actions, apart from them, and
// runs them for it; each band's ⋯ offers those of the tab its group shows, under its name, before its close actions; an
// item that refuses says why in the menu, which stays; one whose call is out holds them all until it is done. On a phone
// a tab's row in the sheet of tabs has a ⋯ where there is an item for it, turning that one sheet to the tab's page: the
// items, then Close where it may close, an arrow back to the list; an item done ends the sheet, and Back does at any
// page. Without a plugin, and for a tab its host says nothing of, both menus are as they were. An item whose `appliesTo`
// throws is reported once and offered nowhere. Another tab shown while the ⋯ is open takes nothing of the one before.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, type RegistryConflict, type ThingId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import {
	activatePane,
	closePanes,
	type Pane,
	type PaneId,
	PaneLayout,
	type PaneNode,
	paneTree,
	parsePaneTree,
	TabMenuActions,
	type TabShows,
} from "@earendil-works/pi-roam/v1/web/layout";
import { fireEvent, waitFor } from "@testing-library/dom";
import { useEffect, useState } from "react";
import tabMenu from "../../../test/plugins/tab-menu/web.tsx";
import { messages } from "../messages.ts";
import { composeTabMenuActions, type TabMenuAction } from "../tab-menu-actions.ts";

const workspace: WorkspaceId = ids.workspace("place");
const thing: ThingId = ids.thing("plan");
const host = { kind: "workspace", workspace } as const;

/** What each tab shows; `silent` says nothing. */
const SHOWS: Readonly<Record<string, TabShows | undefined>> = {
	plan: { host, kind: "thing", target: { kind: "thing", workspace, thing }, thingKind: ids.kind("acme.plan") },
	files: { host, kind: "part", target: undefined, part: "acme.files", piece: ["notes.md"] },
	place: {
		host,
		kind: "workspace",
		target: { kind: "workspace", workspace },
		workspaceKind: ids.kind("acme.place"),
	},
	silent: undefined,
};

const PLAN = "plan" as PaneId;
const PANES = ["plan", "files", "place", "silent"] as PaneId[];

/** Groups side by side, each of `groups`' tabs in order, its first in use. */
function grid(...groups: readonly (readonly string[])[]): PaneNode {
	return parsePaneTree({
		kind: "split",
		direction: "row",
		sizes: groups.map(() => 1 / groups.length),
		children: groups.map((tabs, at) => ({ kind: "group", paneGroup: `g${at}`, tabs, active: tabs[0] })),
	})!;
}

/** `plan` and `files` in one group, `place` and `silent` in another to its right. */
const TWO = grid(["plan", "files"], ["place", "silent"]);

/** What the host was told. */
type Told = { readonly focused: PaneId[]; readonly closed: PaneId[][]; show?: (pane: PaneId) => void };

/** The host, `plan` focused; the workspace's tab never closes. */
function Host({ told, start }: { readonly told: Told; readonly start: PaneNode }) {
	const [tree, setTree] = useState(start);
	// The host shows another tab by itself, as an agent's open does.
	useEffect(() => {
		told.show = (pane) => setTree((now) => activatePane(now, pane));
	}, [told]);
	const panes: readonly Pane[] = PANES.map((pane) => ({
		pane,
		title: pane,
		closable: pane !== "place",
		content: <p data-content={pane} />,
		shows: SHOWS[pane],
	}));
	return (
		<PaneLayout
			focused={PLAN}
			onChange={() => undefined}
			onClose={(closed) => {
				told.closed.push([...closed]);
				setTree((now) => closePanes(now, closed, PLAN).tree);
			}}
			onFocus={(pane) => told.focused.push(pane)}
			panes={panes}
			tree={tree}
		/>
	);
}

/** The host drawn at `viewport`, with the plugin's items unless said. */
async function opened(
	viewport: Viewport,
	plugin = true,
	start = TWO,
): Promise<{ readonly page: ComponentPage; readonly told: Told }> {
	const page = await componentPage({
		builtIns: ["layout", "things"],
		viewport,
		facets: plugin ? [{ name: "tab-menu", facet: tabMenu }] : [],
	});
	const told: Told = { focused: [], closed: [] };
	page.render(<Host start={start} told={told} />);
	await drawn(viewport.phone ? "[data-pane-chip='plan']" : "[data-pane-tab='plan']");
	return { page, told };
}

/** The first element `selector` matches, once drawn. */
function drawn(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null, selector);
		return element;
	});
}

/** Waits until nothing matches `selector`. */
const gone = (selector: string, why: string) =>
	waitFor(() => assert.ok(document.querySelector(selector) === null, why));

/** The rows of the open menu `menu`, top to bottom: its items' words, `-` for a separator. */
const rows = (menu: HTMLElement) =>
	[...menu.querySelectorAll("[role='menuitem'], [role='separator']")].map((row) =>
		row.getAttribute("role") === "separator" ? "-" : row.textContent,
	);

/** A right press on `pane`'s tab; its open menu. */
async function rightPress(page: ComponentPage, pane: string): Promise<HTMLElement> {
	await page.user.click(await drawn(`[data-pane-tab='${pane}'] [role='tab']`), "right");
	return drawn(`[data-pane-menu='${pane}'][data-open]`);
}

/** The plugin's own sheet, opened once the menu closed, naming what `pane` shows; closed again. */
async function ownSheet(page: ComponentPage, pane: string): Promise<void> {
	const sheet = await drawn("[data-test-install]");
	const target = SHOWS[pane]?.target;
	assert.equal(sheet.dataset.testInstall, target === undefined ? "" : JSON.stringify(target));
	await page.user.click(await drawn("[data-sheet-close]"));
	await gone("[data-test-install]", "the plugin's sheet closed");
}

const CLOSES = ["Close", "Close others", "Close to the right", "Close all"];

describe("a tab's context menu on a desktop", () => {
	it("offers the plugins' items for the tab pressed, by their order, above its close actions, in any group", async () => {
		const { page } = await opened(DESKTOP);
		for (const [pane, items] of [
			["plan", ["Refuse", "Install as app", "-"]],
			["files", ["Install as app", "Slow", "-"]],
			["place", ["Install as app", "-"]],
			["silent", []],
		] as const) {
			assert.deepEqual(rows(await rightPress(page, pane)), [...items, ...CLOSES], `${pane}'s menu`);
			await page.user.keyboard("{Escape}");
			await gone("[data-pane-menu][data-open]", "the menu closed");
		}
		assert.deepEqual(page.errors, []);
	});

	it("runs an item for the tab pressed, not the one in use, then closes; the tab in use stays", async () => {
		const { page, told } = await opened(DESKTOP);
		for (const pane of ["files", "place"]) {
			const menu = await rightPress(page, pane);
			await page.user.click(menu.querySelector("[data-tab-action='roam-test-tab-menu.install']")!);
			await gone("[data-pane-menu][data-open]", "the menu closed once the item was done");
			await ownSheet(page, pane);
		}
		assert.deepEqual(window.tabMenuRuns, [SHOWS.files, SHOWS.place], "what each pressed tab shows");
		assert.deepEqual([told.focused, told.closed], [[], []], "nothing shown or closed");
		assert.deepEqual(page.errors, []);
	});

	it("opens from the keyboard at the tab with the focus, its items an arrow away", async () => {
		const { page } = await opened(DESKTOP);
		const tab = await drawn("[data-pane-tab='plan'] [role='tab']");
		tab.focus();
		// What a browser sends for Shift+F10 or the menu key; keys a test presses make none.
		fireEvent.contextMenu(tab);
		const menu = await drawn("[data-pane-menu='plan'][data-open]");
		assert.deepEqual(rows(menu).slice(0, 2), ["Refuse", "Install as app"]);
		await waitFor(() => assert.ok(menu.contains(document.activeElement), "the focus in the menu"));
		for (const item of ["Refuse", "Install as app"]) {
			await page.user.keyboard("{ArrowDown}");
			await waitFor(() => assert.equal(document.activeElement?.textContent, item));
		}
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.deepEqual(window.tabMenuRuns, [SHOWS.plan]));
	});

	it("says why an item refused above the items, the menu staying open for another", async () => {
		const { page } = await opened(DESKTOP);
		const menu = await rightPress(page, "plan");
		await page.user.click(menu.querySelector("[data-tab-action='roam-test-tab-menu.refuse']")!);
		const line = await drawn("[data-pane-menu='plan'][data-open] [data-error-line]");
		assert.equal(line.textContent, "This one can't be installed.");
		assert.ok(menu.firstElementChild === line, "above the items");
		assert.deepEqual(rows(menu), ["Refuse", "Install as app", "-", ...CLOSES], "the menu as it was");
		await page.user.click(menu.querySelector("[data-tab-action='roam-test-tab-menu.install']")!);
		await gone("[data-pane-menu][data-open]", "the menu closed");
		await ownSheet(page, "plan");
		assert.deepEqual(page.errors, []);
	});

	it("holds the plugins' items while a call is out, and a call answering later closes no menu opened since", async () => {
		const { page } = await opened(DESKTOP);
		const held = (menu: HTMLElement) =>
			[...menu.querySelectorAll("[data-tab-action]")].map((item) => item.hasAttribute("data-disabled"));
		const menu = await rightPress(page, "files");
		await page.user.click(menu.querySelector("[data-tab-action='roam-test-tab-menu.slow']")!);
		await waitFor(() => assert.deepEqual(held(menu), [true, true], "held while its call is out"));
		await page.user.keyboard("{Escape}");
		await gone("[data-pane-menu][data-open]", "the menu closed");
		const again = await rightPress(page, "files");
		assert.deepEqual(held(again), [false, false], "another opening's items are its own");
		window.tabMenuGo!();
		await page.loaded();
		assert.ok(document.querySelector("[data-pane-menu='files'][data-open]") !== null, "the later menu stays");
		assert.deepEqual(page.errors, []);
	});

	it("is as before without a plugin's items", async () => {
		const { page } = await opened(DESKTOP, false);
		assert.deepEqual(rows(await rightPress(page, "plan")), CLOSES);
		assert.deepEqual(page.errors, []);
	});
});

/** Opens the ⋯ of the group showing `pane`; its menu. */
async function bandMenu(page: ComponentPage, pane: string): Promise<HTMLElement> {
	const group = (await drawn(`[data-pane-tab='${pane}']`)).closest("[data-pane-group]")!;
	await page.user.click(group.querySelector("[data-pane-group-menu]")!);
	return drawn(`[data-pane-menu='${pane}'][data-open]`);
}

/** What `menu` is made of, top to bottom, the name over the shown tab's actions in brackets. */
const parts = (menu: HTMLElement) =>
	[...menu.querySelectorAll("[role='menuitem'], [role='separator'], [data-tab-menu-name]")].map((part) =>
		part.hasAttribute("data-tab-menu-name")
			? `[${part.textContent}]`
			: part.getAttribute("role") === "separator"
				? "-"
				: part.textContent,
	);

describe("a pane's ⋯ on a desktop", () => {
	for (const [panes, start, menus] of [
		[
			"two",
			TWO,
			{
				plan: ["plan", "files", "-", "[plan]", "Refuse", "Install as app", ...CLOSES],
				place: ["place", "silent", "-", "[place]", "Install as app", "Close all"],
			},
		],
		[
			"three",
			grid(["files"], ["place"], ["silent", "plan"]),
			{
				files: ["[files]", "Install as app", "Slow", "Close"],
				place: ["[place]", "Install as app"],
				silent: ["silent", "plan", "-", ...CLOSES],
			},
		],
	] as const)
		it(`offers the items of the tab its pane shows, under that tab's name, with ${panes} panes`, async () => {
			const { page } = await opened(DESKTOP, true, start);
			for (const [pane, shown] of Object.entries(menus)) {
				assert.deepEqual(parts(await bandMenu(page, pane)), shown, `the ⋯ of the pane showing ${pane}`);
				await page.user.keyboard("{Escape}");
				await gone("[data-pane-menu][data-open]", "the menu closed");
			}
			assert.deepEqual(page.errors, []);
		});

	it("runs an item for its own pane's tab, not the focused one, from the keyboard too; a refusal shows in it", async () => {
		const { page, told } = await opened(DESKTOP);
		const group = (await drawn("[data-pane-tab='place']")).closest("[data-pane-group]")!;
		group.querySelector<HTMLElement>("[data-pane-group-menu]")!.focus();
		await page.user.keyboard("{Enter}");
		const menu = await drawn("[data-pane-menu='place'][data-open]");
		for (const item of ["place", "silent", "Install as app"]) {
			await waitFor(() => assert.ok(menu.contains(document.activeElement), "the focus in the menu"));
			if (document.activeElement?.textContent !== item) await page.user.keyboard("{ArrowDown}");
			await waitFor(() => assert.equal(document.activeElement?.textContent, item));
		}
		await page.user.keyboard("{Enter}");
		await gone("[data-pane-menu][data-open]", "the menu closed once the item was done");
		await ownSheet(page, "place");
		assert.deepEqual([told.focused, told.closed], [[], []], "nothing shown or closed");
		const refused = await bandMenu(page, "plan");
		await page.user.click(refused.querySelector("[data-tab-action='roam-test-tab-menu.refuse']")!);
		const line = await drawn("[data-pane-menu='plan'][data-open] [data-error-line]");
		assert.equal(line.textContent, "This one can't be installed.");
		assert.equal(line.previousElementSibling?.textContent, "plan", "between the name and the items");
		assert.deepEqual(page.errors, []);
	});

	it("shows another tab's items when another is shown meanwhile, nothing of the first one's call in it", async () => {
		const { page, told } = await opened(DESKTOP, true, grid(["files", "plan"], ["place"]));
		const menu = await bandMenu(page, "files");
		await page.user.click(menu.querySelector("[data-tab-action='roam-test-tab-menu.slow']")!);
		await waitFor(() =>
			assert.ok(menu.querySelector("[data-tab-action][data-disabled]") !== null, "its call is out"),
		);
		told.show!("plan" as PaneId);
		const now = await drawn("[data-pane-menu='plan'][data-open]");
		await waitFor(() => assert.deepEqual(parts(now).slice(3, 6), ["[plan]", "Refuse", "Install as app"]));
		assert.ok(now.querySelector("[data-tab-action][data-disabled]") === null, "plan's items free");
		window.tabMenuGo!("Files can't.");
		await page.loaded();
		assert.ok(now.querySelector("[data-error-line]") === null, "no refusal under plan's name");
		assert.ok(document.querySelector("[data-pane-menu='plan'][data-open]") !== null, "the menu stays");
		assert.deepEqual(page.errors, []);
	});

	it("is as before without a plugin's items: no name, none for a lone tab that can't close", async () => {
		const { page } = await opened(DESKTOP, false, grid(["plan", "files"], ["place"]));
		assert.deepEqual(parts(await bandMenu(page, "plan")), ["plan", "files", "-", ...CLOSES]);
		const lone = (await drawn("[data-pane-tab='place']")).closest("[data-pane-group]")!;
		assert.ok(lone.querySelector("[data-pane-group-menu]") === null, "no ⋯ for place alone");
		assert.deepEqual(page.errors, []);
	});
});

/** The open sheet of tabs: each row's tab and whether it has a ⋯ of its own. */
const list = () =>
	[...document.querySelectorAll<HTMLElement>("[data-pane-pick]")].map((row) => [
		row.dataset.panePick,
		row.parentElement!.querySelector("[data-tab-menu-open]") !== null,
	]);

/** The open sheet's title. */
const title = () => document.querySelector("[data-things-row-sheet] h2")?.textContent;

/** Opens the sheet of tabs, then turns it to `pane`'s page from its row; the page. */
async function ownPage(page: ComponentPage, pane: string): Promise<HTMLElement> {
	await page.user.click(await drawn("[data-pane-group-menu]"));
	await page.user.click(await drawn(`[data-tab-menu-open='${pane}']`));
	return drawn(`[data-tab-menu='${pane}']`);
}

/** The words of a page's buttons. */
const buttons = (page: HTMLElement) => [...page.querySelectorAll("button")].map((button) => button.textContent);

describe("a tab's page in the sheet of tabs on a phone", () => {
	it("is behind the ⋯ of the rows with items, in the same sheet, holding them and Close where the tab may close", async () => {
		const { page, told } = await opened(PHONE);
		await page.user.click(await drawn("[data-pane-group-menu]"));
		await drawn("[data-pane-pick='plan']");
		assert.deepEqual(
			list(),
			[
				["plan", true],
				["files", true],
				["place", true],
				["silent", false],
			],
			"a ⋯ on the rows with items",
		);
		const sheet = await drawn("[data-things-row-sheet]");
		const height = sheet.offsetHeight;
		const more = await drawn("[data-tab-menu-open='files']");
		assert.equal(more.getAttribute("aria-label"), "Actions for files");
		await page.user.click(more);
		const own = await drawn("[data-tab-menu='files']");
		assert.equal(document.querySelectorAll("[data-things-row-sheet]").length, 1, "one sheet");
		assert.ok(document.querySelector("[data-things-row-sheet]") === sheet, "the same one");
		assert.ok(document.querySelector("[data-pane-pick]") === null, "the list's page gone");
		assert.equal(title(), "files");
		assert.equal(sheet.offsetHeight, height, "the sheet as tall as the list");
		assert.deepEqual(buttons(own), ["Install as app", "Slow", "Close"]);
		await page.user.click(own.querySelector("[data-tab-menu-close]")!);
		await gone("[data-pane-chip='files']", "files closed");
		await gone("[data-things-row-sheet]", "the sheet closed");
		assert.deepEqual([told.focused, told.closed], [[], [["files"]]], "that tab alone");
		assert.deepEqual(buttons(await ownPage(page, "place")), ["Install as app"], "no Close for one that can't");
		assert.deepEqual(page.errors, []);
	});

	it("goes back to the list by its arrow, the focus on the row's ⋯ again; Back closes the sheet at the page", async () => {
		const { page } = await opened(PHONE);
		const since = page.moves.length;
		await ownPage(page, "files");
		const back = await drawn("[data-sheet-back]");
		assert.equal(back.getAttribute("aria-label"), "Back to tabs");
		await waitFor(() => assert.ok(document.activeElement === back, "the focus on the arrow"));
		await page.user.click(back);
		const more = await drawn("[data-tab-menu-open='files']");
		assert.equal(title(), "Tabs · 4");
		await waitFor(() => assert.ok(document.activeElement === more, "the focus where it was"));
		assert.ok(document.querySelector("[data-sheet-back]") === null, "no arrow on the first page");
		await page.user.click(more);
		await drawn("[data-tab-menu='files']");
		assert.deepEqual(
			page.moves.slice(since).map(({ kind }) => kind),
			["push"],
			"turning its pages moves no history",
		);
		history.back();
		await gone("[data-things-row-sheet]", "the whole sheet closed");
		await page.user.click(await drawn("[data-pane-group-menu]"));
		await drawn("[data-pane-pick='plan']");
		assert.equal(title(), "Tabs · 4", "opened anew at the list");
		assert.deepEqual(page.errors, []);
	});

	it("runs an item for its tab, then ends the sheet before a sheet of the plugin's opens", async () => {
		const { page, told } = await opened(PHONE);
		const since = page.moves.length;
		// The most sheets there were at once.
		let most = 0;
		const count = () => {
			most = Math.max(most, document.querySelectorAll("[data-things-row-sheet], [data-sheet-frame]").length);
		};
		const watched = new MutationObserver(count);
		watched.observe(document.body, { childList: true, subtree: true });
		const own = await ownPage(page, "files");
		await page.user.click(own.querySelector("[data-tab-action='roam-test-tab-menu.install']")!);
		await drawn("[data-test-install='']");
		watched.disconnect();
		assert.equal(most, 1, "never one sheet on another");
		assert.deepEqual(window.tabMenuRuns, [SHOWS.files]);
		assert.deepEqual([told.focused, told.closed], [[], []]);
		assert.deepEqual(
			page.moves.slice(since).map(({ kind }) => kind),
			["push", "traverse", "push"],
			"the sheet's entry left, then the plugin's",
		);
		assert.deepEqual(page.errors, []);
	});

	it("says why an item refused on the tab's page, above the items", async () => {
		const { page } = await opened(PHONE);
		const own = await ownPage(page, "plan");
		await page.user.click(own.querySelector("[data-tab-action='roam-test-tab-menu.refuse']")!);
		const line = await drawn("[data-tab-menu='plan'] [data-error-line]");
		assert.equal(line.textContent, "This one can't be installed.");
		assert.ok(
			line.compareDocumentPosition(own.querySelector("[data-tab-action]")!) & Node.DOCUMENT_POSITION_FOLLOWING,
			"above the items",
		);
		assert.deepEqual(page.errors, []);
	});

	it("keeps the focus on the item run by a key, while its call is out and after its refusal", async () => {
		const { page } = await opened(PHONE);
		const own = await ownPage(page, "files");
		const slow = own.querySelector<HTMLElement>("[data-tab-action='roam-test-tab-menu.slow']")!;
		const install = own.querySelector<HTMLButtonElement>("[data-tab-action='roam-test-tab-menu.install']")!;
		slow.focus();
		await page.user.keyboard("{Enter}");
		await waitFor(() => assert.ok(install.disabled, "the other item is held"));
		// A browser takes the focus from a disabled button as it next draws, not at once.
		await page.loaded();
		assert.ok(document.activeElement === slow, "the focus on the item while its call is out");
		await page.user.keyboard("{Enter}"); // a second press runs nothing
		window.tabMenuGo!("Not now.");
		const line = await drawn("[data-tab-menu='files'] [data-error-line]");
		assert.equal(line.textContent, "Not now.");
		await waitFor(() => assert.ok(!install.disabled, "the items free again"));
		assert.ok(document.activeElement === slow, "the focus on the item after the refusal");
		assert.deepEqual(page.errors, []);
	});

	it("is as before without a plugin's items: no row has a ⋯", async () => {
		const { page } = await opened(PHONE, false);
		await page.user.click(await drawn("[data-pane-group-menu]"));
		await drawn("[data-pane-pick='plan']");
		assert.deepEqual(
			list(),
			PANES.map((pane) => [pane, false]),
		);
		assert.deepEqual(page.errors, []);
	});
});

/** One tab alone that never closes, at `viewport`. */
async function alone(shows: TabShows | undefined): Promise<ComponentPage> {
	const page = await componentPage({
		builtIns: ["layout", "things"],
		viewport: PHONE,
		facets: [{ name: "tab-menu", facet: tabMenu }],
	});
	page.render(
		<PaneLayout
			focused={PLAN}
			onChange={() => undefined}
			onClose={() => undefined}
			onFocus={() => undefined}
			panes={[{ pane: PLAN, title: "plan", closable: false, content: <p data-content="plan" />, shows }]}
			tree={paneTree([PLAN])}
		/>,
	);
	await drawn("[data-content='plan']");
	return page;
}

describe("a lone tab that can't close, on a phone", () => {
	it("has a ⋯ only for its items, opening its page at once: no list of one, no arrow back", async () => {
		const page = await alone(SHOWS.place);
		const more = await drawn("[data-pane-group-menu]");
		assert.equal(more.getAttribute("aria-label"), "Actions for plan");
		await page.user.click(more);
		assert.deepEqual(buttons(await drawn("[data-tab-menu='plan']")), ["Install as app"]);
		assert.equal(title(), "plan");
		assert.ok(document.querySelector("[data-sheet-back]") === null, "nothing to go back to");
	});

	it("has none when its host says nothing of it", async () => {
		const page = await alone(undefined);
		await page.loaded();
		assert.ok(document.querySelector("[data-pane-group-menu]") === null);
	});
});

describe("an item that fails", () => {
	it("offers no item whose appliesTo throws, reports it once, and leaves the tabs and the other items", async () => {
		const broken: TabMenuAction = {
			id: "acme.broken.item",
			title: messages.message("tabs"),
			order: 1,
			appliesTo: () => {
				throw new Error("no such thing");
			},
			run: async () => {},
		};
		const page = await componentPage({
			builtIns: ["layout", "things"],
			viewport: DESKTOP,
			facets: [
				{ name: "tab-menu", facet: tabMenu },
				{ name: "broken", facet: defineFacet((_host, self) => self.contribute(TabMenuActions, [broken])) },
			],
			expectErrors: "the broken item's own",
		});
		// A lone tab that can't close is asked while it draws, with no menu open.
		page.render(<Host start={grid(["files"], ["place"])} told={{ focused: [], closed: [] }} />);
		await page.loaded();
		assert.ok(document.querySelector("[data-pane-tab='place']") !== null, "the tabs drawn all the same");
		assert.deepEqual(parts(await bandMenu(page, "place")), ["[place]", "Install as app"]);
		await page.user.keyboard("{Escape}");
		await gone("[data-pane-menu][data-open]", "the menu closed");
		assert.deepEqual(rows(await rightPress(page, "files")), ["Install as app", "Slow", "-", "Close"]);
		await page.loaded();
		const reports = page.errors.filter((error) => String(error).includes("acme.broken.item"));
		assert.equal(reports.length, 1, "reported once");
		assert.match(String(reports[0]), /no such thing/, "in the plugin's own words");
	});
});

describe("the registry", () => {
	it("orders the items by order, ties in plugin order, an id contributed twice reported and the first kept", () => {
		const action = (id: string, order: number): TabMenuAction => ({
			id,
			order,
			title: messages.message("tabs"),
			run: async () => {},
		});
		const reported: RegistryConflict[] = [];
		const first = [action("a.late", 20), action("a.tie", 10)];
		const composed = composeTabMenuActions(
			[
				{ plugin: "a", version: 1, value: first },
				{ plugin: "b", version: 1, value: [action("b.tie", 10), action("a.late", 1)] },
			],
			{ report: (conflict) => reported.push(conflict) },
		);
		assert.deepEqual(
			composed.map(({ id, order }) => [id, order]),
			[
				["a.tie", 10],
				["b.tie", 10],
				["a.late", 20],
			],
		);
		assert.deepEqual(reported, [{ message: '"a.late" is contributed twice', plugins: ["a", "b"] }]);
	});
});
