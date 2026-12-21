// The frame (`frame.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the browser's `frame.test.ts`, ERNDL-1768): the bar
// around the page's view; the main area inset (`data-inset`) for a view, the chrome's own pages and home with no app,
// never for an app (an app whose view failed: `view-boundary.stand-ins.test.tsx`); an unknown path drawn by the chrome
// itself (the old `/me` among them); the install's default app held once from the page's start, whatever the address;
// with no app registered, home says there is nothing yet, the address as it is; the main area is the main command
// scope, on its own element, whatever it shows; an app keeping the reader in (`chrome: "app"`, the chrome not said
// shown) switches the page-level commands off, one showing the chrome doesn't; a page hold's title-bar item shows in
// the bar on every page, after the screen's items (the browser's fold: `frame.test.ts`); the bar starts with the Pi
// mark, a link Home, for an app drawing no way of its own there.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { type Command, pageHold, plugin, useCommand } from "@earendil-works/pi-roam/v1/web";
import { TitleBarItem } from "@earendil-works/pi-roam/v1/web/chrome";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI, Root } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** The frame's `data-inset`: `""` while the main area is inset, `undefined` while it isn't. */
const inset = () => document.querySelector<HTMLElement>("[data-frame]")?.dataset.inset;

/** A command with no view, handled by a page hold. */
const PageLevel: Command = {
	id: "roam-test-frame.page-level",
	title: plugin("roam-test-frame")
		.messages({ en: { title: "Page level" } })
		.message("title"),
};

/** A page hold handling `PageLevel`, as a plugin's commands with no view are. */
function PageLevelHold() {
	useCommand(PageLevel, () => undefined);
	return null;
}

/** A facet with that page hold. */
const pageLevelFacet = defineFacet((_host, self) => pageHold(self, PageLevelHold));

/** A page hold with a control in the title bar, as a plugin's control on every page is. */
function ControlHold() {
	return (
		<TitleBarItem>
			<button data-bar-hold="" type="button">
				Aa
			</button>
		</TitleBarItem>
	);
}

/** A facet with that page hold. */
const controlFacet = defineFacet((_host, self) => pageHold(self, ControlHold));

/** The title bar's items in its row, in order: the test app's by their names, the hold's `hold`. */
const rowItems = () =>
	[...document.querySelectorAll<HTMLElement>('[data-title-bar-slot="items"] [data-title-bar-item]')].map(
		(item) =>
			item.querySelector<HTMLElement>("[data-bar-item]")?.dataset.barItem ??
			(item.querySelector("[data-bar-hold]") === null ? "?" : "hold"),
	);

/** Moves the page to `path` in this document, as the browser cases push an entry. */
const push = (path: string) => history.pushState({ roamEntry: crypto.randomUUID() }, "", path);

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

describe("the frame on stand-ins", () => {
	it("shows the bar around the page's view", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=roam-test-app.app` }, context);
		await drawn("[data-top-bar]", "the bar");
		await drawn("[data-app] [data-items]", "the page's view");
		assert.equal(document.querySelector<HTMLElement>("[data-frame]")?.dataset.frame, "app");
	});

	// Mario: an app with no rail of its own (Game lab) left no way back Home but ⌘K.
	it("starts the bar with the Pi mark, a link Home, for an app with no way of its own", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=roam-test-app.app` }, context);
		await drawn("[data-top-bar] [data-title-bar-home]", "the Pi mark");
		const home = document.querySelector("[data-title-bar-home]");
		assert.equal(home?.getAttribute("href"), "/");
		assert.equal(home?.getAttribute("aria-label"), "Home");
	});

	it("insets the main area for a view and the chrome's own page, never for an app", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=roam-test-app.wide` }, context);
		await drawn("[data-wide]", "the view");
		assert.equal(inset(), "", "a view inset");
		push("/?app=roam-test-app.global");
		await drawn('[data-app="roam-test-app.global"]', "the app");
		await waitFor(() => assert.equal(inset(), undefined, "an app not inset"));
		push("/elsewhere");
		await drawn("[data-note='notFound']", "the chrome's own page");
		await waitFor(() => assert.equal(inset(), "", "the chrome's own page inset"));
	});

	it("makes the main area the main command scope, whatever it shows", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=roam-test-app.app` }, context);
		await drawn("[data-app] [data-items]", "the page's view");
		const main = document.querySelector("[data-app]")?.closest('[data-command-scope="main"]');
		assert.ok(main !== null && main !== undefined && main.tagName === "MAIN", "the main area is the main scope");
		await page.close(context);
		page = await chromeStandIns({ address: "/me/elsewhere" }, context);
		await drawn("[data-note='notFound']", "nothing here");
		assert.ok(
			document.querySelector("[data-note='notFound']")?.closest('[data-command-scope="main"]') !== null,
			"also around what the chrome draws itself",
		);
	});

	it("switches the page-level commands off for an app keeping the reader in, not for one showing the chrome", async () => {
		const pageLevel = () => commandsAt(null).some(({ command }) => command === PageLevel.id);
		page = await chromeStandIns(
			{ address: "/-/shown?app=roam-test-app.kiosk", facets: [{ name: "page-level", facet: pageLevelFacet }] },
			context,
		);
		await drawn("[data-top-bar]", "the bar");
		await waitFor(() => assert.ok(pageLevel(), "the page-level commands on while the app shows the chrome"));
		await page.close(context);
		page = await chromeStandIns(
			{ address: "/-/silent?app=roam-test-app.kiosk", facets: [{ name: "page-level", facet: pageLevelFacet }] },
			context,
		);
		await drawn('[data-app="roam-test-app.kiosk"]', "the app");
		await waitFor(() => assert.ok(!pageLevel(), "off while the app keeps the reader in"));
	});

	it("shows a page hold's title-bar item on every page, after the screen's items", async () => {
		page = await chromeStandIns(
			{ address: "/-/bar?app=roam-test-app.global", facets: [{ name: "roam-test-control", facet: controlFacet }] },
			context,
		);
		await drawn("[data-title-bar] [data-bar-item='f']", "the screen's items");
		await drawn("[data-title-bar] [data-bar-hold]", "the hold's control");
		assert.deepEqual(rowItems(), ["a", "b", "c", "d", "e", "?", "f", "hold"], "after the screen's, in tree order");
		push("/elsewhere");
		await drawn("[data-note='notFound']", "the chrome's own page");
		await waitFor(() => assert.deepEqual(rowItems(), ["hold"], "the hold's alone, still there"));
	});

	it("draws an unknown path itself, the old /me among them", async () => {
		for (const address of ["/me", "/me/elsewhere"]) {
			page = await chromeStandIns({ address }, context);
			await drawn("[data-note='notFound']", "nothing here");
			assert.equal(page.history.url, address, "the address as it is");
			assert.deepEqual(page.errors, []);
			await page.close(context);
		}
		page = undefined;
	});

	it("holds the install's default app from the page's start, whatever the address", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=roam-test-app.wide` }, context);
		await drawn("[data-wide]", "the view");
		assert.equal(
			page.frames.holds().filter(({ contract }) => contract === "pi.things.default-app").length,
			1,
			"the default app held once",
		);
	});

	it("says there is nothing yet at home when no app is registered", async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "anna" },
				tree: { workspace: PI, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["chrome", "things", "layout", "preferences"],
				address: "/",
			},
			context,
		);
		page.render(<Root />);
		await drawn("[data-note='nothingToShow']", "nothing to show");
		assert.equal(document.querySelector<HTMLElement>("[data-frame]")?.dataset.frame, "nothing");
		assert.equal(inset(), "", "inset with no app");
		// No app to pin: the address stays as it is.
		assert.equal(page.history.url, "/");
	});
});
