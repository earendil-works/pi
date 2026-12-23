// The group page (`group-view.tsx`, the view `pi.things.group`) in a browser, hosted as a host's tab shows it (the
// components probe's `group`, by the view order), on the real store, `Locate` and `Group`: Kids (owners manage it,
// with a row at Team) with Leo in it shows its members, one row per person with every source, to the owner (with Add
// member and Remove) and to anyone else present in Team, a guest too (no changes), one run each; its hold naming its
// members with no follow of its own: `group-view.component.test.tsx`. Adding and removing members, the sheet's picks, a phone's targets
// and the page's cost: `group-members.test.ts` (a file of its own, within the mutation check's limit per file).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/pi-roam/v1/testing";
import { EVERY_ROLE, onPages } from "../../../test/page-tools.ts";
import { closeSheet, memberSheet, withKids } from "./group-page.ts";

describe("a group's page on every page", { skip: BROWSER_SKIP }, () => {
	onPages("group-page", EVERY_ROLE, async (w, role) => {
		const { kids, leo } = await withKids(w);
		// Every reader present where Kids is sees it, a guest (a Viewer by invite) too: anyone with a role there sees
		// the people list.
		await w.probe("group", { g: kids });
		await w.page.browser.wait(
			`document.querySelector("[data-things-group] [data-things-name]")?.textContent === "Kids"`,
		);
		await w.shows(`[data-things-group-manager]`);
		// One row for Leo, with both his sources.
		await w.page.browser.wait(
			`document.querySelector('[data-things-member="${leo}"]')?.textContent.includes("Added by hand · From radius")`,
		);
		assert.equal(await w.page.browser.evaluate(`document.querySelectorAll("[data-things-member]").length`), 1);
		assert.equal(
			await w.gone("[data-things-add-member]"),
			role !== "owner",
			"Add member only for the group's manager",
		);
		// His sheet: Remove from the group for the owner only.
		await memberSheet(w, leo);
		assert.equal(await w.gone(`[data-things-member-remove="${leo}"]`), role !== "owner");
		await closeSheet(w);
	});
});
