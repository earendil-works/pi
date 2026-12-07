// Who is here (`who-is-here.tsx`), minimal until Share replaces it (ERNDL-1503 step 3), and the invite dialog
// (`invite-dialog.tsx`) in a browser, on the real store with the share list the World serves: every reader present sees
// the rows (`share-and-ticks.test.ts`), the owners' marked; a Share holder (Admin) gets Invite, whose dialog answers the
// link to copy, labelled with the inviter's optional note, made without one too, giving the rung chosen; a note typed at
// once after it opens is kept, at both widths. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { onEveryPage, pageWorld } from "./page-world.ts";

describe("Who is here", { skip: BROWSER_SKIP }, () => {
	it("gives an Admin Invite, whose link gives the rung chosen; an Editor no Invite", async () => {
		const w = await pageWorld({ as: "admin" });
		try {
			await w.probe("who");
			await w.shows("[data-things-who-is-here][data-things-held] [data-things-invite-open]");
			await w.page.browser.click("[data-things-invite-open]");
			await w.page.browser.settled("[data-sheet-frame]");
			await w.page.browser.click(`[data-things-invite-role="editor"]`);
			await w.page.browser.click("[data-things-invite-go]");
			await w.page.browser.wait(
				`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
			);
			// The link's secret is its fragment: redeemed, the newcomer is an Editor of Team.
			const url = (await w.page.browser.evaluate(
				`document.querySelector("[data-things-invite-url]").value`,
			)) as string;
			const role = await w.store(async (store, ctx) => {
				const redeemed = await store.redeemInvite({ link: url.slice(url.indexOf("#") + 1), name: "Kim" }, ctx);
				if (redeemed.kind !== "made") return redeemed.kind;
				const rows = (await store.roles.ofParty.page({ partyKey: `person/${redeemed.person}` as never }, 10, ctx))
					.items;
				return rows.map((row) => `${row.at === w.team ? "team" : row.at} ${row.role}`).join();
			});
			assert.equal(role, "team editor");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
		const editor = await pageWorld();
		try {
			await editor.probe("who");
			await editor.shows(
				`[data-things-who-is-here][data-things-held] [data-things-share-row="person/${editor.page.as.person}"]`,
			);
			assert.ok(await editor.gone("[data-things-invite-open]"));
		} finally {
			await editor.close();
		}
	});
});

describe("the Invite sheet as it opens", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		it(`keeps a note typed at once after it opens (${form})`, async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				await w.probe("who");
				await w.shows("[data-things-invite-open]");
				// The field takes the focus the moment it appears, as a tap while the sheet opens does: before the
				// frame's own focus move, which must leave it there.
				await w.page.browser.evaluate(`void new MutationObserver((_, observer) => {
					const field = document.querySelector("[data-things-invite-note]");
					if (field === null) return;
					field.focus();
					observer.disconnect();
				}).observe(document.body, { childList: true, subtree: true })`);
				await w.page.browser.click("[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.call("Input.insertText", { text: "Kim" });
				await w.page.browser.wait(`document.querySelector("[data-things-invite-note]").value === "Kim"`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});

describe("Who is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("who-is-here", async (w, role) => {
		const leo = `person/${await w.person("Leo")}`;
		await w.probe("who");
		// Every reader present sees every row (anyone with a role sees the people list), the owners' marked.
		await w.shows(`[data-things-who-is-here][data-things-held] [data-things-share-row="${leo}"]`);
		const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
		await w.shows(`[data-things-share-row="${owner}"] [data-things-share-owner]`);
		if (role !== "owner" && role !== "admin") {
			assert.ok(await w.gone("[data-things-invite-open]"));
			return;
		}
		await w.shows("[data-things-invite-open]");
		await w.page.browser.click("[data-things-invite-open]");
		// No note: the newcomer names themself.
		await w.page.browser.click("[data-things-invite-go]");
		await w.page.browser.wait(
			`document.querySelector("[data-things-invite-url]")?.value.includes("/_p4/sign-in/invite/#")`,
		);
	});
});
