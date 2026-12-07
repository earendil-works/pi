// The add dialog (`add-thing.tsx`) in a browser, on the real store: Make offers what `makes` offers (notes, for an
// Editor), filtered by the search; the make answered through `onAdded` and the sheet closed, its maker's Admin row on
// the new thing; a paste past the search's wire bound stops at it; Back closes the dialog first; an `onAdded` navigating
// to the thing made stays there. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { onEveryPage, pageWorld } from "./page-world.ts";

describe("the add dialog", { skip: BROWSER_SKIP }, () => {
	it("makes what makes offers, its maker Admin of it; Back closes it", async () => {
		const w = await pageWorld();
		try {
			await w.probe("add");
			await w.shows(`[data-things-add-thing][data-things-held] [data-things-make="p4.notes.notes"]`);
			await w.page.browser.type("[data-things-add-query]", "zzz");
			await w.page.browser.wait(`document.querySelector('[data-things-make="p4.notes.notes"]') === null`);
			await w.probe("add");
			await w.page.browser.click(`[data-things-make="p4.notes.notes"]`);
			await w.page.browser.click("[data-things-make-go]");
			await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			const made = await w.page.browser.text("[data-added]");
			const rows = await w.store(
				async (store, ctx) => (await store.roles.at.page({ at: made as never }, 10, ctx)).items,
			);
			assert.deepEqual(
				rows.map((row) => [row.party, row.role, row.source]),
				[[w.party, "admin", { kind: "system", as: "maker" }]],
				"the maker's row written",
			);
			// Back closes a dialog first: the address stays.
			await w.page.browser.click("[data-open-dialog]");
			await w.shows("[data-things-add-thing]");
			const at = await w.page.browser.evaluate("location.href");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-things-add-thing]") === null`);
			assert.equal(await w.page.browser.evaluate("location.href"), at);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a paste past the search's wire bound stops at it: the dialog stays usable, nothing refused", async () => {
		const w = await pageWorld();
		try {
			await w.probe("add");
			await w.shows(`[data-things-make="p4.notes.notes"]`);
			await w.page.browser.type("[data-things-add-query]", "x".repeat(QUERY_MAX + 1));
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-things-add-query]").value.length`),
				QUERY_MAX,
			);
			await w.page.browser.wait(`document.querySelector('[data-things-make="p4.notes.notes"]') === null`);
			assert.equal(await w.page.browser.evaluate(`document.querySelectorAll("[data-things-add-query]").length`), 1);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

// Astra, ERNDL-1271 polish round 4: `onAdded`'s navigation ran inside the sheet's close, before its traversal, and
// the close took the page back.
describe("the add dialog's onAdded", { skip: BROWSER_SKIP }, () => {
	it("navigating to the thing just made, stays there: the close's step back goes first", async () => {
		const w = await pageWorld();
		try {
			const { browser } = w.page;
			await w.probe("add-and-open");
			await browser.evaluate(TRACK_TRAVERSALS);
			await browser.click(`[data-things-make="p4.notes.notes"]`);
			await w.shows("[data-things-make-go]");
			await browser.click("[data-things-make-go]");
			// The navigation leaves the probe's page at once: the thing's id is read from the address.
			const thing = `/w/${w.team}/t/`;
			await browser.wait(
				`location.pathname.startsWith(${JSON.stringify(thing)}) && location.pathname.length > ${thing.length}`,
			);
			const to = await browser.evaluate<string>("location.pathname");
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				[
					await browser.evaluate("location.pathname"),
					await browser.evaluate("history.state?.p4sheet === undefined"),
				],
				[to, true],
			);
		} finally {
			await w.close();
		}
	});
});

describe("the add dialog on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("add-thing", async (w, role) => {
		await w.probe("add");
		// Absence is read only once the workspace's reference and its `makes` are in.
		await w.shows("[data-things-add-thing][data-things-held]");
		// Notes are made from Editor up (the owner is Admin at Pi); a guest (a Viewer) makes nothing.
		if (role === "guest") assert.ok(await w.gone("[data-things-make]"));
		else await w.shows(`[data-things-make="p4.notes.notes"]`);
	});
});
