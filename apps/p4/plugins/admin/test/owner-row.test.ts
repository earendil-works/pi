// Super Admin's owner row (ERNDL-1274): owners are no parties (their access is the owner route), so Pi's People fold
// lists an owner reading it as their own first row, marked Owner, with no actions; only in Pi's fold, never for a
// member.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { adminPage, gone, PAINTED, press, shows } from "./admin-page.ts";

/** Waits for Anna's row at the top of Pi's People, marked Owner, and checks it offers nothing. */
async function ownerFirst(page: OpenedPage, pi: string, anna: string): Promise<void> {
	const row = `[data-admin-people='${pi}'] > [data-admin-owner-row='${anna}']`;
	await shows(page, `${row}:first-child [data-admin-owner]`);
	assert.equal(await page.browser.text(`${row} [data-admin-owner]`), "Owner");
	assert.ok(await gone(page, `${row} [data-admin-more], ${row} button`), "the owner's row offers no actions");
}

/** A case whose wait a broken rule leaves hanging ends here (the mutation check runs without `--test-timeout`). */
const CASE_MS = 90_000;

describe("Super Admin's owner row", { skip: BROWSER_SKIP }, () => {
	it(
		"lists the owner first in Pi's People, marked Owner, and in no other fold (desktop)",
		{ timeout: CASE_MS },
		async () => {
			await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
				await page.open("/?app=admin.app");
				await press(page, `[data-admin-fold='people.${world.pi}']`);
				await ownerFirst(page, world.pi, world.person.anna);
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await press(page, `[data-admin-fold='people.${world.coding}']`);
				await shows(page, `[data-admin-people='${world.coding}'] [data-admin-party]`);
				assert.ok(await gone(page, `[data-admin-people='${world.coding}'] [data-admin-owner-row]`));
			});
		},
	);

	it("lists the owner first in Pi's People on Pi's level (phone)", { timeout: CASE_MS }, async () => {
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-fold='people.${world.pi}']`);
			await ownerFirst(page, world.pi, world.person.anna);
		});
	});

	it("lists no owner row for a member (desktop)", { timeout: CASE_MS }, async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=admin.app");
			await press(page, `[data-admin-toggle='${world.family}']`);
			await press(page, `[data-admin-fold='people.${world.family}']`);
			await shows(page, `[data-admin-people='${world.family}'] [data-admin-party]`);
			await page.browser.evaluate(PAINTED);
			assert.ok(await gone(page, "[data-admin-owner-row]"));
		});
	});
});
