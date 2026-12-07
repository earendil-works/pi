// Share (`share.tsx`, `role-menu.tsx`, `share-why.tsx`, `add-people.tsx`, `private-switch.tsx`; target §11, §14, §18)
// in a browser on the real store with the `ShareList` the World serves, at both widths (the role menu a popover on a
// desktop, a sheet on a phone; the same choices): a rung changed here; a row from above changed by writing one here;
// Use inherited; Remove from here; Why? for each kind of setter; the owner's row locked; Add people (a person, a group,
// a session's agents); a role on one thing; Private's preview and switch; a refusal in words; a reader without Share
// reads the list with no control. Every list is the live one: each step waits for the page to show what the store
// then holds. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Party, PersonId, ThingOrWorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { type PageWorld, pageWorld } from "./page-world.ts";

/** `party`'s role rows, each as `<where> <role>` (`team`, `pi`, `thing`, else the id). */
async function rows(w: PageWorld, party: Party, names: Readonly<Record<string, string>> = {}): Promise<string> {
	return w.store(async (store, ctx) => {
		const all = (await store.roles.ofParty.page({ partyKey: partyKey(party) }, 50, ctx)).items;
		const label = (at: ThingOrWorkspaceId) => (at === w.team ? "team" : at === w.pi ? "pi" : (names[at] ?? at));
		return all
			.map((row) => `${label(row.at)} ${row.role}`)
			.sort()
			.join(", ");
	});
}

/** A person's party. */
const person = (id: PersonId) => ({ kind: "person", person: id }) as const;

/** The selector of party `key`'s row in the Share of `target`. */
const rowOf = (target: string, key: string) => `[data-things-share="${target}"] [data-things-share-row="${key}"]`;

/** Picks `choice` from `key`'s role menu (a popover on a desktop, a sheet on a phone: the same hooks). */
async function choose(w: PageWorld, key: string, choice: string): Promise<void> {
	await w.page.browser.click(`[data-things-role-menu="${key}"]`);
	await w.page.browser.click(`[data-things-role-popup="${key}"] [data-things-role-choice="${choice}"]`);
	// The menu (or the phone's sheet, with its history step back) gone before anything else is clicked.
	await w.page.browser.wait(`document.querySelector(${JSON.stringify(`[data-things-role-popup="${key}"]`)}) === null`);
	await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
}

/** Waits until `key`'s role menu (or its words) reads `text`. */
async function reads(w: PageWorld, key: string, text: string): Promise<void> {
	await w.page.browser.wait(
		`document.querySelector(${JSON.stringify(`[data-things-role-menu="${key}"]`)})?.textContent === ${JSON.stringify(text)}`,
	);
}

/** Whether the page is no wider than the viewport (nothing makes a phone zoom out or scroll sideways). */
function fits(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate<boolean>("document.documentElement.scrollWidth <= window.visualViewport.width");
}

/** Why? of `key`'s row: pressed, its line's words. */
async function why(w: PageWorld, key: string): Promise<string> {
	await w.page.browser.click(`[data-things-why="${key}"]`);
	const line = JSON.stringify(`[data-things-why-line="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${line}) !== null`);
	const words = await w.page.browser.evaluate<string>(`document.querySelector(${line}).textContent`);
	// Closed again, so the rows below it are where they were for the next click.
	await w.page.browser.click(`[data-things-why="${key}"]`);
	await w.page.browser.wait(`document.querySelector(${line}) === null`);
	return words;
}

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
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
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
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				const ownerKey = partyKey(person(owner));
				await w.shows(`${rowOf(w.team, ownerKey)} [data-things-share-owner]`);
				assert.ok(await w.gone(`[data-things-role-menu="${ownerKey}"]`), "the owner's row has no menu");
				const leoKey = partyKey(person(leo));
				await w.page.browser.click(`[data-things-role-menu="${leoKey}"]`);
				await w.shows(`[data-things-role-popup="${leoKey}"] [data-things-role-choice="remove"]`);
				assert.ok(await w.gone(`[data-things-role-popup="${leoKey}"] [data-things-role-choice="inherit"]`));
			} finally {
				await w.close();
			}
		});

		it("says why: who set the deciding row, the system, a plugin, an invite link and its maker", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const owner = (await w.store((store, ctx) => store.machineOwner({}, ctx))).person;
				const kim = await w.person("Kim");
				const anna = w.page.as.person;
				// A link Anna made, redeemed by Ben.
				const ben = await w.store(async (store, ctx) => {
					const { link } = await store.createInvite({ workspace: w.team, role: "viewer", by: person(anna) }, ctx);
					const redeemed = await store.redeemInvite({ link, name: "Ben" }, ctx);
					if (redeemed.kind !== "made") throw new Error(redeemed.kind);
					return redeemed.person;
				});
				// A workspace Kim made: her maker's row there.
				const lab = await w.store((store, ctx) =>
					store.makeWorkspace(
						{ kind: ids.kind("p4.things.plain"), workspace: w.team, name: "Lab", input: {}, by: person(kim) },
						ctx,
					),
				);
				await w.probe("share");
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				const kimKey = partyKey(person(kim));
				// Kim's row: set by the test's plugin; then by Anna on this page.
				assert.equal(await why(w, kimKey), "Editor, set here by the plugin test.maker");
				await choose(w, kimKey, "participant");
				await reads(w, kimKey, "Participant");
				assert.equal(await why(w, kimKey), "Participant, set here by Anna");
				assert.equal(await why(w, partyKey(person(owner))), "Admin, set at Pi by the system, as the owner");
				assert.equal(await why(w, partyKey(person(ben))), "Viewer, set here through an invite link from Anna");
				await w.probe("share", { w: lab });
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				assert.equal(await why(w, kimKey), "Admin, set here by the system, as its maker");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("adds a person, a group and a session's agents with the rung picked; a role on one thing", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				const crew = await w.group("Crew", w.pi);
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.probe("share");
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				const add = async (among: "people" | "agents", key: string, rung: string) => {
					await w.page.browser.click("[data-things-add-people]");
					await w.page.browser.settled("[data-sheet-frame]");
					await w.page.browser.click(`[data-things-add-among="${among}"]`);
					await w.page.browser.click(`[data-things-pick="${key}"]`);
					// The rung's row appears under the pick: the sheet grows, then settles.
					await w.page.browser.settled("[data-things-add-picked]");
					await w.page.browser.click(`[data-things-add-role="${rung}"]`);
					await w.page.browser.click("[data-things-add-go]");
					await w.page.browser.wait(`document.querySelector("[data-things-add-people-sheet]") === null`);
				};
				await add("people", partyKey(person(kim)), "viewer");
				await reads(w, partyKey(person(kim)), "Viewer");
				assert.equal(await rows(w, person(kim)), "pi editor, team viewer");
				const crewParty: Party = { kind: "group", group: crew };
				await add("people", partyKey(crewParty), "admin");
				await reads(w, partyKey(crewParty), "Admin");
				const agents: Party = { kind: "agent", session: ids.session(chat) };
				await add("agents", partyKey(agents), "participant");
				await reads(w, partyKey(agents), "Participant");
				// Their own Editor row in their session, the one added here.
				assert.equal(await rows(w, agents, { [chat]: "chat" }), "chat editor, team participant");
				// One thing: Leo made an Admin of the board alone.
				const board = await w.thing("Board");
				const leo = await w.person("Leo", w.pi);
				await w.probe("share-thing", { t: board });
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await add("people", partyKey(person(leo)), "admin");
				await reads(w, partyKey(person(leo)), "Admin");
				assert.equal(await rows(w, person(leo), { [board]: "board" }), "board admin, pi editor");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("shows who stops coming in before going Private, then writes it", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const leo = await w.person("Leo", w.pi);
				const max = await w.person("Max", w.pi);
				await w.role(person(max), "admin", { workspace: w.pi });
				await w.probe("share");
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.page.browser.click("[data-things-private]");
				await w.shows("[data-things-private-confirm]");
				assert.ok(await fits(w), "the confirm over Share fits the viewport");
				const leaving = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-private-leaving]")].map((e) => e.getAttribute("data-things-private-leaving"))`,
				);
				// Leo's row is from above and not Admin; Max's passes (Admin), Kim's and Anna's are here.
				assert.deepEqual(leaving, [partyKey(person(leo))]);
				await w.page.browser.click("[data-things-private-go]");
				await w.page.browser.wait(`document.querySelector("[data-things-private-confirm]") === null`);
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(rowOf(w.team, partyKey(person(leo))))}) === null`,
				);
				assert.equal(
					await w.store(
						async (store, ctx) =>
							(await store.workspaces.one.page({ workspace: w.team }, 1, ctx)).items[0]?.private,
					),
					true,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("words a refusal: a party picked while offered, no longer offered when added", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const kim = await w.person("Kim");
				await w.probe("share");
				// The list and the Share holder's controls drawn (the rows move down as the head comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				// Kim picked while offered, then no longer anywhere the picker reads (no row left).
				await w.page.browser.click("[data-things-add-people]");
				await w.page.browser.click(`[data-things-pick="${partyKey(person(kim))}"]`);
				await w.role(person(kim), undefined);
				// The picker drops her first (the rows above Add move, the phone's drawer with them): then Add.
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(`[data-things-pick="${partyKey(person(kim))}"]`)}) === null`,
				);
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.click("[data-things-add-go]");
				await w.shows("[data-things-add-people-sheet] [data-things-error]");
				assert.ok(await fits(w), "the sheet over Share fits the viewport");
				assert.equal(await rows(w, person(kim)), "");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}

describe("Share for a reader without Share", { skip: BROWSER_SKIP }, () => {
	it("lists every party with its role and why, with no menu, Add people, invite or Private", async () => {
		const w = await pageWorld();
		try {
			const leo = await w.person("Leo", w.pi);
			await w.probe("share");
			const key = partyKey(person(leo));
			await w.shows(`${rowOf(w.team, key)} [data-things-share-role="${key}"]`);
			assert.equal(await why(w, key), "Editor, set at Pi by the plugin test.maker");
			for (const control of [
				"[data-things-role-menu]",
				"[data-things-add-people]",
				"[data-things-invite-open]",
				"[data-things-private]",
				"[data-things-links]",
			])
				assert.ok(await w.gone(control), control);
		} finally {
			await w.close();
		}
	});
});

// The base's sheets are one history entry (target §21): Back closes every open sheet at once; a sheet's own close
// button closes it alone (Q4 of the step's plan: no Back step per sheet).
describe("Back on a phone with Share's sheets", { skip: BROWSER_SKIP }, () => {
	it("closes the role sheet alone over the Settings view, and the role sheet with its dialog over a dialog", async () => {
		const w = await pageWorld({ as: "admin", viewport: PHONE });
		try {
			const kim = await w.person("Kim");
			const key = partyKey(person(kim));
			const address = () => w.page.browser.evaluate<string>("location.pathname + location.search");
			// The Settings view (no dialog): its Share section opened, then the role sheet; Back closes the sheet only.
			await w.probe("settings");
			await w.page.browser.click(`[data-things-section-toggle="share"]`);
			await w.shows("[data-things-share-ready] [data-things-add-people]");
			const settings = await address();
			await w.page.browser.click(`[data-things-role-menu="${key}"]`);
			await w.shows(`[data-things-role-popup="${key}"]`);
			// A phone's menu is a sheet: the full-screen drawer.
			await w.shows(`[data-sheet-frame="drawer"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			assert.equal(await address(), settings);
			await w.shows(`[data-things-role-menu="${key}"]`);
			// A dialog (Share in ManageDialog) with the role sheet over it: the sheet's own close leaves the dialog.
			await w.probe("manage-share");
			await w.shows("[data-things-share-ready] [data-things-add-people]");
			await w.page.browser.click(`[data-things-role-menu="${key}"]`);
			const roleSheet = `[data-sheet-frame]:has([data-things-role-popup="${key}"])`;
			await w.page.browser.settled(roleSheet);
			await w.page.browser.click(`${roleSheet} [data-sheet-close]`);
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(roleSheet)}) === null`);
			await w.shows("[data-things-manage='share']");
			// Opened again, Back closes the role sheet and the dialog together (one entry), the page staying.
			await w.page.browser.click(`[data-things-role-menu="${key}"]`);
			await w.page.browser.settled(roleSheet);
			const dialog = await address();
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await w.shows("[data-closed]");
			assert.equal(await address(), dialog);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
