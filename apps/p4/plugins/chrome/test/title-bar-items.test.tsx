// The title bar's items (`title-bar-items.tsx`, `title-bar.tsx`) on page stand-ins (`chrome-stand-ins.tsx`, the test
// app's `p4-test-app.own` placing the chrome's items itself; the browser's `title-bar-items.test.ts`, ERNDL-1768): each
// item in its slot, the title a heading with its subtitle, none of the chrome's own items; an item's changing content
// keeps its place among the slot's items; a screen's items go with it and the chrome's own come back; the latest title
// mounted shows alone, the one before once it goes, in the same bar; an item or a title in a hosted view is in no bar,
// the same view as the page's top view fills it. Moves in one document go by the page's own history
// (`history.pushState` with an entry key, as the browser cases push).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Whether something matches `selector`. */
const has = (selector: string) => document.querySelector(selector) !== null;

/** Waits until something matches `selector` (`message` names the wait). */
const drawn = (selector: string, message = selector) => waitFor(() => assert.ok(has(selector), message));

/** The title bar's slot an element matching `selector` lies in, if any. */
const slotOf = (selector: string) =>
	document.querySelector(selector)?.closest<HTMLElement>("[data-title-bar-slot]")?.dataset.titleBarSlot ?? null;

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
	// The phone's run stays in the browser: the items seen in their slots on a phone.
	it("shows each item in its slot and the latest title, none of the chrome's own for an app placing them (desktop)", async () => {
		page = await chromeStandIns({ address: `/?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-bar] [data-switcher]");
		// The account draws once the person's hold answers, which may come after the switcher's.
		await drawn("[data-title-bar] [data-own-trailing] [data-account-menu]");
		assert.equal(slotOf("[data-own-bar]"), "leading", "the item in its slot");
		assert.equal(slotOf("[data-own-trailing]"), "trailing", "the item in its slot");
		assert.equal(slotOf("[data-own-title]"), "title", "the title in its slot");
		assert.ok(has("[data-title-bar] h1 [data-own-title]"), "the title a heading");
		assert.ok(has("[data-title-bar] [data-own-subtitle]"), "its subtitle");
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
	});

	it("keeps an item's content in its place among the slot's items when the content changes", async () => {
		page = await chromeStandIns({ address: `/-/fine?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-lead2]");
		push(`/-/extra?app=${TestOwnApp}`);
		await drawn("[data-title-bar] [data-own-extra]");
		const extra = document.querySelector("[data-own-extra]")!;
		const second = document.querySelector("[data-own-lead2]")!;
		assert.ok(
			(extra.compareDocumentPosition(second) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0,
			"the first item's new content before the second item",
		);
	});

	it("takes a screen's items and title with it, and the chrome's own come back", async () => {
		page = await chromeStandIns({ address: `/?app=${TestOwnApp}` }, context);
		await drawn("[data-title-bar] [data-own-title]");
		push("/");
		await drawn("[data-app='p4-test-app.global']", "home's app");
		await waitFor(() => assert.ok(!has("[data-own-title]"), "the screen's title gone"));
		assert.ok(!has("[data-own-bar], [data-own-trailing]"), "the screen's items gone");
		assert.ok(!has("[data-title-bar-title]"), "no title left");
		await drawn("[data-title-bar] [data-switcher-pi]", "the chrome's own items");
		assert.equal(slotOf("[data-switcher-pi]"), "leading");
		assert.equal(slotOf("[data-account-menu]"), "trailing");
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
		await drawn("[data-title-bar] [data-own-title]");
		assert.ok(!has("[data-items-trailing], [data-items-title]"), "no item or title of a hosted view in the bar");
		push(`/w/${PI}/${A}?view=p4-test-app.items`);
		await drawn(`[data-title-bar] [data-items-title='${A}']`, "the top view's title in the bar");
		assert.equal(slotOf("[data-items-trailing]"), "trailing");
	});
});
