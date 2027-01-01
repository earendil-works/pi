// The ⋯ of a thing or a place shown by itself in the main area (`screen-menu.tsx`), on a desktop, in the row it shares
// with the chrome, and on a phone, each also in a framing host (a Radius address): before the account on a desktop; what
// a tab's menu would offer, Share…, Settings and a plugin's items (`test/plugins/tab-menu`), under the thing's name, on a
// phone its page at once. A guest let in on the thing alone, with no role in the session it is in, has all but Share….
// Share… opens over the page, Settings the thing's in the app. None on a screen that is a Settings face, or a person's.

// roam-test: plugins test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet } from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { HostPhoneRail } from "@earendil-works/pi-roam/v1/web/chrome";
import { waitFor } from "@testing-library/dom";
import { codingPage } from "../../../test/coding-page.tsx";
import { CardKind, TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import chromeKinds from "../../../test/plugins/chrome-kinds/web.tsx";
import framingHost from "../../../test/plugins/framing-host/web.tsx";
import tabMenu from "../../../test/plugins/tab-menu/web.tsx";
import { absent, gone, here, present } from "../../../test/world-page.tsx";
import { pathTo, press } from "./app-page.ts";

const FACETS = [
	{ name: "chrome-kinds", facet: chromeKinds },
	{ name: "tab-menu", facet: tabMenu },
];

/** The Radius shell as the page sees it: its link base, and its left slot in a phone's bar. */
const FRAMED = [
	{ name: "framing-host", facet: framingHost },
	{ name: "phone-rail", facet: defineFacet((_host, self) => self.contribute(HostPhoneRail, 96)) },
];

type Shown = "card" | "tag" | "project";

/** The coding app at `shown`: Plan, a card, or Green, a tag, in the session Deploy fix, or the project p3. */
async function opened(
	viewport: Viewport,
	{ shown = "card", as = "owner", framed = false }: { shown?: Shown; as?: "owner" | "guest"; framed?: boolean } = {},
) {
	const world = await codingPage(
		{
			viewport,
			as: as === "owner" ? "owner" : "outsider",
			facets: [...FACETS, ...(framed ? FRAMED : [])],
		},
		async ({ pi, p3, deployFix, thing, role }) => {
			const plan = await thing(CardKind, "Plan", deployFix);
			const tag = await thing(TagKind, "Green", deployFix);
			// The one role of a guest: on the thing, none at the session, the project or Pi.
			if (as === "guest") await role(deployFix, "viewer", { thing: plan });
			const at = { card: `/t/${plan}`, tag: `/t/${tag}`, project: "" }[shown];
			const path = shown === "project" ? [pi, p3] : [pi, p3, deployFix];
			return { plan, address: pathTo(path, `${at}?app=pi.coding.app`) };
		},
	);
	await present("[data-coding-app]");
	await world.page.loaded();
	return world;
}

const MORE = "[data-title-bar] [data-pane-group-menu]";

/** Opens the page's ⋯: its menu, on a phone its page in the sheet. */
async function menuOf(page: ComponentPage, viewport: Viewport): Promise<HTMLElement> {
	await press(page, MORE);
	return present(viewport.phone ? "[data-things-row-sheet] [data-tab-menu]" : "[data-pane-menu][data-open]");
}

const items = (menu: HTMLElement) => [...menu.querySelectorAll("[data-tab-action]")].map((item) => item.textContent);

for (const viewport of [DESKTOP, PHONE])
	for (const framed of [false, true]) {
		const form = `${viewport.phone ? "phone" : "desktop"}${framed ? ", in a framing host" : ""}`;
		describe(`the ⋯ of a thing shown by itself (${form})`, () => {
			it(`has Share…, Settings and the plugins' items; Share… opens over the page (${form})`, async () => {
				const { page } = await opened(viewport, { framed });
				const more = await present(MORE);
				assert.equal(more.getAttribute("aria-label"), "Actions for Plan");
				if (!viewport.phone) {
					const account = (await present("[data-title-bar] [data-account]")).getBoundingClientRect();
					assert.ok(more.getBoundingClientRect().right <= account.left, "before the person's name");
				}
				const address = here();
				const menu = await menuOf(page, viewport);
				await waitFor(() => assert.deepEqual(items(menu), ["Share…", "Settings", "Refuse", "Install as app"]));
				await press(page, "[data-tab-action='pi.coding.tab-share']");
				await present("[data-things-manage='share']");
				await waitFor(() =>
					assert.equal(document.querySelector("[data-sheet-frame] h2")?.textContent, "Share Plan"),
				);
				assert.equal(here(), address);
				history.back();
				await gone("[data-sheet-frame]");
				assert.ok(!absent("[data-card='front']"), "the thing as it was");
				assert.deepEqual(page.errors, []);
			});

			it(`has all but Share… for a guest let in on the thing alone (${form})`, async () => {
				const { page, plan } = await opened(viewport, { as: "guest", framed });
				const menu = await menuOf(page, viewport);
				await waitFor(() => assert.deepEqual(items(menu), ["Settings", "Refuse", "Install as app"]));
				await press(page, "[data-tab-action='roam-test-tab-menu.install']");
				const sheet = await present("[data-test-install]");
				assert.ok(sheet.dataset.testInstall?.includes(plan), "the thing handed over");
				history.back();
				await gone("[data-test-install]");
				await menuOf(page, viewport);
				await press(page, "[data-tab-action='pi.coding.tab-settings']");
				await present("[data-coding-hosted-settings] [data-things-thing-settings]");
				assert.deepEqual(page.errors, []);
			});
		});
	}

describe("the ⋯ of a screen", () => {
	it("is a place's too, sharing the place", async () => {
		const { page } = await opened(DESKTOP, { shown: "project" });
		const menu = await menuOf(page, DESKTOP);
		await waitFor(() => assert.deepEqual(items(menu), ["Share…", "Settings", "Install as app"]));
		await press(page, "[data-tab-action='pi.coding.tab-share']");
		await waitFor(() => assert.equal(document.querySelector("[data-sheet-frame] h2")?.textContent, "Share p3"));
	});

	it("isn't on a screen that is a thing's Settings already", async () => {
		const { page } = await opened(DESKTOP, { shown: "tag" });
		await present("[data-coding-hosted-settings]");
		await page.loaded();
		assert.ok(absent(MORE));
	});
});
