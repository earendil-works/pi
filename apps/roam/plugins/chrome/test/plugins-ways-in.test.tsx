// An owner's ways into the Plugins page in a page of its own (`chrome-world.tsx`):
// the Plugins page is no listed app, so an owner reaches it from the corner button's menu over a whole-page view on a
// desktop, from the apps sheet (beside the person's own settings) on a phone, and from home's "nothing to show yet"
// when no app is there; a person who isn't an owner is offered none of them. Each is a plain link to the Plugins page, which the base follows in place (the click is taken once, at home:
// the test app's world has no app drawing that page).
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { DESKTOP, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { PLUGINS_PAGE } from "../plugins-chip.tsx";
import { CHROME, chromePage, here, press, Root } from "./chrome-world.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** The address of what `selector` matches. */
const href = (selector: string) => document.querySelector(selector)?.getAttribute("href");

/** Home with no app registered, for the Pi's owner or for Anna, who isn't one, at `viewport`. */
async function emptyHome(owner: boolean, viewport: Viewport): Promise<ComponentPage> {
	const page = await componentPage({ as: owner ? "owner" : "viewer", builtIns: CHROME, viewport });
	page.render(<Root />);
	return page;
}

/** A place in the test app's whole-page view, for the Pi's owner or for Anna, who isn't one, at `viewport`. */
async function inWholeView(owner: boolean, viewport: Viewport): Promise<ComponentPage> {
	const { page } = await chromePage({
		in: owner ? "owner" : "C",
		address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
		plugins: ["test-home"],
		viewport,
	});
	return page;
}

describe("an owner's ways into the Plugins page", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const at = viewport === DESKTOP ? "desktop" : "phone";
		it(`offers Open Plugins at home with nothing to show, a click going there (${at})`, async () => {
			const page = await emptyHome(true, viewport);
			await drawn("[data-note='nothingToShow'] [data-open-plugins]", "Open Plugins");
			assert.equal(href("[data-open-plugins]"), PLUGINS_PAGE);
			await press(page, "[data-open-plugins]");
			await waitFor(() => assert.equal(here(), PLUGINS_PAGE));
		});
	}

	it("lists Plugins after the person's settings in the corner button's menu over a whole-page view (desktop)", async () => {
		const page = await inWholeView(true, DESKTOP);
		await press(page, '[data-corner-button="desktop"]');
		await drawn("[data-corner-popup] [data-corner-plugins]", "Plugins in the menu");
		assert.equal(href("[data-corner-plugins]"), PLUGINS_PAGE);
	});

	it("lists Plugins beside the person's settings in the apps sheet (phone)", async () => {
		const page = await inWholeView(true, PHONE);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-sheet-plugins]", "Plugins in the sheet");
		assert.equal(href("[data-apps-sheet] [data-sheet-plugins]"), PLUGINS_PAGE);
	});

	it("offers none of them to a person who isn't an owner: at home (desktop)", async () => {
		const page = await emptyHome(false, DESKTOP);
		await drawn("[data-note='nothingToShow']", "home");
		await page.loaded();
		assert.ok(document.querySelector("[data-open-plugins]") === null, "no Open Plugins");
	});

	it("offers none of them to a person who isn't an owner: in the corner menu (desktop)", async () => {
		const page = await inWholeView(false, DESKTOP);
		await press(page, '[data-corner-button="desktop"]');
		await drawn("[data-corner-popup] [data-account-me]", "the corner menu");
		await page.loaded();
		assert.ok(document.querySelector("[data-corner-plugins]") === null, "none in the corner menu");
	});

	it("offers none of them to a person who isn't an owner: in the apps sheet (phone)", async () => {
		const page = await inWholeView(false, PHONE);
		await press(page, '[data-corner-button="phone"]');
		await drawn("[data-apps-sheet] [data-account-me]", "the sheet");
		await page.loaded();
		assert.ok(document.querySelector("[data-sheet-plugins]") === null, "none in the sheet");
	});
});
