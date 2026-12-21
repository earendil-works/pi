// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`, `title-bar-fold.ts`) on page stand-ins
// (`chrome-stand-ins.tsx`, the test app's `roam-test-app.filled` filling the bar and its global app's items at its piece
// `bar`; the browser's `title-bar-items.test.ts` and `title-bar-fold.test.ts`, ERNDL-1768): a screen's items in the
// row, the chrome's end items (the account) at the end, nothing naming the page; items show in tree order, one mounted
// later before those declared after it; an item's changing content stays in its item; a screen's items go with it,
// the chrome's end items stay, in the same bar; an item in a hosted view is in no bar, the same view as the page's top
// view fills it; a title only where a screen gives one, after the items, the latest mounted alone, the one before once
// it goes. No layout here: nothing folds. Moves in one document go by the page's own history
// (`history.pushState` with an entry key, as the browser cases push).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { commandsAt } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { TestFilledApp } from "../../../test/plugins/test-app/contract.ts";
import { FilledCommand } from "../../../test/plugins/test-app/web.tsx";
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
const push = (path: string) => history.pushState({ roamEntry: crypto.randomUUID() }, "", path);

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
	it("shows a screen's items in the row, the chrome's account at the end, nothing naming the page (desktop)", async () => {
		page = await chromeStandIns({ address: `/?app=${TestFilledApp}` }, context);
		await drawn("[data-title-bar] [data-filled-action]");
		// The account draws once the person's hold answers, which may come after the screen's.
		await drawn("[data-title-bar] [data-account]");
		assert.equal(slotOf("[data-filled-bar]"), "items", "the items in the row");
		assert.equal(slotOf("[data-filled-action]"), "items", "the items in the row");
		assert.equal(slotOf("[data-account]"), "end", "the account at the end");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-title-bar-slot]")].map((slot) => slot.dataset.titleBarSlot),
			["items", "title", "end"],
			"the bar's places: the items, the title, the end",
		);
		assert.equal(document.querySelector('[data-title-bar-slot="title"]')?.childElementCount, 0, "no title given");
		assert.equal(document.querySelectorAll("[data-title-bar] :is(h1, [data-switcher])").length, 0, "no name");
	});

	it("runs a command an item's content handles for a press in the bar: the item is marked with its screen's scope", async () => {
		page = await chromeStandIns({ address: `/-/command?app=${TestFilledApp}` }, context);
		await drawn("[data-title-bar] [data-filled-command]");
		const handled = commandsAt(document.querySelector("[data-filled-command]")).map(({ command }) => command);
		assert.ok(handled.includes(FilledCommand.id), "the item's command is on the walk from the bar");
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
		page = await chromeStandIns({ address: `/-/fine?app=${TestFilledApp}` }, context);
		await drawn("[data-title-bar] [data-filled-bar]");
		push(`/-/extra?app=${TestFilledApp}`);
		await drawn("[data-title-bar] [data-filled-extra]");
		const item = (selector: string) => document.querySelector(selector)?.closest("[data-title-bar-item]");
		assert.ok(item("[data-filled-extra]") === item("[data-filled-bar]"), "the new content in its item");
	});

	it("takes a screen's items with it, the chrome's end items staying in the same bar", async () => {
		page = await chromeStandIns({ address: `/?app=${TestFilledApp}` }, context);
		await drawn("[data-title-bar] [data-filled-action]");
		const bar = document.querySelector("[data-title-bar]");
		push("/");
		await drawn("[data-app='roam-test-app.global']", "home's app");
		await waitFor(() => assert.ok(!has("[data-filled-bar], [data-filled-action]"), "the screen's items gone"));
		assert.ok(!has("[data-title-bar-item]"), "no item container left");
		await drawn("[data-title-bar] [data-account]", "the chrome's end items");
		assert.equal(slotOf("[data-account]"), "end", "the chrome's end items at the end");
		assert.ok(bar !== null && document.querySelector("[data-title-bar]") === bar, "the same bar");
	});

	it("shows a screen's title after the items, a heading with its subtitle: the latest mounted alone, the one before once it goes", async () => {
		page = await chromeStandIns({ address: `/-/second?app=${TestFilledApp}` }, context);
		await drawn("[data-title-bar] [data-filled-second]");
		assert.ok(!has("[data-filled-title]"), "the latest title alone");
		assert.equal(slotOf("[data-filled-second]"), "title", "in the bar's title place");
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-title-bar-slot]")].map((slot) => slot.dataset.titleBarSlot),
			["items", "title", "end"],
			"the bar's places: the items, the title, the end",
		);
		const bar = document.querySelector("[data-title-bar]");
		push(`/-/titled?app=${TestFilledApp}`);
		await drawn("[data-title-bar] h1 [data-filled-title]", "the title before, back, a heading");
		assert.ok(has("[data-title-bar] [data-filled-subtitle]"), "its subtitle");
		assert.ok(!has("[data-filled-second]"), "the second title gone");
		push(`/?app=${TestFilledApp}`);
		await waitFor(() => assert.ok(!has("[data-title-bar-title]"), "no title once none is mounted"));
		assert.ok(bar !== null && document.querySelector("[data-title-bar]") === bar, "the same bar");
	});

	it("shows no item of a hosted view, those of the same view as the page's top view", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?app=${TestFilledApp}` }, context);
		await drawn(`[data-items='${A}']`, "the hosted items view");
		// The app's items in the bar: by then the hosted view's would be too, were it to put any there.
		await drawn("[data-title-bar] [data-filled-action]", "the app's items in the bar");
		assert.ok(!has("[data-items-trailing]"), "no item of a hosted view in the bar");
		push(`/w/${PI}/${A}?view=roam-test-app.items`);
		await drawn(`[data-title-bar] [data-items-trailing='${A}']`, "the top view's item in the bar");
		assert.equal(slotOf("[data-items-trailing]"), "items");
	});
});
