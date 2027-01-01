// The coding app's own items in the menu of a session's tab (`tab-items.ts`, `session-area.tsx`), Share… then Settings,
// with the items of a plugin after them (`test/plugins/tab-menu`), on a desktop (⋯ beside the pane's "+", and the tab's
// context menu) and a phone (the ⋯ of its row): a thing's tab has that thing's, Chat the session's, whichever tab is in
// use. Share is the one sheet the rail's Share… opens, titled with the name of what is shared, over the session: the
// address stays, and Back returns to the tab; on a phone the sheet of tabs closes first. Settings is the session's
// Settings tab, at the thing where it is seen from. Under both the conversation stays the same element. Who may not share
// what a tab shows has Settings alone; a side view has neither, nor has a session's frame placed by another app.
// A thing's row in the sidebar has the same two, in the same order, in its own menu.

// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { navigate } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { codingPage } from "../../../test/coding-page.tsx";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import codingFrameProbe from "../../../test/plugins/coding-frame-probe/web.tsx";
import codingSide from "../../../test/plugins/coding-side/web.tsx";
import tabMenu from "../../../test/plugins/tab-menu/web.tsx";
import { absent, gone, here, present } from "../../../test/world-page.tsx";
import { addView, openRail, pathTo, press } from "./app-page.ts";

const SHARE = "[data-tab-action='pi.coding.tab-share']";
const SETTINGS = "[data-tab-action='pi.coding.tab-settings']";

const FACETS = [
	{ name: "chrome-kinds", facet: chromeKinds },
	{ name: "coding-side", facet: codingSide },
	{ name: "tab-menu", facet: tabMenu },
	{ name: "coding-frame-probe", facet: codingFrameProbe },
];

/** Deploy fix with Plan, a card in it, in a tab, for its owner or for somebody with a role at Pi below Share. */
async function opened(viewport: Viewport, as: "owner" | "participant" = "owner") {
	const world = await codingPage(
		{ viewport, as: as === "owner" ? "owner" : "outsider", facets: FACETS },
		async ({ pi, p3, deployFix, thing, role }) => {
			if (as === "participant") await role(pi, as);
			const plan = await thing(CardKind, "Plan", deployFix);
			const roadmap = await thing(CardKind, "Roadmap", p3);
			const tag = await thing(TagKind, "Green", deployFix);
			return { plan, roadmap, tag, address: pathTo([pi, p3, deployFix], `/-/~thing/${plan}?app=pi.coding.app`) };
		},
	);
	const pane = `thing:${world.plan}`;
	await present(viewport.phone ? `[data-coding-chip='${pane}']` : `[data-pane-tab='${pane}']`);
	await world.page.loaded();
	return { ...world, pane };
}

/** Opens `pane`'s own menu: on a phone its page in the sheet of tabs, on a desktop its context menu. */
async function menuOf(page: ComponentPage, viewport: Viewport, pane: string): Promise<HTMLElement> {
	if (viewport.phone) {
		await press(page, "[data-coding-strip] [data-pane-group-menu]");
		await press(page, `[data-tab-menu-open='${pane}']`);
		return present(`[data-tab-menu='${pane}']`);
	}
	await page.user.click(await present(`[data-pane-tab='${pane}'] [role='tab']`), "right");
	return present(`[data-pane-menu='${pane}'][data-open]`);
}

/** The plugins' and the app's items of an open menu, top to bottom. */
const items = (menu: HTMLElement) => [...menu.querySelectorAll("[data-tab-action]")].map((item) => item.textContent);

/** The open Share's sheet: its title. */
async function shareTitle(): Promise<string | null | undefined> {
	const share = await present("[data-sheet-frame] [data-things-manage='share']");
	return share.closest("[data-sheet-frame]")?.querySelector("h2")?.textContent;
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`Share and Settings in a tab's menu (${form})`, () => {
		it(`shares the thing on its tab, the session on Chat, named in the sheet, over the session (${form})`, async () => {
			const { page, pane } = await opened(viewport);
			const conversation = await present("[data-fake-transcript]");
			const address = here();
			for (const [tab, title, others] of [
				[pane, "Share Plan", ["Refuse", "Install as app"]],
				["transcript", "Share Deploy fix", ["Install as app"]],
			] as const) {
				const since = page.moves.length;
				const menu = await menuOf(page, viewport, tab);
				await waitFor(() => assert.deepEqual(items(menu), ["Share…", "Settings", ...others], `${tab}'s items`));
				await press(page, `${viewport.phone ? `[data-tab-menu='${tab}']` : `[data-pane-menu='${tab}']`} ${SHARE}`);
				await waitFor(async () => assert.equal(await shareTitle(), title));
				await gone("[data-things-row-sheet], [data-pane-menu][data-open]");
				assert.equal(document.querySelectorAll("[data-sheet-frame]").length, 1, "one sheet");
				assert.ok(document.querySelector("[data-fake-transcript]") === conversation, "the conversation stays");
				assert.equal(here(), address, "at the same address");
				history.back();
				await gone("[data-sheet-frame]");
				assert.ok(
					page.moves.slice(since).every(({ to }) => to === address),
					"no step to another page",
				);
				assert.ok(document.querySelector("[data-fake-transcript]") === conversation, "and after it");
				await present(
					viewport.phone ? `[data-coding-chip='${pane}'][data-active]` : `[data-pane-tab='${pane}'][data-active]`,
				);
			}
			assert.deepEqual(page.errors, []);
		});

		it(`opens the thing's Settings on its tab, the session's on Chat, in the Settings tab beside the chat (${form})`, async () => {
			const { page, pane, plan, roadmap, p3, pi, deployFix } = await opened(viewport);
			const conversation = await present("[data-fake-transcript]");
			const opens = async (tab: string, shown: string) => {
				await menuOf(page, viewport, tab);
				await press(
					page,
					`${viewport.phone ? `[data-tab-menu='${tab}']` : `[data-pane-menu='${tab}']`} ${SETTINGS}`,
				);
				await present(`[data-coding-session-settings='${shown}']`);
				await gone("[data-things-row-sheet], [data-pane-menu][data-open]");
				assert.ok(document.querySelector("[data-fake-transcript]") === conversation, "the conversation stays");
			};
			await opens(pane, "thing");
			await present("[data-coding-session-settings] [data-things-thing-settings='here']");
			assert.ok(here().includes(plan), here());
			await opens("transcript", "things");
			assert.ok(!here().includes(plan), "the session's own");
			// Roadmap lives in the project above: its Settings are where it lives, nothing read only.
			navigate(pathTo([pi, p3, deployFix], `/-/~thing/${roadmap}?app=pi.coding.app`));
			await present(viewport.phone ? `[data-coding-chip='thing:${roadmap}']` : `[data-pane-tab='thing:${roadmap}']`);
			await page.loaded();
			await opens(`thing:${roadmap}`, "thing");
			await present("[data-coding-session-settings] [data-things-thing-settings='here']");
			assert.deepEqual(page.errors, []);
		});

		it(`has Settings alone for who may not share what the tab shows (${form})`, async () => {
			const { page, pane } = await opened(viewport, "participant");
			for (const tab of [pane, "transcript"]) {
				const menu = await menuOf(page, viewport, tab);
				await waitFor(() => assert.ok(items(menu).includes("Install as app"), "the menu drawn"));
				assert.equal(items(menu)[0], "Settings", `no Share on ${tab}`);
				if (viewport.phone) history.back();
				else await page.user.keyboard("{Escape}");
				await gone("[data-things-row-sheet], [data-pane-menu][data-open]");
			}
			assert.deepEqual(page.errors, []);
		});
	});
}

for (const viewport of [DESKTOP, PHONE]) {
	const form = viewport.phone ? "phone" : "desktop";
	describe(`a thing's row in the sidebar (${form})`, () => {
		it(`has Share… and Settings in a tab's order, before Delete, sharing the thing alone (${form})`, async () => {
			const { page, roadmap } = await opened(viewport);
			await openRail(page, viewport);
			const row = await present(`[data-coding-thing='${roadmap}']`);
			if (viewport.phone) await page.user.click(row.parentElement!.querySelector("[data-coding-more]")!);
			else await page.user.click(row, "right");
			const menu = await present("[data-coding-menu-sheet], [data-coding-context-menu][data-open]");
			await waitFor(() =>
				assert.deepEqual(
					[...menu.querySelectorAll("[data-coding-action]")].map((item) => item.textContent),
					["Rename", "Move…", "Share…", "Settings", "Delete…"],
				),
			);
			await press(page, "[data-coding-action='pi.coding.share']");
			await waitFor(async () => assert.equal(await shareTitle(), "Share Roadmap"));
			assert.deepEqual(page.errors, []);
		});
	});
}

describe("the coding app's items in a tab's menu", () => {
	it("are under ⋯ too, for the tab its pane shows", async () => {
		const { page } = await opened(DESKTOP);
		const chat = (await present("[data-pane-tab='transcript']")).closest("[data-pane-group]")!;
		await page.user.click(chat.querySelector("[data-pane-group-menu]")!);
		await press(page, `[data-pane-menu='transcript'][data-open] ${SHARE}`);
		await waitFor(async () => assert.equal(await shareTitle(), "Share Deploy fix"));
	});

	it("leave Share out on a kind shared only through its place, as its Settings face does", async () => {
		const { page, tag, pi, p3, deployFix } = await opened(DESKTOP);
		navigate(pathTo([pi, p3, deployFix], `/-/~thing/${tag}?app=pi.coding.app`));
		await present(`[data-pane-tab='thing:${tag}']`);
		await page.loaded();
		const menu = await menuOf(page, DESKTOP, `thing:${tag}`);
		await waitFor(() => assert.deepEqual(items(menu), ["Settings", "Refuse", "Install as app"], "no Share on a tag"));
	});

	it("aren't on a side view, which is nothing to share or to set", async () => {
		const { page } = await opened(DESKTOP);
		await addView(page, "roam-test-coding-side.notes");
		const menu = await menuOf(page, DESKTOP, "side:roam-test-coding-side.notes");
		await waitFor(() => assert.deepEqual(items(menu), ["Install as app", "Slow"]));
	});

	it("aren't in a session's frame another app places", async () => {
		const { page, deployFix } = await codingPage({ viewport: DESKTOP, facets: FACETS }, ({ pi, p3 }) => ({
			address: pathTo([pi, p3], "?app=roam-coding-frame-probe.app"),
		}));
		const tab = `[data-coding-session='${deployFix}'] [data-pane-tab='transcript'] [role='tab']`;
		await present(tab);
		await page.loaded();
		await page.user.click(await present(tab), "right");
		const menu = await present("[data-pane-menu='transcript'][data-open]");
		assert.deepEqual(items(menu), ["Install as app"]);
		assert.ok(absent(SETTINGS), "no Settings");
	});
});
