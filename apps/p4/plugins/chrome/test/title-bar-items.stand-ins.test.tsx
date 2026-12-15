// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`, `title-bar-fold.ts`) on page stand-ins
// (`chrome-stand-ins.tsx`, the test app's `p4-test-app.own` placing the chrome's items itself and its global app's
// items at its piece `bar`; the browser's `title-bar-items.test.ts` and `title-bar-fold.test.ts`, ERNDL-1768): an app
// placing the chrome's items itself has its first item at the bar's start, the title, its other items after it, none of
// the chrome's own items; items show in tree order, one mounted later before those declared after it; an item's
// changing content stays in its item; a screen's items go with it and the chrome's own come back; the latest title
// mounted shows alone, the one before once it goes, in the same bar; an item or a title in a hosted view is in no bar,
// the same view as the page's top view fills it. No layout here: nothing folds. Moves in one document go by the page's
// own history (`history.pushState` with an entry key, as the browser cases push).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { commandsAt } from "@earendil-works/p4/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { OwnCommand } from "../../../test/plugins/test-app/web.tsx";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Whether something matches `selector`. */
const has = (selector: string) => document.querySelector(selector) !== null;

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) => waitFor(() => assert.ok(has(selector), message));

/** The title bar's slot an element matching `selector` lies in, if any. */
const slotOf = (selector: string) =>
	document.querySelector(selector)?.closest<HTMLElement>("[data-title-bar-slot]")?.dataset.titleBarSlot ?? null;

/** The names of the test app's bar items in the bar's row, in order. */
const rowNames = () =>
	[...document.querySelectorAll<HTMLElement>('[data-title-bar-slot="items"] [data-bar-item]')].map(
		(item) => item.dataset.barItem,
	);

/** Moves the page to `path` in this document, as the browser cases push an entry. */
const push = (path: string) => history.pushState({ p4entry: crypto.randomUUID() }, "", path);

let page: PageStandIns | undefined;
afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

describe("the title bar's items on stand-ins", () => {
	// The phone's run stays in the browser: the items seen in their places on a phone.
	it("shows an app's first item at the bar's start, its title, its other items after it, none of the chrome's own (desktop)", async () => {
		page = await chromeStandIns({ address: `/?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-bar] [data-switcher]");
		// The account draws once the person's hold answers, which may come after the switcher's.
		await drawn("[data-title-bar] [data-own-account] [data-account-menu]");
		assert.equal(
			document.querySelectorAll("[data-title-bar] [data-switcher-pi]").length,
			1,
			"the app's switcher, none of the chrome's",
		);
		assert.equal(
			document.querySelectorAll("[data-title-bar] [data-account-menu]").length,
			1,
			"the app's account, none of the chrome's",
		);
		assert.equal(slotOf("[data-own-bar]"), "start", "the app's first item at the bar's start");
		assert.equal(slotOf("[data-own-title]"), "title", "the title in its place");
		assert.equal(slotOf("[data-own-action]"), "items", "the other items after the title");
		assert.equal(slotOf("[data-own-account]"), "items", "the other items after the title");
		assert.ok(has("[data-title-bar] h1 [data-own-title]"), "the title a heading");
		assert.ok(has("[data-title-bar] [data-own-subtitle]"), "its subtitle");
	});

	it("runs a command an item's content handles for a press in the bar: the item is marked with its screen's scope", async () => {
		page = await chromeStandIns({ address: `/-/command?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-command]");
		const handled = commandsAt(document.querySelector("[data-own-command]")).map(({ command }) => command);
		assert.ok(handled.includes(OwnCommand.id), "the item's command is on the walk from the bar");
	});

	it("shows the items in tree order: one mounted later before those declared after it", async () => {
		page = await chromeStandIns({ address: "/-/bar" }, context);
		await drawn("[data-title-bar] [data-bar-item='f']");
		assert.deepEqual(rowNames(), ["a", "b", "c", "d", "e", "f"], "the items in the order declared");
		(document.querySelector("[data-bar-add]") as HTMLButtonElement).click();
		await drawn("[data-title-bar] [data-bar-item='late']");
		assert.deepEqual(rowNames(), ["late", "a", "b", "c", "d", "e", "f"], "tree order: the later one first");
	});

	it("keeps an item's changing content in its item", async () => {
		page = await chromeStandIns({ address: `/-/fine?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-bar]");
		push(`/-/extra?app=${TestOwnApp}`);
		await drawn("[data-title-bar] [data-own-extra]");
		const item = (selector: string) => document.querySelector(selector)?.closest("[data-title-bar-item]");
		assert.ok(item("[data-own-extra]") === item("[data-own-bar]"), "the new content in its item");
	});

	it("takes a screen's items and title with it, and the chrome's own come back", async () => {
		page = await chromeStandIns({ address: `/?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-title]");
		push("/");
		await drawn("[data-app='p4-test-app.global']", "home's app");
		await waitFor(() => assert.ok(!has("[data-own-title]"), "the screen's title gone"));
		assert.ok(!has("[data-own-bar], [data-own-account], [data-own-action]"), "the screen's items gone");
		assert.ok(!has("[data-title-bar-title]"), "no title left");
		assert.ok(!has("[data-title-bar-item]"), "no item container left");
		await drawn("[data-title-bar] [data-switcher-pi]", "the chrome's own items");
		assert.equal(slotOf("[data-switcher-pi]"), "start");
		assert.equal(slotOf("[data-account-menu]"), "end");
	});

	it("shows the latest title mounted, alone, and the one before once it goes", async () => {
		page = await chromeStandIns({ address: `/-/second?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-second]");
		assert.ok(!has("[data-own-title]"), "the latest title alone");
		const bar = document.querySelector("[data-title-bar]");
		push(`/-/fine?app=${TestOwnApp}`);
		await drawn("[data-title-bar] [data-own-title]", "the title before, back");
		assert.ok(!has("[data-own-second]"), "the second title gone");
		assert.ok(bar !== null && document.querySelector("[data-title-bar]") === bar, "the same bar");
	});

	it("shows no item or title of a hosted view, those of the same view as the page's top view", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?app=${TestOwnApp}` }, context);
		await drawn(`[data-items='${A}']`, "the hosted items view");
		// The bar's title, the app's or (wrongly) the hosted view's: then no item or title of the hosted view is in it.
		await drawn("[data-title-bar] :is([data-own-title], [data-items-title])", "a title in the bar");
		assert.ok(!has("[data-items-trailing], [data-items-title]"), "no item or title of a hosted view in the bar");
		push(`/w/${PI}/${A}?view=p4-test-app.items`);
		await drawn(`[data-title-bar] [data-items-title='${A}']`, "the top view's title in the bar");
		assert.equal(slotOf("[data-items-trailing]"), "items");
	});
});
