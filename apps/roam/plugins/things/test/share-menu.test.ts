// A party's Role in its sheet (`share-rows.tsx`'s `PartySheet`, a `PickRow`; target §18, §20) in a browser on the real
// store, at both widths (an anchored dropdown): a rung changed here; a row
// from above changed by writing one here; Use inherited; Remove from here (the owner's row locked and Use inherited
// only with a row here: `share-menu.component.test.tsx`); for an owner reader Make owner and Remove as owner on a
// person's sheet, the row turning Owner (owners first) and back, live, and nothing held for it on their own row; for
// an owner reader Remove from this Pi last on a person's sheet, the person leaving the Pi. The
// Role's writes at a phone's width (the desktop's in a component test).
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { choose, holder, openParty, person, reads, rowOf, rows, sheetOf } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a party's Role in Share (${form})`, { skip: BROWSER_SKIP }, () => {
		// The desktop's run: `share-menu.component.test.tsx`.
		if (viewport.phone)
			it("changes a rung here, changes a row from above by writing one here, uses the inherited one again, removes from here", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
				try {
					const kim = await w.person("Kim");
					const leo = await w.person("Leo", w.pi);
					await w.probe("share");
					await holder(w);
					const kimKey = partyKey(person(kim));
					const leoKey = partyKey(person(leo));
					await reads(w, leoKey, "Editor · from Global");
					// A rung here.
					await choose(w, kimKey, "viewer");
					await reads(w, kimKey, "Viewer");
					assert.equal(await rows(w, person(kim)), "team viewer");
					// A row from above: Participant written here; the row is Team's own now.
					await choose(w, leoKey, "participant");
					await reads(w, leoKey, "Participant");
					assert.equal(await rows(w, person(leo)), "pi editor, team participant");
					// Use inherited: the row here goes, Editor from Pi again.
					await choose(w, leoKey, "inherit");
					await reads(w, leoKey, "Editor · from Global");
					assert.equal(await rows(w, person(leo)), "pi editor");
					// An Admin from above wins over a local Viewer. Picking Admin must still replace that Viewer.
					await w.role(person(leo), "viewer");
					await w.role(person(leo), "admin", { workspace: w.pi });
					await reads(w, leoKey, "Admin · from Global");
					assert.equal(await rows(w, person(leo)), "pi admin, team viewer");
					await choose(w, leoKey, "admin");
					await reads(w, leoKey, "Admin");
					assert.equal(await rows(w, person(leo)), "pi admin, team admin");
					// Remove from here: a None row; Kim leaves the list.
					await choose(w, kimKey, "remove");
					await w.page.browser.wait(`document.querySelector(${JSON.stringify(rowOf(w.team, kimKey))}) === null`);
					assert.equal(await rows(w, person(kim)), "team none");
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});

		it("offers an owner Make owner and Remove as owner on a person's sheet; the row turns Owner, first, live", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const kim = await w.person("Kim", w.team);
				const ann = await w.person("Ann", w.team);
				await w.probe("share");
				await holder(w);
				const kimKey = partyKey(person(kim));
				await reads(w, kimKey, "Editor");
				await openParty(w, kimKey);
				await press(w, `${sheetOf(kimKey)} [data-things-person-owner="make"]`);
				await w.shows(`[data-things-set-owner="make"]`);
				await press(w, "[data-things-confirm-go]");
				await reads(w, kimKey, "Owner · from Global");
				await w.shows(`${sheetOf(kimKey)} [data-things-person-owner="remove"]`);
				// Owners first: Kim's row before Ann's (by name she would come after).
				const order = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-share] [data-things-share-row]")].map((row) => row.dataset.thingsShareRow)`,
				);
				assert.ok(order.indexOf(kimKey) < order.indexOf(partyKey(person(ann))), "owners first");
				await press(w, `${sheetOf(kimKey)} [data-things-person-owner="remove"]`);
				await w.shows(`[data-things-set-owner="remove"]`);
				await press(w, "[data-things-confirm-go]");
				await reads(w, kimKey, "Editor");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers an owner Remove from this Pi on a person's sheet, after Remove from here; the person leaves the Pi", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const kim = await w.person("Kim", w.team);
				await w.probe("share");
				await holder(w);
				const kimKey = partyKey(person(kim));
				await reads(w, kimKey, "Editor");
				await openParty(w, kimKey);
				const remove = `${sheetOf(kimKey)} [data-things-person-remove="${kim}"]`;
				await w.shows(remove);
				// The acts in order: Make owner, Remove from here, Remove from this Pi last.
				const acts = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll(${JSON.stringify(`${sheetOf(kimKey)} [data-things-person-owner], ${sheetOf(kimKey)} [data-things-party-remove], ${remove}`)})].map((act) => act.textContent)`,
				);
				assert.deepEqual(acts, ["Make owner…", "Remove from here", "Remove from this Pi…"]);
				await press(w, remove);
				await w.shows(`[data-things-remove-person="${kim}"]`);
				await press(w, "[data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector(${JSON.stringify(rowOf(w.team, kimKey))}) === null`);
				// Gone from the Pi, not only from here: no role row left anywhere (Remove from here leaves a None row).
				assert.deepEqual(await w.store((store, ctx) => store.rolesOf(person(kim), ctx)), []);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("holds no All people for an owner's own row, where no owner act is offered", async () => {
			// Astra, ERNDL-1787 round 1: opening one's own row held the whole Pi's people for an act never offered.
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				await w.recordFrames();
				await w.probe("share");
				await holder(w);
				const allPeople = async () =>
					(await w.holds()).filter(({ contract }) => contract === "pi.things.all-people").length;
				await openParty(w, partyKey(w.party));
				assert.ok(await w.gone("[data-things-person-owner]"));
				assert.equal(await allPeople(), 0, "no All people held for an act never offered");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
