// An owner's ways into the Plugins page on page stand-ins (`chrome-stand-ins.tsx`, the owner's plugins served quiet):
// the Plugins page is no listed app, so an owner reaches it from the corner button's menu over a whole-page view on a
// desktop, from the apps sheet (beside the person's own settings) on a phone, and from home's "nothing to show yet"
// when no app is there; a person who isn't an owner is offered none of them. Each is a plain link to the Plugins page, which the base follows in place (the click is taken once, at home:
// the test app's world has no app drawing that page).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { ownerPluginsStandIn } from "../../../test/owner-plugins-stand-in.ts";
import { PLUGINS_PAGE } from "../plugins-chip.tsx";
import { A, C, chromeStandIns, PI, Root } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await drawn(selector);
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** The address of what `selector` matches. */
const href = (selector: string) => document.querySelector(selector)?.getAttribute("href");

/** Home with no app registered, for Kim, an owner or not, at `viewport`. */
async function emptyHome(owner: boolean, viewport: Viewport): Promise<PageStandIns> {
	const page = await pageStandIns(
		{
			as: { person: ids.person("kim"), name: "Kim", owner },
			tree: { workspace: PI, kind: ids.kind("pi.things.pi"), name: "Root" },
			builtIns: ["chrome", "things", "layout", "preferences"],
			...(owner ? { serve: ownerPluginsStandIn() } : {}),
			address: "/",
			viewport,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

/** A place in the test app's whole-page view, for Kim, an owner or not, at `viewport`. */
const inWholeView = (owner: boolean, viewport: Viewport) =>
	chromeStandIns(
		{
			who: "kim",
			...(owner ? { owner: true as const, serve: ownerPluginsStandIn() } : {}),
			address: `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
			plugins: ["test-home"],
			viewport,
		},
		context,
	);

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("an owner's ways into the Plugins page, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const at = viewport === DESKTOP ? "desktop" : "phone";
		it(`offers Open Plugins at home with nothing to show, a click going there (${at})`, async () => {
			page = await emptyHome(true, viewport);
			await drawn("[data-note='nothingToShow'] [data-open-plugins]", "Open Plugins");
			assert.equal(href("[data-open-plugins]"), PLUGINS_PAGE);
			await press(page, "[data-open-plugins]");
			await waitFor(() => assert.equal(page!.history.url, PLUGINS_PAGE));
		});
	}

	it("lists Plugins after the person's settings in the corner button's menu over a whole-page view (desktop)", async () => {
		page = await inWholeView(true, DESKTOP);
		await press(page, '[data-corner-button="desktop"]');
		await drawn("[data-corner-popup] [data-corner-plugins]", "Plugins in the menu");
		assert.equal(href("[data-corner-plugins]"), PLUGINS_PAGE);
	});

	it("lists Plugins beside the person's settings in the apps sheet (phone)", async () => {
		page = await inWholeView(true, PHONE);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-sheet-plugins]", "Plugins in the sheet");
		assert.equal(href("[data-apps-sheet] [data-sheet-plugins]"), PLUGINS_PAGE);
	});

	it("offers none of them to a person who isn't an owner", async () => {
		page = await emptyHome(false, DESKTOP);
		await drawn("[data-note='nothingToShow']", "home");
		assert.ok(document.querySelector("[data-open-plugins]") === null, "no Open Plugins");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await inWholeView(false, DESKTOP);
		await press(page, '[data-corner-button="desktop"]');
		await drawn("[data-corner-popup] [data-account-me]", "the corner menu");
		assert.ok(document.querySelector("[data-corner-plugins]") === null, "none in the corner menu");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await inWholeView(false, PHONE);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-account-me]", "the sheet");
		assert.ok(document.querySelector("[data-sheet-plugins]") === null, "none in the sheet");
	});
});
