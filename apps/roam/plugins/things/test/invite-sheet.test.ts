// The invite sheet on rows (`invite-dialog.tsx`, target §10, §18) and Share's open links as rows (`link-rows.tsx`) in
// a browser at a phone's width, on the real store: the link made as chosen (Admin for three uses, an hour, into a
// group), said to work only on this device (the page on loopback, the Pi with no public address), shown again from its
// row's sheet (Show link) and redeemed; the open links' rows and their sheets with the people who came through each,
// Revoke removing them too or leaving them as stored. At both widths: a name typed at once as the sheet opens is kept
// (the focus). In a component test (`invite-sheet.component.test.tsx`): the desktop's run of each, the sheet's defaults
// and the calls it makes. A session's agents' machines: `invite-machines.test.ts`; every look and reader:
// `invite-every-page.test.ts`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, type PageWorld, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { holder, makeLink, openInvite, pick } from "./share-page.ts";

/** Chooses group `key` (`""`: none) in the invite sheet's group sheet. */
async function choose(w: PageWorld, key: string): Promise<void> {
	await press(w, "[data-things-invite-group]");
	const choices = `[data-things-pick-sheet="group"]`;
	await press(w, `${choices} [data-things-pick="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(choices)}) === null`);
}

/** Opens open link `invite`'s sheet from its row and answers the sheet's words. */
async function linkSheet(w: PageWorld, invite: string): Promise<string> {
	await press(w, `[data-things-link="${invite}"]`);
	await w.page.browser.settled(`[data-things-link-sheet="${invite}"]`);
	return w.page.browser.text(`[data-things-link-sheet="${invite}"]`);
}

describe("the invite sheet (phone)", { skip: BROWSER_SKIP }, () => {
	const viewport = PHONE;
	it("makes the link as chosen: Admin for three uses, valid an hour, into a group; shows it again", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
		try {
			const crew = await w.store((store, ctx) => store.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, ctx));
			await w.probe("share");
			await holder(w);
			await openInvite(w);
			await w.page.browser.type("[data-things-invite-note]", "for Kim");
			await pick(w, "[data-things-invite-role]", "admin");
			await press(w, '[data-things-invite-options="folded"]');
			await pick(w, "[data-things-invite-uses]", "one");
			assert.ok(await w.gone("[data-things-invite-admin-many]"), "one use: no warning");
			await pick(w, "[data-things-invite-uses]", "count");
			await w.shows("[data-things-invite-admin-many]");
			// Make waits for a number typed.
			await w.shows("[data-things-invite-go][disabled]");
			await w.page.browser.type("[data-things-invite-count]", "3");
			await pick(w, "[data-things-invite-valid]", "hour");
			await choose(w, crew);
			await w.shows(`[data-things-invite-group="${crew}"]`);
			const secret = await makeLink(w);
			await w.shows("[data-things-invite-for]");
			// The page on the test server's loopback address, and no plugin naming a public address: a local link.
			await w.shows("[data-things-invite-local]");
			assert.equal(
				await w.page.browser.evaluate<string>(`document.querySelector("[data-things-invite-for]").textContent`),
				"The invite link (for Kim)",
			);
			// The link's QR code, always shown beside it.
			await w.shows("[data-things-qr] path");
			// The open links under Share show it as made (the sheet closed first): its row, then its sheet.
			await press(w, "[data-sheet-frame] [data-sheet-close]");
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await w.shows("[data-things-link]");
			const invite = await w.page.browser.evaluate<string>(
				`document.querySelector("[data-things-link]").getAttribute("data-things-link")`,
			);
			const row = await w.page.browser.text(`[data-things-link="${invite}"]`);
			assert.match(row, /^for Kim/);
			// Its expiry by its date and time, not a count from now that goes stale.
			assert.match(row, /Admin · 0 of 3 · expires /);
			const facts = await linkSheet(w, invite);
			assert.match(facts, /Points to\s*this place/);
			assert.match(facts, /Their role\s*Admin/);
			assert.match(facts, /Uses\s*0 of 3/);
			assert.match(facts, /Joins group\s*Crew/);
			// Show link: the same link again, from the store.
			await press(w, `[data-things-link-show="${invite}"]`);
			await w.shows(`[data-things-link-url="${invite}"]`);
			const again = await w.page.browser.evaluate<string>(
				`document.querySelector('[data-things-link-url="${invite}"] [data-things-invite-url]').value`,
			);
			assert.equal(again.slice(again.indexOf("#") + 1), secret);
			const kim = await w.store(async (store, ctx) => {
				const redeemed = await store.redeemInvite({ link: secret, name: "Kim" }, ctx);
				return redeemed.kind === "made" ? redeemed.person : undefined;
			});
			assert.ok(kim !== undefined);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("lists the open links with the people who came through each; Revoke removing them too, then leaving them", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
		try {
			const anna = w.page.as.person;
			const made = (note: string) =>
				w.store(async (store, ctx) =>
					store.createInvite(
						{
							workspace: w.team,
							role: "viewer",
							uses: "unlimited",
							note,
							by: { kind: "person", person: anna },
						},
						ctx,
					),
				);
			const first = await made("for the crew");
			const second = await made("for Leo");
			const came = (link: string, name: string) =>
				w.store(async (store, ctx) => {
					const redeemed = await store.redeemInvite({ link, name }, ctx);
					if (redeemed.kind !== "made") throw new Error(redeemed.kind);
					return redeemed.person as PersonId;
				});
			const ben = await came(first.link, "Ben");
			const leo = await came(second.link, "Leo");
			await w.probe("share");
			await holder(w);
			const link = (invite: string) => `[data-things-link="${invite}"]`;
			await w.shows(link(second.invite));
			assert.match(await w.page.browser.text(link(first.invite)), /^for the crew/);
			const facts = await linkSheet(w, first.invite);
			assert.match(facts, /Points to\s*this place/);
			assert.match(facts, /Their role\s*Viewer/);
			assert.match(facts, /Uses\s*1 of unlimited/);
			assert.match(facts, /Made by\s*Anna/);
			await w.shows(`[data-things-link-sheet="${first.invite}"] [data-things-link-person="${ben}"]`);
			// Revoke removing its people (ticked to begin with): Ben, whom nothing else names, leaves the Pi too.
			const benRow = `[data-things-share-row="${partyKey({ kind: "person", person: ben })}"]`;
			await w.shows(benRow);
			await press(w, `[data-things-link-revoke="${first.invite}"]`);
			await w.shows(`[data-things-revoke="${first.invite}"] [data-things-revoke-people="1"][data-checked]`);
			await w.shows(`[data-things-revoke="${first.invite}"] [data-things-revoke-goes="1"]`);
			await press(w, `[data-things-revoke="${first.invite}"] [data-things-confirm-go]`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(first.invite))}) === null`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(benRow)}) === null`);
			await w.page.browser.wait(`document.querySelector("[data-things-link-sheet]") === null`);
			// Revoke leaving its people: Leo keeps his row.
			const leoRow = `[data-things-share-row="${partyKey({ kind: "person", person: leo })}"]`;
			await linkSheet(w, second.invite);
			await press(w, `[data-things-link-revoke="${second.invite}"]`);
			await press(w, `[data-things-revoke="${second.invite}"] [data-things-revoke-people="1"]`);
			await w.shows(`[data-things-revoke-people="1"]:not([data-checked])`);
			await press(w, `[data-things-revoke="${second.invite}"] [data-things-confirm-go]`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(link(second.invite))}) === null`);
			await w.page.browser.wait(`document.querySelector("[data-things-link-sheet]") === null`);
			await w.shows(leoRow);
			assert.ok(await w.gone("[data-things-links]"), "no open link left");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`the invite sheet (${form})`, { skip: BROWSER_SKIP }, () => {
		it("keeps a name typed at once after it opens", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				await w.probe("share");
				await holder(w);
				// The field takes the focus the moment it appears, as a tap while the sheet opens does: before the
				// frame's own focus move, which must leave it there.
				await w.page.browser.evaluate(`void new MutationObserver((_, observer) => {
					const field = document.querySelector("[data-things-invite-note]");
					if (field === null) return;
					field.focus();
					observer.disconnect();
				}).observe(document.body, { childList: true, subtree: true })`);
				await openInvite(w);
				await w.page.browser.call("Input.insertText", { text: "Kim" });
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Kim"`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
