// The reader's account rows (`account-rows.tsx`) in a page (`things-page.tsx`: the things probe's
// `settings` and `person`): Pi's Settings face opens with them under You (Profile with the reader's name,
// Preferences, Open Pi as an app, as the test's browser is a computer's, Sign in another device and Sign-ins), each a link to the person's own modal route at that section over the face; a place below
// Pi has none; the reader's own page shows them under Account; and in Share the reader's own party sheet leads to their account where
// another person's leads to that person's page.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { defineFacet, partyKey } from "@earendil-works/pi-roam/v1";
import { MeAddress } from "@earendil-works/pi-roam/v1/web/chrome";
import { sheetOf } from "./share-selectors.ts";
import { absent, gone, present, thingsPage } from "./things-page.tsx";

/** What the running chrome says of its settings' addresses, without the chrome. */
const chromeAddress = defineFacet((host) => {
	host.serve(MeAddress, { compose: () => ({ format: (at) => [at.kind === "section" ? at.name : at.kind] }) });
});

/**
 * The probe `probe` at Pi or at Team for Anna, an Admin of Pi (Share there and in Team), and Kim an Editor of Pi: both
 * in Pi's Share and, from Pi, in Team's.
 */
const opened = (probe: "settings" | "person", at: "pi" | "team") =>
	thingsPage(
		{ as: "outsider", facets: [{ name: "chrome-address", facet: chromeAddress }] },
		async ({ pi, team, person, someone, role }) => {
			await role(pi, "admin");
			const kim = await someone("Kim");
			await role(pi, "editor", { person: kim });
			return { probe, w: at === "pi" ? pi : team, params: { p: person }, kim };
		},
	);

/** The address the link `selector` finds goes to. */
async function hrefOf(selector: string): Promise<string> {
	const row = await present(selector);
	const link = row.closest("a") ?? row.querySelector("a");
	assert.ok(link !== null, `${selector} is a link`);
	return decodeURIComponent(link.getAttribute("href") ?? "");
}

/** The sections of the person's own modal route the rows lead to, in their order. */
const SECTIONS = ["profile", "preferences", "pi-this-device", "another-device", "sign-ins"];

describe("the reader's account rows", () => {
	it("open Pi's Settings face under You, each a link to the person's own modal route at its section", async () => {
		await opened("settings", "pi");
		const profile = await present('[data-things-account] [data-things-account-row="profile"]');
		assert.match(profile.textContent ?? "", /Anna/);
		const rows = document.querySelectorAll<HTMLElement>("[data-things-account] [data-things-account-row]");
		assert.deepEqual(
			[...rows].map((row) => row.dataset.thingsAccountRow),
			SECTIONS,
		);
		assert.match(rows[2]?.textContent ?? "", /Open Pi as an app/);
		for (const section of SECTIONS)
			assert.match(
				await hrefOf(`[data-things-account-row="${section}"]`),
				new RegExp(`modal=pi\\.chrome\\.me/${section}$`),
			);
	});

	it("show on no place below Pi", async () => {
		await opened("settings", "team");
		await present("[data-things-workspace-settings] [data-things-head]");
		assert.ok(absent("[data-things-account]"), "no account rows");
	});

	it("show on the reader's own page under Account", async () => {
		await opened("person", "team");
		assert.match(await hrefOf('[data-things-account-row="sign-ins"]'), /modal=pi\.chrome\.me\/sign-ins$/);
	});

	it("are where the reader's own party sheet leads; another person's leads to their page", async () => {
		const { page, kim } = await opened("settings", "pi");
		const anna = partyKey({ kind: "person", person: page.person });
		const kims = partyKey({ kind: "person", person: kim });
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${anna}"]`));
		await present(sheetOf(anna));
		const own = await present(`[data-things-party-open="${anna}"]`);
		assert.match(own.textContent ?? "", /Your account/);
		assert.match(await hrefOf(`[data-things-party-open="${anna}"]`), /modal=pi\.chrome\.me\/profile$/);
		await page.user.keyboard("{Escape}");
		await gone(sheetOf(anna));
		await page.user.click(await present(`[data-things-share] [data-things-share-row="${kims}"]`));
		const other = await present(`[data-things-party-open="${kims}"]`);
		assert.match(other.textContent ?? "", /Kim/);
		assert.doesNotMatch(await hrefOf(`[data-things-party-open="${kims}"]`), /modal=/);
	});
});
