// The chrome's history moves in a page of its own (`chrome-world.tsx`; the browser's `history-moves.test.ts`,
// ERNDL-1768), each act's exact moves on a wide viewport: the account one push (its link to the person's own modal
// route over the page shown); an app picked in the corner's menu a push to the place's arrival address in it, then a
// replace with the full one; the corner's Home the same; the corner's own page one push. An open menu closes when the
// person goes Back.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { at, chromePage, press } from "./chrome-world.tsx";

/** Asserts the page's moves since `since` are `kinds`, as `flow`; answers how many there are now. */
function moved(page: ComponentPage, since: number, kinds: readonly string[], flow: string): number {
	assert.deepEqual(
		page.moves.slice(since).map(({ kind }) => kind),
		kinds,
		flow,
	);
	return page.moves.length;
}

describe("the chrome's history moves", () => {
	it("the account's link is one push on a wide viewport", async () => {
		const {
			page,
			tree: { PI, A, C },
		} = await chromePage({ address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?app=roam-test-app.app` });
		const seen = page.moves.length;
		await press(page, "[data-account]");
		await at(`/w/${PI}/${A}/${C}?app=roam-test-app.app&modal=pi.chrome.me`);
		moved(page, seen, ["push"], "the account's own modal route");
	});

	it("the corner menu's picks: an app and Home a push then a replace, its own page one push", async () => {
		const {
			page,
			tree: { PI, A },
		} = await chromePage({ address: ({ PI, A }) => `/w/${PI}/${A}?view=roam-test-app.whole` });
		let seen = page.moves.length;
		await press(page, "[data-corner-button]");
		// The corner menu's apps are links to the place's arrival address in that app, replaced in place by the full one.
		await press(page, '[data-corner-popup] [data-switcher-app="roam-test-app.global"]');
		await at(`/w/${PI}/${A}?app=roam-test-app.global`);
		seen = moved(page, seen, ["push", "replace"], "the corner's app");
		history.back();
		// There again before the press: one meant for the page left is refused as it lands.
		await at(`/w/${PI}/${A}?view=roam-test-app.whole`);
		await press(page, "[data-corner-button]");
		await press(page, "[data-corner-popup] [data-switcher-home]");
		await at("/?app=roam-test-app.global");
		seen = moved(page, seen, ["push", "replace"], "the corner's Home");
		history.back();
		// There again before the press: one meant for the page left is refused as it lands.
		await at(`/w/${PI}/${A}?view=roam-test-app.whole`);
		await press(page, "[data-corner-button]");
		await press(page, "[data-corner-popup] [data-account-me]");
		await at(`/w/${PI}/${A}?view=roam-test-app.whole&modal=pi.chrome.me`);
		moved(page, seen, ["push"], "the corner's own page");
	});

	// Astra, ERNDL-1271 polish round 2: an open menu followed the browser's Back onto another page.
	it("an open menu closes when the person goes Back", async () => {
		// Two whole-page views, the corner button over both: the menu stays only if Back left it open.
		const {
			page,
			tree: { PI, A, C },
		} = await chromePage({ address: ({ PI, A }) => `/w/${PI}/${A}?view=roam-test-app.whole` });
		await waitFor(() => assert.ok(document.querySelector("[data-whole]") !== null, "the view"));
		history.pushState({ roamEntry: crypto.randomUUID() }, "", `/w/${PI}/${A}/${C}?view=roam-test-app.whole`);
		await at(`/w/${PI}/${A}/${C}?view=roam-test-app.whole`);
		await press(page, "[data-corner-button]");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-corner-popup][data-open]") !== null, "the corner's menu open"),
		);
		history.back();
		await at(`/w/${PI}/${A}?view=roam-test-app.whole`);
		await waitFor(() => assert.ok(document.querySelector("[data-corner-popup]") === null, "the menu closed"));
		assert.ok(document.querySelector("[data-corner-button]") !== null, "the corner button still there");
	});
});
