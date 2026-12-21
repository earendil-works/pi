// Add access's ways on past the directory (`recipient-picker.tsx`, `add-people.tsx`, target §18) in a browser at both
// widths: Invite by link closes Add access and opens the invite sheet named by the search, its name field focused, as
// one step: Back lands on Share, never on Add access; New group opens Make group named by the search the same way.
// Over a workspace's Settings face (`AddPeopleDialog`: its own sheet closed first, the next opened once it ended).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type PageWorld, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { FACE, holder } from "./share-page.ts";

/** Opens Add access on Share's tab `tab` and types `query` into its search. */
async function search(w: PageWorld, tab: "people" | "groups", query: string): Promise<void> {
	await press(w, "[data-things-add-people]");
	await w.page.browser.settled("[data-things-add-people-sheet]");
	if (tab === "groups") await press(w, '[data-things-recipient-tab="groups"]');
	const field = `[data-things-picker="recipients"] [role="tabpanel"]:not([hidden]) [data-things-picker-query]`;
	await w.page.browser.type(field, query);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Add access's ways on (${form})`, { skip: BROWSER_SKIP }, () => {
		it("invites someone it doesn't find by link, named by the search; Back lands on Share", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				await w.probe("settings");
				await holder(w);
				const address = () => w.page.browser.evaluate<string>("location.pathname + location.search");
				const settings = await address();
				await search(w, "people", "Leo");
				await press(w, "[data-things-picker-invite]");
				await w.page.browser.settled("[data-things-invite]");
				assert.ok(await w.gone("[data-things-add-people-sheet]"), "Add access closed");
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Leo"`);
				await w.page.browser.wait(`document.activeElement?.matches("[data-things-invite-note]") === true`);
				await w.page.browser.back();
				await w.page.browser.wait(`document.querySelector("[data-things-invite]") === null`);
				assert.ok(await w.gone("[data-things-add-people-sheet]"), "Back never reopens Add access");
				await w.shows(`${FACE} [data-things-add-people]`);
				assert.equal(await address(), settings);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("makes a group it doesn't find, named by the search", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				await w.probe("settings");
				await holder(w);
				await search(w, "groups", "Design");
				await press(w, "[data-things-make-group-open]");
				await w.page.browser.settled("[data-things-make-group]");
				assert.ok(await w.gone("[data-things-add-people-sheet]"), "Add access closed");
				assert.match(await w.page.browser.text("[data-things-make-group]"), /Design/);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
