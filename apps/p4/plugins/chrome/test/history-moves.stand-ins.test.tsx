// The chrome's history moves on page stand-ins (`chrome-stand-ins.tsx`; the browser's `history-moves.test.ts`,
// ERNDL-1768), each act's exact moves on a wide viewport: the account one push (its link to the person's own modal
// route over the page shown); an app picked in the switcher or the corner's menu a push to the place's arrival address
// in it, then a replace with the full one; π and the corner's Home the same; the corner's own page one push. An open
// menu closes when the person goes Back.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Waits until the page is at `url`. */
const at = (page: PageStandIns, url: string) => waitFor(() => assert.equal(page.history.url, url, `at ${url}`));

/** Asserts the page's moves since `since` are `kinds`, as `flow`; answers how many there are now. */
function moved(page: PageStandIns, since: number, kinds: readonly string[], flow: string): number {
	assert.deepEqual(
		page.log.moves.slice(since).map(({ kind }) => kind),
		kinds,
		flow,
	);
	return page.log.moves.length;
}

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

describe("the chrome's history moves on stand-ins", () => {
	it("the account's link is one push on a wide viewport, the switcher's pick and π a push then a replace", async () => {
		const p = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=p4-test-app.app` }, context);
		page = p;
		await waitFor(() => assert.ok(document.querySelector("[data-switcher]") !== null, "the switcher"));
		let seen = p.log.moves.length;
		await press(p, "[data-account]");
		await at(p, `/w/${PI}/${A}/${C}?app=p4-test-app.app&modal=pi.chrome.me`);
		seen = moved(p, seen, ["push"], "the account's own modal route");
		p.back();
		await at(p, `/w/${PI}/${A}/${C}?app=p4-test-app.app`);
		seen = p.log.moves.length;
		await press(p, "[data-switcher]");
		// An app picked: its link is the place's arrival address in that app, replaced in place by the full one.
		await press(p, '[data-switcher-popup] [data-switcher-app="p4-test-app.global"]');
		await at(p, `/w/${PI}/${A}/${C}?app=p4-test-app.global`);
		seen = moved(p, seen, ["push", "replace"], "the switcher's app");
		await press(p, "[data-switcher-pi]");
		await at(p, "/?app=p4-test-app.global");
		moved(p, seen, ["push", "replace"], "π, Home");
	});

	it("the corner menu's picks: an app and Home a push then a replace, its own page one push", async () => {
		const p = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.whole` }, context);
		page = p;
		let seen = p.log.moves.length;
		await press(p, "[data-corner-button]");
		// The corner menu's apps are the switcher's links (arrival addresses), replaced in place by the full one.
		await press(p, '[data-corner-popup] [data-switcher-app="p4-test-app.global"]');
		await at(p, `/w/${PI}/${A}?app=p4-test-app.global`);
		seen = moved(p, seen, ["push", "replace"], "the corner's app");
		p.back();
		await press(p, "[data-corner-button]");
		await press(p, "[data-corner-popup] [data-switcher-home]");
		await at(p, "/?app=p4-test-app.global");
		seen = moved(p, seen, ["push", "replace"], "the corner's Home");
		p.back();
		await press(p, "[data-corner-button]");
		await press(p, "[data-corner-popup] [data-account-me]");
		await at(p, `/w/${PI}/${A}?view=p4-test-app.whole&modal=pi.chrome.me`);
		moved(p, seen, ["push"], "the corner's own page");
	});

	// Astra, ERNDL-1271 polish round 2: an open menu followed the browser's Back onto another page.
	it("an open menu closes when the person goes Back", async () => {
		const p = await chromeStandIns({ address: "/?app=p4-test-app.global" }, context);
		page = p;
		await press(p, "[data-switcher]");
		await press(p, '[data-switcher-popup] [data-switcher-app="p4-test-app.app"]');
		await at(p, "/?app=p4-test-app.app");
		await press(p, "[data-switcher]");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-switcher-popup]") !== null, "the switcher's menu open"),
		);
		p.back();
		await at(p, "/?app=p4-test-app.global");
		await waitFor(() => assert.ok(document.querySelector("[data-switcher-popup]") === null, "the menu closed"));
	});
});
