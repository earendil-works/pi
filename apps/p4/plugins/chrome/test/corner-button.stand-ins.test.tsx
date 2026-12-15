// The corner button (`corner-button.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the browser's
// `corner-button.test.ts`, ERNDL-1768): over a whole-page view it stands alone, no bar, a secondary button (it showed
// no background over a view's content), its menu Home, the apps and the person's own modal route, Home going home where
// the bar is back; over a thing's whole-page view too, an app picked showing the thing in it; on a phone it opens the
// apps sheet with the person's own modal route, Back closing it where the page was.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await drawn(selector);
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Waits until the page is at `url`. */
const at = (page: PageStandIns, url: string) => waitFor(() => assert.equal(page.history.url, url, `at ${url}`));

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

describe("the corner button on stand-ins", () => {
	it("stands alone over a whole-page view: Home, the apps and the person's own modal route in its menu", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.whole` }, context);
		await drawn("[data-whole]", "the whole-page view");
		assert.ok(document.querySelector("[data-top-bar]") === null, "no bar");
		// Mario on his phone, ERNDL-1271: with no background it got lost over a view's content.
		assert.equal(document.querySelector<HTMLElement>("[data-corner-button]")?.dataset.hierarchy, "secondary");
		await press(page, "[data-corner-button]");
		await drawn('[data-corner-popup] [data-switcher-app="p4-test-app.global"]', "the apps");
		await drawn("[data-corner-popup] [data-account-me]", "the person's own modal route");
		await press(page, "[data-corner-popup] [data-switcher-home]");
		await waitFor(() => assert.equal(new URL(page!.history.url, "http://pi.test").pathname, "/", "home"));
		await drawn("[data-top-bar]", "the bar back");
	});

	// keeper-p3, piece B's docs pass: test 5's thing view.
	it("stands alone over a thing's whole-page view too, its menu Home and the apps", async () => {
		const card = ids.thing("card", CardKind);
		page = await chromeStandIns(
			{
				address: `/w/${PI}/${A}/t/${card}?view=p4-test-chrome-kinds.poster`,
				plugins: ["chrome-kinds"],
				inA: [{ thing: card, kind: CardKind.name, name: "Card", ticks: ["use"] }],
				serve: [standIn(CardKind, () => ({ size: constant("big") }))],
			},
			context,
		);
		await drawn('[data-frame][data-area="page"]', "the whole-page area");
		assert.ok(document.querySelector("[data-top-bar]") === null, "no bar");
		await press(page, "[data-corner-button]");
		await press(page, '[data-corner-popup] [data-switcher-app="p4-test-app.global"]');
		await at(page, `/w/${PI}/${A}/t/${card}?app=p4-test-app.global`);
		await drawn("[data-top-bar]", "the bar back");
	});

	it("opens the apps sheet on a phone, with the person's own modal route", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.whole`, viewport: PHONE }, context);
		await press(page, "[data-corner-button]");
		await drawn("[data-apps-sheet] [data-account-me]", "the apps sheet with the person's own modal route");
		page.back();
		await waitFor(() => assert.ok(document.querySelector("[data-apps-sheet]") === null, "the sheet closed"));
		await at(page, `/w/${PI}/${A}?view=p4-test-app.whole`);
	});
});
