// Share (`share.tsx`, `share-why.tsx`, `add-people.tsx`, `private-switch.tsx`; target §11, §14, §18) in a browser on
// the real store with the `ShareList` the World serves, at both widths: Why? for each kind of setter; Add people (a
// person, a group, a session's agents); a role on one thing; Private's preview and switch; a refusal in words; a reader
// without Share reads the list with no control. Every list is the live one: each step waits for the page to show what
// the store then holds. The role menu: `share-menu.test.ts`; Back: `share-back.test.ts`. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Party } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { choose, fits, person, press, reads, rowOf, rows, why } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share (${form})`, { skip: BROWSER_SKIP }, () => {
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
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				const kimKey = partyKey(person(kim));
				// Kim's row: set by the test's plugin; then by Anna on this page.
				assert.equal(await why(w, kimKey), "Editor, set here by the plugin test.maker");
				await choose(w, kimKey, "participant");
				await reads(w, kimKey, "Participant");
				assert.equal(await why(w, kimKey), "Participant, set here by Anna");
				assert.equal(await why(w, partyKey(person(owner))), "Admin, set at Pi by the system, as the owner");
				assert.equal(await why(w, partyKey(person(ben))), "Viewer, set here through an invite link from Anna");
				await w.probe("share", { w: lab });
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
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
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				const add = async (among: "people" | "agents", key: string, rung: string) => {
					await press(w, "[data-things-add-people]");
					await w.page.browser.settled("[data-sheet-frame]");
					await press(w, `[data-things-add-among="${among}"]`);
					await press(w, `[data-things-pick="${key}"]`);
					// The rung's row appears under the pick: the sheet grows, then settles.
					await w.page.browser.settled("[data-things-add-picked]");
					await press(w, `[data-things-add-role="${rung}"]`);
					await press(w, "[data-things-add-go]");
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
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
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
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await press(w, "[data-things-private]");
				await w.shows("[data-things-private-confirm]");
				assert.ok(await fits(w), "the confirm over Share fits the viewport");
				const leaving = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-private-leaving]")].map((e) => e.getAttribute("data-things-private-leaving"))`,
				);
				// Leo's row is from above and not Admin; Max's passes (Admin), Kim's and Anna's are here.
				assert.deepEqual(leaving, [partyKey(person(leo))]);
				await press(w, "[data-things-private-go]");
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
				// The list, the Share holder's controls and the links drawn (each moves the rows as it comes).
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				// Kim picked while offered, then no longer anywhere the picker reads (no row left).
				await press(w, "[data-things-add-people]");
				await press(w, `[data-things-pick="${partyKey(person(kim))}"]`);
				await w.role(person(kim), undefined);
				// The picker drops her first (the rows above Add move, the phone's drawer with them): then Add.
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(`[data-things-pick="${partyKey(person(kim))}"]`)}) === null`,
				);
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, "[data-things-add-go]");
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
