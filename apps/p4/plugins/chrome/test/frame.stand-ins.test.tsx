// The frame (`frame.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the browser's `frame.test.ts`, ERNDL-1768): the bar
// around the page's view; `/me` and an unknown path drawn by the chrome itself; the install's default app held once
// from the page's start, whatever the address; with no app registered, home says there is nothing yet, the address as
// it is; the main area is the main command scope, on its own element, whatever it shows; an app keeping the reader in
// (`frame: "app"`, the chrome not said shown) switches the page-level commands off, one showing the chrome doesn't.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, defineFacet } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { type Command, pageHold, plugin, useCommand } from "@earendil-works/p4/v1/web";
import { commandsAt } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI, Root } from "./chrome-stand-ins.tsx";

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) =>
	waitFor(() => assert.ok(document.querySelector(selector) !== null, message));

/** A command with no view, handled by a page hold. */
const PageLevel: Command = {
	id: "p4-test-frame.page-level",
	title: plugin("p4-test-frame")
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
		page = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=p4-test-app.app` }, context);
		await drawn("[data-top-bar]", "the bar");
		await drawn("[data-app] [data-items]", "the page's view");
		assert.equal(document.querySelector<HTMLElement>("[data-frame]")?.dataset.frame, "app");
	});

	it("makes the main area the main command scope, whatever it shows", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}/${C}?app=p4-test-app.app` }, context);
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
			{ address: "/-/shown?app=p4-test-app.kiosk", facets: [{ name: "page-level", facet: pageLevelFacet }] },
			context,
		);
		await drawn("[data-top-bar]", "the bar");
		await waitFor(() => assert.ok(pageLevel(), "the page-level commands on while the app shows the chrome"));
		await page.close(context);
		page = await chromeStandIns(
			{ address: "/-/silent?app=p4-test-app.kiosk", facets: [{ name: "page-level", facet: pageLevelFacet }] },
			context,
		);
		await drawn('[data-app="p4-test-app.kiosk"]', "the app");
		await waitFor(() => assert.ok(!pageLevel(), "off while the app keeps the reader in"));
	});

	it("draws /me and an unknown path itself", async () => {
		page = await chromeStandIns({ address: "/me" }, context);
		await drawn("[data-me]", "the person's own page");
		assert.deepEqual(page.errors, []);
		await page.close(context);
		page = await chromeStandIns({ address: "/me/elsewhere" }, context);
		await drawn("[data-note='notFound']", "nothing here");
		assert.equal(page.history.url, "/me/elsewhere", "the address as it is");
	});

	it("holds the install's default app from the page's start, whatever the address", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.wide` }, context);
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
		// No app to pin: the address stays as it is.
		assert.equal(page.history.url, "/");
	});
});
