// The add dialog (`add-thing.tsx`) in a browser, on the real store: Make offers what `makes` offers (notes, with a Make
// tick for it), filtered by the search; the kind's default ticks previewed per party, an unticked party sent as
// `without` (the new thing has no Everyone here row); no Link part without Link; the make answered through `onAdded`
// and the sheet closed; Link offers the linkable list's rows (a thing in Pi, where the person has Link too) and links
// one; Back closes the dialog first; an `onAdded` navigating to the thing made stays there. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { QUERY_MAX } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";

/** The page's person put into Pi with Link there, and a note `name` made in Pi: one they may link into Team. */
async function linkable(w: PageWorld, name: string) {
	await w.putIn(w.party, w.pi);
	await w.tick(w.pi, "link", { workspace: w.pi });
	return w.thing(name, { workspace: w.pi });
}

describe("the add dialog", { skip: BROWSER_SKIP }, () => {
	it("makes what makes offers, its defaults previewed, an unticked party left out; Back closes it", async () => {
		const w = await pageWorld({ ticks: ["@make:@earendil-works/p4-notes.notes"] });
		try {
			await w.probe("add");
			await w.shows(`[data-things-add-thing][data-things-held] [data-things-make="@earendil-works/p4-notes.notes"]`);
			assert.ok(await w.gone("[data-things-add-part]"), "no Link here: no Link part");
			await w.page.browser.type("[data-things-add-query]", "zzz");
			await w.page.browser.wait(
				`document.querySelector('[data-things-make="@earendil-works/p4-notes.notes"]') === null`,
			);
			await w.probe("add");
			await w.page.browser.click(`[data-things-make="@earendil-works/p4-notes.notes"]`);
			await w.shows(`[data-things-defaults="@earendil-works/p4-notes.notes"] [data-things-default="agents"]`);
			await w.page.browser.click(`[data-things-default="everyone"]`);
			await w.page.browser.click("[data-things-make-go]");
			await w.page.browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			const made = await w.page.browser.text("[data-added]");
			const rows = await w.store(
				async (store, ctx) => (await store.ticks.here.page({ workspace: w.team }, 100, ctx)).items,
			);
			const own = rows.filter((row) => row.thing === made);
			assert.ok(
				own.some((row) => row.party.kind === "person"),
				"the maker's rows written",
			);
			assert.ok(!own.some((row) => row.party.kind === "everyone"), "Everyone here left out");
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

	it("links what may be linked (a full-screen sheet on a phone)", async () => {
		const w = await pageWorld({ ticks: ["link"], viewport: PHONE });
		try {
			const shared = await linkable(w, "Shared list");
			await w.probe("add");
			await w.shows(`[data-sheet-frame="drawer"]`);
			await w.page.browser.click(`[data-things-add-part="link"]`);
			await w.shows(`[data-things-link="${shared}"]`);
			assert.ok(await w.gone("[data-things-make]"), "Link alone, no Make");
			await w.page.browser.click(`[data-things-link="${shared}"]`);
			await w.page.browser.click("[data-things-link-go]");
			await w.page.browser.wait(`document.querySelector("[data-added]").textContent === ${JSON.stringify(shared)}`);
			assert.ok(await w.gone("[data-sheet-frame]"), "the sheet closed");
			const links = await w.store(
				async (store, ctx) => (await store.links.where.page({ thing: ids.thing(shared) }, 10, ctx)).items,
			);
			assert.deepEqual(links.map(({ workspace }) => workspace).sort(), [w.pi, w.team].sort());
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a paste past the search's wire bound stops at it: the dialog stays usable, nothing refused", async () => {
		const w = await pageWorld({ ticks: ["link"] });
		try {
			const plan = await linkable(w, "Plan");
			await w.probe("add");
			await w.page.browser.click(`[data-things-add-part="link"]`);
			await w.shows(`[data-things-link="${plan}"]`);
			await w.page.browser.type("[data-things-add-query]", "x".repeat(QUERY_MAX + 1));
			assert.equal(
				await w.page.browser.evaluate(`document.querySelector("[data-things-add-query]").value.length`),
				QUERY_MAX,
			);
			await w.page.browser.wait(`document.querySelector('[data-things-link="${plan}"]') === null`);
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
		const w = await pageWorld({ ticks: ["@make:@earendil-works/p4-notes.notes"] });
		try {
			const { browser } = w.page;
			await w.probe("add-and-open");
			await browser.evaluate(TRACK_TRAVERSALS);
			await browser.click(`[data-things-make="@earendil-works/p4-notes.notes"]`);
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
		// The owner may make notes here (every Make by the owner route) and link; a member or guest neither.
		if (role === "owner") {
			await w.shows(`[data-things-make="@earendil-works/p4-notes.notes"]`);
			await w.shows(`[data-things-add-part="link"]`);
		} else {
			assert.ok(await w.gone("[data-things-make]"));
			assert.ok(await w.gone("[data-things-add-part]"));
		}
	});
});
