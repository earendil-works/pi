// The group page (`group-view.tsx`, the view `things.group`) in a browser, hosted as a host's tab shows it (the
// components probe's `group`, by the view order), on the real store, `Locate` and `Group`: Kids (owners manage it, put
// into Team) with Leo in it shows its members, one row per person with every source, to the owner (with Add member and
// Remove) and to a member of Team (no changes); a guest gets "Not available"; Add member's sheet lists only persons,
// filtered by words, adds the pick live and closes, and Back closes it first; Remove takes a person's own rows, and a
// person in only through a provider has none; a member's name opens their person page through the view host; a hidden
// group shows a Manage people holder its header and that they can't see its members. At both widths, light and dark.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";

/** Kids put into `workspace` (Team by default; owners manage it), Leo in it by hand and through a provider: their ids. */
async function withKids(w: PageWorld, workspace = w.team): Promise<{ readonly kids: string; readonly leo: string }> {
	const kids = await w.group("Kids", workspace);
	const leo = await w.person("Leo");
	await w.store((store, ctx) => store.addToGroup({ group: kids, person: leo, source: { kind: "manual" } }, ctx));
	await w.store((store, ctx) =>
		store.addToGroup({ group: kids, person: leo, source: { kind: "provider", name: "radius" } }, ctx),
	);
	return { kids, leo };
}

describe("a group's page on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("group-page", async (w, role) => {
		const { kids, leo } = await withKids(w);
		await w.probe("group", { g: kids });
		if (role === "guest") {
			await w.shows("[data-things-not-available]");
			assert.equal(await w.page.browser.evaluate(`document.body.textContent.includes("Kids")`), false);
			return;
		}
		await w.page.browser.wait(`document.querySelector("[data-things-group] h1")?.textContent === "Kids"`);
		await w.shows(`[data-things-group-manager]`);
		// One row for Leo, with both his sources.
		await w.page.browser.wait(
			`document.querySelector('[data-things-member="${leo}"]')?.textContent.includes("Added by hand · From radius")`,
		);
		assert.equal(await w.page.browser.evaluate(`document.querySelectorAll("[data-things-member]").length`), 1);
		assert.equal(await w.gone("[data-things-add-member]"), role !== "owner");
		assert.equal(await w.gone(`[data-things-member-remove="${leo}"]`), role !== "owner");
	});
});

describe("a group's manager", { skip: BROWSER_SKIP }, () => {
	it("adds a person from the sheet (persons only, by words), removes one, and has no Remove for a provider's only", async () => {
		const w = await pageWorld({ role: "owner" });
		try {
			const { kids, leo } = await withKids(w);
			const kim = await w.person("Kim");
			const tom = await w.person("Tom");
			await w.group("Kids club");
			const ann = await w.person("Ann");
			await w.store((store, ctx) =>
				store.addToGroup({ group: kids, person: ann, source: { kind: "provider", name: "radius" } }, ctx),
			);
			await w.recordFrames();
			await w.probe("group", { g: kids });
			await w.shows(`[data-things-member="${ann}"]`);
			assert.ok(await w.gone(`[data-things-member-remove="${ann}"]`), "a provider's row stays: no Remove");
			// The picker is held only while the sheet is open.
			assert.ok(!(await w.holds()).some(({ contract }) => contract === "things.picker-list"));
			await w.page.browser.click("[data-things-add-member]");
			await w.shows(`[data-things-add-member-sheet] [data-things-pick="person/${kim}"]`);
			assert.ok(
				await w.page.browser.evaluate(
					`[...document.querySelectorAll("[data-things-add-member-sheet] [data-things-pick]")].every((row) => row.dataset.thingsPick.startsWith("person/"))`,
				),
				"no group offered",
			);
			await w.page.browser.type("[data-things-add-member-sheet] [data-things-picker-query]", "ki");
			await w.page.browser.wait(`document.querySelector('[data-things-pick="person/${tom}"]') === null`);
			await w.page.browser.click(`[data-things-pick="person/${kim}"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-add-member-sheet]") === null`);
			await w.shows(`[data-things-member="${kim}"]`);
			// Back closes a sheet first.
			await w.page.browser.click("[data-things-add-member]");
			await w.shows("[data-things-add-member-sheet]");
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-things-add-member-sheet]") === null`);
			await w.shows(`[data-things-group="${kids}"]`);
			// Remove takes Leo's own row; his provider's keeps him in.
			await w.page.browser.click(`[data-things-member-remove="${leo}"]`);
			await w.page.browser.wait(
				`!document.querySelector('[data-things-member="${leo}"]')?.textContent.includes("Added by hand")`,
			);
			await w.shows(`[data-things-member="${leo}"]`);
			assert.ok(await w.gone(`[data-things-member-remove="${leo}"]`));
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a member's name opens their person page through the view host", async () => {
		const w = await pageWorld({ role: "owner" });
		try {
			const { kids, leo } = await withKids(w);
			await w.probe("group", { g: kids });
			await w.page.browser.click(`[data-things-member-open="${leo}"]`);
			await w.page.browser.wait(`location.pathname.endsWith("/p/${leo}")`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

describe("a hidden group", { skip: BROWSER_SKIP }, () => {
	it("shows a Manage people holder its header and that they can't see its members", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			const { kids } = await withKids(w, w.pi);
			await w.hide({ kind: "party", party: { kind: "group", group: kids } });
			await w.probe("group", { g: kids });
			await w.shows(`[data-things-group="${kids}"] [data-things-group-mark="hidden"]`);
			await w.shows("[data-things-members-hidden]");
			assert.ok(await w.gone("[data-things-member]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
