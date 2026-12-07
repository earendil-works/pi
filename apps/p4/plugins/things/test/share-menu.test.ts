// Share's role menu (`share.tsx`, `role-menu.tsx`; target §18) in a browser on the real store, at both widths (a
// popover on a desktop, a sheet on a phone; the same choices): a rung changed here; a row from above changed by
// writing one here; Use inherited; Remove from here; the owner's row locked and Use inherited offered only with a row
// here. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { choose, person, press, reads, rowOf, rows } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share's role menu (${form})`, { skip: BROWSER_SKIP }, () => {
		it("changes a rung here, changes a row from above by writing one here, uses the inherited one again, removes from here", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const kim = await w.person("Kim");
				const leo = await w.person("Leo", w.pi);
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				const kimKey = partyKey(person(kim));
				const leoKey = partyKey(person(leo));
				await w.shows(`${rowOf(w.team, leoKey)}[data-things-share-above]`);
				// A rung here.
				await choose(w, kimKey, "viewer");
				await reads(w, kimKey, "Viewer");
				assert.equal(await rows(w, person(kim)), "team viewer");
				// A row from above: Participant written here; the row is Team's own now.
				await choose(w, leoKey, "participant");
				await reads(w, leoKey, "Participant");
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(`${rowOf(w.team, leoKey)}[data-things-share-above]`)}) === null`,
				);
				assert.equal(await rows(w, person(leo)), "pi editor, team participant");
				// Use inherited: the row here goes, Editor from Pi again.
				await choose(w, leoKey, "inherit");
				await reads(w, leoKey, "Editor");
				assert.equal(await rows(w, person(leo)), "pi editor");
				// Remove from here: a None row; Kim leaves the list.
				await choose(w, kimKey, "remove");
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(rowOf(w.team, kimKey))}) === null`);
				assert.equal(await rows(w, person(kim)), "team none");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("locks the owner's row (Owner, no menu) and offers no Use inherited without a row here", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const owner = (await w.store((store, ctx) => store.machineOwner({}, ctx))).person;
				const leo = await w.person("Leo", w.pi);
				await w.probe("share");
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				const ownerKey = partyKey(person(owner));
				await w.shows(rowOf(w.team, ownerKey));
				assert.ok(await w.gone(`[data-things-role-menu="${ownerKey}"]`), "the owner's row has no menu");
				await w.shows(`${rowOf(w.team, ownerKey)} [data-things-share-owner]`);
				const leoKey = partyKey(person(leo));
				await press(w, `[data-things-role-menu="${leoKey}"]`);
				await w.shows(`[data-things-role-popup="${leoKey}"] [data-things-role-choice="remove"]`);
				assert.ok(await w.gone(`[data-things-role-popup="${leoKey}"] [data-things-role-choice="inherit"]`));
			} finally {
				await w.close();
			}
		});
	});
}
