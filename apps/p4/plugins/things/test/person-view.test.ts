// The person page (`person-view.tsx`, the view `things.person`) in a browser, hosted as a host's tab shows it (the
// components probe's `person`, by the view order), on the real store and the World's `Locate`: anyone who sees a person
// in Team's people sees their name and where they come from; the person themself and the owners see their details
// (`PersonDetails`); a guest, who sees no other members, gets "Not available" naming nothing; on their own page the
// person gets "You", Rename (the header follows by key) and the way to `/me`; a hidden person shows "Hidden here" to a
// Manage people holder only; the page holds `Person` only for the person themself or an owner. At both widths, light and
// dark. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP } from "@earendil-works/p4/v1/testing";
import { onEveryPage, pageWorld } from "./page-world.ts";

describe("a person's page on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("person-page", async (w, role) => {
		const leo = await w.person("Leo");
		await w.recordFrames();
		await w.probe("person", { p: leo });
		if (role === "guest") {
			await w.shows("[data-things-not-available]");
			assert.equal(await w.page.browser.evaluate(`document.body.textContent.includes("Leo")`), false);
			return;
		}
		await w.page.browser.wait(`document.querySelector("[data-things-person] h1")?.textContent === "Leo"`);
		if (role === "owner") await w.shows(`[data-things-person-details="${leo}"] [data-things-person-groups]`);
		else {
			assert.ok(await w.gone("[data-things-person-details]"));
			// A member is neither Leo nor an owner: no `Person` hold sent.
			assert.ok(!(await w.holds()).some(({ contract }) => contract === "things.person"));
		}
		// Only Leo renames Leo.
		assert.ok(await w.gone("[data-things-person-rename-input]"));
		assert.ok(await w.gone("[data-things-person-account]"));
	});
});

describe("a person's own page", { skip: BROWSER_SKIP }, () => {
	it("shows You, Rename (the header follows by key) and the way to their sign-ins", async () => {
		const w = await pageWorld();
		try {
			const me = w.page.as.id;
			await w.probe("person", { p: me });
			await w.shows(`[data-things-person="${me}"] [data-things-person-mark="you"]`);
			await w.shows("[data-things-person-account]");
			await w.page.browser.type("[data-things-person-rename-input]", " Maria");
			await w.page.browser.click("[data-things-person-rename]");
			await w.page.browser.wait(
				`document.querySelector("[data-things-person] h1")?.textContent.startsWith("Anna Maria")`,
			);
			const name = await w.store(
				async (store, ctx) => (await store.persons.one.page({ person: me }, 1, ctx)).items[0]?.name,
			);
			assert.equal(name, "Anna Maria");
			await w.page.browser.click("[data-things-person-account]");
			await w.page.browser.wait(`location.pathname === "/me"`);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("marks a hidden person for a Manage people holder; from above named", async () => {
		const w = await pageWorld({ ticks: ["managePeople"] });
		try {
			const leo = await w.person("Leo", w.pi);
			await w.hide({ kind: "party", party: { kind: "person", person: leo } });
			await w.probe("person", { p: leo });
			await w.shows(`[data-things-person="${leo}"] [data-things-person-mark="hidden"]`);
			await w.shows(`[data-things-person="${leo}"] [data-things-from="above"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
