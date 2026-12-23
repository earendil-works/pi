// The corner button (`corner-button.tsx`) and its apps (`switcher.ts`) in a page of its own (`chrome-world.tsx`, a
// second plugin's app listed after the test app's three; the browser's `corner-button.test.ts`, ERNDL-1768): over a
// whole-page view it stands alone, no bar, a secondary button (it showed no background over a view's content), its
// menu Home, the apps and the person's own modal route, Home going home where the bar is back; its apps every listed
// app in plugin order, named by its title, on a desktop and a phone; a pick shows the place in that app, the path
// kept, also where the place opens with another app; opening it holds nothing, Pi held once for the page; over a
// thing's whole-page view too, an app picked showing the thing in it; on a phone it opens the apps sheet with the
// person's own modal route, Back closing it where the page was.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type ComponentPage, closePage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { CardKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { chromePage, type Tree } from "./chrome-world.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** Clicks what `selector` matches, once drawn. */
async function press(page: ComponentPage, selector: string): Promise<void> {
	await drawn(selector);
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Every app of the test world with the second plugin, in plugin order. */
const EVERY = "roam-test-app.global roam-test-app.app roam-test-app.nested roam-test-home.launcher";

/** The open corner menu's or apps sheet's app entries. */
const entries = () => [
	...document.querySelectorAll<HTMLElement>(":is([data-corner-popup], [data-apps-sheet]) [data-switcher-app]"),
];

/** Waits until the page is at `url`. */
const at = (_page: ComponentPage, url: string) =>
	waitFor(() => assert.equal(location.pathname + location.search, url, `at ${url}`));

let page: ComponentPage | undefined;
let tree: Tree;
/** Opens the chrome at the address `at` makes of the case's tree. */
async function opened(options: Parameters<typeof chromePage>[0]): Promise<ComponentPage> {
	const made = await chromePage(options);
	tree = made.tree;
	page = made.page;
	return page;
}
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await closePage();
	}
});

describe("the corner button on stand-ins", () => {
	it("stands alone over a whole-page view: Home, the apps and the person's own modal route in its menu", async () => {
		page = await opened({ address: ({ PI, A }) => `/w/${PI}/${A}?view=roam-test-app.whole` });
		await drawn("[data-whole]", "the whole-page view");
		assert.ok(document.querySelector("[data-top-bar]") === null, "no bar");
		// Mario on his phone, ERNDL-1271: with no background it got lost over a view's content.
		assert.equal(document.querySelector<HTMLElement>("[data-corner-button]")?.dataset.hierarchy, "secondary");
		await press(page, "[data-corner-button]");
		await drawn('[data-corner-popup] [data-switcher-app="roam-test-app.global"]', "the apps");
		await drawn("[data-corner-popup] [data-account-me]", "the person's own modal route");
		await press(page, "[data-corner-popup] [data-switcher-home]");
		await waitFor(() => assert.equal(location.pathname, "/", "home"));
		await drawn("[data-top-bar]", "the bar back");
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`lists every app in plugin order, named by its title (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await opened({
				address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
				plugins: ["test-home"],
				viewport,
			});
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
		page = await opened({
			address: ({ PI, A, C }) => `/w/${PI}/${A}/${C}?view=roam-test-app.whole`,
			plugins: ["test-home"],
		});
		await drawn("[data-whole]", "the whole-page view");
		const held = page.frames.holds().length;
		await press(page, "[data-corner-button]");
		await waitFor(() => assert.equal(entries().length, 4, "the menu open"));
		assert.deepEqual(page.frames.holds().slice(held), [], "opening the menu holds nothing");
		// The nested app at C, which A opens with the test app: the pick shows C in it.
		await press(page, '[data-corner-popup] [data-switcher-app="roam-test-app.nested"]');
		await at(page, `/w/${tree.PI}/${tree.A}/${tree.C}?app=roam-test-app.nested`);
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLElement>('[data-app="roam-test-app.nested"]')?.dataset.root, ""),
		);
		// Pi held as `useWorkspace(PI_WORKSPACE)` does (`""`), once for the page.
		const pis = page.frames
			.holds()
			.filter(({ contract, params }) => contract === "pi.things.workspace" && JSON.parse(params).workspace === "");
		assert.equal(pis.length, 1, "Pi held once for the page");
	});

	// keeper-p3, piece B's docs pass: test 5's thing view.
	it("stands alone over a thing's whole-page view too, its menu Home and the apps", async () => {
		page = await opened({
			address: ({ PI, A, card }) => `/w/${PI}/${A}/t/${card}?view=roam-test-chrome-kinds.poster`,
			plugins: ["chrome-kinds"],
			inA: { kind: CardKind.name, name: "Card" },
		});
		await drawn('[data-frame][data-area="page"]', "the whole-page area");
		assert.ok(document.querySelector("[data-top-bar]") === null, "no bar");
		await press(page, "[data-corner-button]");
		await press(page, '[data-corner-popup] [data-switcher-app="roam-test-app.global"]');
		await at(page, `/w/${tree.PI}/${tree.A}/t/${tree.card}?app=roam-test-app.global`);
		await drawn("[data-top-bar]", "the bar back");
	});

	it("opens the apps sheet on a phone, with the person's own modal route", async () => {
		page = await opened({
			address: ({ PI, A }) => `/w/${PI}/${A}?view=roam-test-app.whole`,
			viewport: PHONE,
		});
		await press(page, "[data-corner-button]");
		await drawn("[data-apps-sheet] [data-account-me]", "the apps sheet with the person's own modal route");
		history.back();
		await waitFor(() => assert.ok(document.querySelector("[data-apps-sheet]") === null, "the sheet closed"));
		await at(page, `/w/${tree.PI}/${tree.A}?view=roam-test-app.whole`);
	});
});
