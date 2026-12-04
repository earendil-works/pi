// Super Admin's owner rows (ERNDL-1524): every People fold lists the owners from the people list, each a person's row
// marked Owner, from Pi (no from line in Pi's own fold), opening their tab and offering no actions; for the owner reading
// it and for a member alike, in Pi's fold and below it.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, gone, press, shows } from "./admin-page.ts";

/** Waits for the owner Anna's row in `workspace`'s People, marked Owner, and checks it offers no actions. */
async function ownerRow(page: OpenedPage, workspace: string, anna: string): Promise<string> {
	const row = `[data-admin-people='${workspace}'] > :has(> [data-admin-party='person/${anna}'])`;
	await shows(page, `${row} [data-admin-owner]`);
	assert.equal(await page.browser.text(`${row} [data-admin-owner]`), "Owner");
	assert.ok(await gone(page, `${row} [data-admin-more]`), "the owner's row offers no actions");
	return row;
}

/** A case whose wait a broken rule leaves hanging ends here (the mutation check runs without `--test-timeout`). */
const CASE_MS = 90_000;

describe("Super Admin's owner rows", { skip: BROWSER_SKIP }, () => {
	it(
		"lists the owner in Pi's People and below it, marked Owner, from Pi (desktop)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				await page.open("/?app=admin.app");
				await press(page, `[data-admin-fold='people.${world.pi}']`);
				const inPi = await ownerRow(page, world.pi, world.person.anna);
				assert.ok(await gone(page, `${inPi} [data-things-from]`), "in Pi's own fold: no from line");
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await press(page, `[data-admin-fold='people.${world.coding}']`);
				const below = await ownerRow(page, world.coding, world.person.anna);
				await shows(page, `${below} [data-things-from='above']`);
			});
		},
	);

	it("lists the owner in Pi's People on Pi's level (phone)", { timeout: CASE_MS }, async () => {
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-fold='people.${world.pi}']`);
			await ownerRow(page, world.pi, world.person.anna);
		});
	});

	it("lists the owner for a member too, and opens the owner's tab (desktop)", { timeout: CASE_MS }, async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-toggle='${world.family}']`);
			await press(page, `[data-admin-fold='people.${world.family}']`);
			await ownerRow(page, world.family, world.person.anna);
			await press(page, `[data-admin-people='${world.family}'] [data-admin-party='person/${world.person.anna}']`);
			await shows(page, `[data-things-person='${world.person.anna}'] [data-things-person-mark='owner']`);
		});
	});
});
