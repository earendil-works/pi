// The corner button (`corner-button.tsx`) and its apps (`switcher.ts`) on page stand-ins (`chrome-stand-ins.tsx`, a
// second plugin's app listed after the test app's three; the browser's `corner-button.test.ts`, ERNDL-1768): over a
// whole-page view it stands alone, no bar, a secondary button (it showed no background over a view's content), its
// menu Home, the apps and the person's own modal route, Home going home where the bar is back; its apps every listed
// app in plugin order, named by its title, on a desktop and a phone; a pick shows the place in that app, the path
// kept, also where the place opens with another app; opening it holds nothing, Pi held once for the page; over a
// thing's whole-page view too, an app picked showing the thing in it; on a phone it opens the apps sheet with the
// person's own modal route, Back closing it where the page was.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { constant, BACKGROUND_CONTEXT as context, PublicOrigin } from "@earendil-works/p4/v1";
import { DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, standIn } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await drawn(selector);
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Every app of the test world with the second plugin, in plugin order. */
const EVERY = "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher";

/** The open corner menu's or apps sheet's app entries. */
const entries = () => [
	...document.querySelectorAll<HTMLElement>(":is([data-corner-popup], [data-apps-sheet]) [data-switcher-app]"),
];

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

	for (const viewport of [DESKTOP, PHONE])
		it(`lists every app in plugin order, named by its title (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await chromeStandIns(
				{ address: `/w/${PI}/${A}/${C}?view=p4-test-app.whole`, plugins: ["test-home"], viewport },
				context,
			);
			await press(page, "[data-corner-button]");
			await waitFor(() =>
				assert.equal(
					entries()
						.map((entry) => entry.dataset.switcherApp)
						.join(" "),
					EVERY,
					"each listed app, in order",
				),
			);
			assert.equal(
				entries()
					.map((entry) => entry.textContent)
					.join(","),
				"Global,App,Nested,Launcher",
			);
		});

	it("keeps the path for a pick, also where the place opens with another app; Pi held once, nothing on opening", async () => {
		page = await chromeStandIns(
			{ address: `/w/${PI}/${A}/${C}?view=p4-test-app.whole`, plugins: ["test-home"] },
			context,
		);
		await drawn("[data-whole]", "the whole-page view");
		// The view's Copy link can send its hold after the view is drawn, before the menu opens.
		await waitFor(() =>
			assert.ok(
				page!.frames.holds().some(({ contract }) => contract === PublicOrigin.name),
				"Copy link holds the public origin",
			),
		);
		const held = page.frames.holds().length;
		await press(page, "[data-corner-button]");
		await waitFor(() => assert.equal(entries().length, 4, "the menu open"));
		assert.deepEqual(page.frames.holds().slice(held), [], "opening the menu holds nothing");
		// The nested app at C, which A opens with the test app: the pick shows C in it.
		await press(page, '[data-corner-popup] [data-switcher-app="p4-test-app.nested"]');
		await at(page, `/w/${PI}/${A}/${C}?app=p4-test-app.nested`);
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLElement>('[data-app="p4-test-app.nested"]')?.dataset.root, ""),
		);
		// Pi held as `useWorkspace(PI_WORKSPACE)` does (`""`), once for the page.
		const pis = page.frames
			.holds()
			.filter(({ contract, params }) => contract === "pi.things.workspace" && JSON.parse(params).workspace === "");
		assert.equal(pis.length, 1, "Pi held once for the page");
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
