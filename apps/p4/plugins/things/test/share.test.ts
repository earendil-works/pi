// Share as rows (`share-rows.tsx`, `share-why.tsx`, `add-people.tsx`, `private-switch.tsx`; target §11, §14, §18) in a
// browser on the real store with the `ShareList` the World serves, at a phone's width (the desktop's on page stand-ins,
// `share.stand-ins.test.tsx`), its sheets fitting the viewport: the Why line of a party's sheet for each kind of
// setter; Add people (a person, a group, a session's agents, the role picked); a role on one thing; Private's question
// naming who stops coming in, then the switch written; a refusal in words; a reader without Share reads every party's
// role and why with no control. Every list is the live one: each step waits for the page to show what the store then
// holds. A party's Role pick: `share-menu.test.ts`; Back: `share-back.test.ts`. Skipped without `P4_BROWSER_TESTS=1`
// and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { Party } from "@earendil-works/p4/v1";
import { BACKGROUND_CONTEXT as context, partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, ids, owner as machineOwner, PHONE, Place, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { choose, fits, holder, openParty, person, pick, reads, rowOf, rows, sheetOf, why } from "./share-page.ts";

// The desktop's runs: `share.stand-ins.test.tsx`.
for (const [form, viewport] of [["phone", PHONE]] as const) {
	describe(`Share (${form})`, { skip: BROWSER_SKIP }, () => {
		it("says why: who set the deciding row, the system, a plugin, an invite link and its maker", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const owner = (await machineOwner(w.page.server, context)).person;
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
						{ kind: Place.name, workspace: w.team, name: "Lab", input: {}, by: person(kim) },
						ctx,
					),
				);
				await w.probe("share");
				await holder(w);
				const kimKey = partyKey(person(kim));
				// Kim's row: set by the test's plugin; then by Anna on this page.
				assert.equal(await why(w, kimKey), "Editor, set here by the plugin test.maker");
				await choose(w, kimKey, "participant");
				await reads(w, kimKey, "Participant");
				assert.equal(await why(w, kimKey), "Participant, set here by Anna");
				assert.equal(await why(w, partyKey(person(owner))), "Admin, set at Global by the system, as an owner");
				assert.equal(await why(w, partyKey(person(ben))), "Viewer, set here through an invite link from Anna");
				await w.probe("share", { w: lab });
				await holder(w);
				assert.equal(await why(w, kimKey), "Admin, set here by the system, as its maker");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("adds a person, a group and a session's agents with the rung picked; a role on one thing", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				const crew = await w.group("Crew", w.pi);
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				await w.probe("share");
				await holder(w);
				const add = async (among: "people" | "agents", key: string, rung: string) => {
					await press(w, "[data-things-add-people]");
					await w.page.browser.settled("[data-sheet-frame]");
					if (among === "agents") await pick(w, "[data-things-add-among]", "agents");
					await press(w, `[data-things-pick="${key}"]`);
					// ✓ on the one picked, Add no longer held.
					await w.shows("[data-things-add-go]:not([disabled])");
					await pick(w, "[data-things-add-role]", rung);
					await w.shows(`[data-things-add-role="${rung}"]`);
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
				const board = await w.thing("Board", { kind: NotesKind.name });
				const leo = await w.person("Leo", w.pi);
				await w.probe("share-thing", { t: board });
				await holder(w);
				await add("people", partyKey(person(leo)), "admin");
				await reads(w, partyKey(person(leo)), "Admin");
				assert.equal(await rows(w, person(leo), { [board]: "board" }), "board admin, pi editor");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("shows who stops coming in before going Private, then writes it", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const leo = await w.person("Leo", w.pi);
				const max = await w.person("Max", w.pi);
				await w.role(person(max), "admin", { workspace: w.pi });
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-private]");
				await w.shows("[data-things-private-confirm]");
				assert.ok(await fits(w), "the confirm over Share fits the viewport");
				const leaving = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-private-leaving]")].map((e) => e.getAttribute("data-things-private-leaving"))`,
				);
				// Leo's row is from above and not Admin; Max's passes (Admin), Kim's and Anna's are here.
				assert.deepEqual(leaving, [partyKey(person(leo))]);
				await press(w, "[data-things-private-confirm] [data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector("[data-things-private-confirm]") === null`);
				await w.page.browser.wait(
					`document.querySelector(${JSON.stringify(rowOf(w.team, partyKey(person(leo))))}) === null`,
				);
				assert.equal(await w.store(async (store, ctx) => (await store.workspace(w.team, ctx))?.private), true);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("words a refusal: a party picked while offered, no longer offered when added", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const kim = await w.person("Kim");
				await w.probe("share");
				await holder(w);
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
				await w.shows("[data-things-add-people-sheet] [data-error-line]");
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
	it("lists every party with its role and why, with no Role pick, removal, Add people, invite or Private", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE] });
		try {
			const leo = await w.person("Leo", w.pi);
			await w.store((store, ctx) => store.createInvite({ workspace: w.team, role: "viewer", by: BY }, ctx));
			await w.probe("share");
			const key = partyKey(person(leo));
			await reads(w, key, "Editor · from Global");
			assert.equal(await why(w, key), "Editor, set at Global by the plugin test.maker");
			await openParty(w, key);
			// The role as words, no pick.
			assert.match(await w.page.browser.text(sheetOf(key)), /Editor/);
			for (const control of [
				"[data-things-party-role]",
				"[data-things-party-remove]",
				"[data-things-add-people]",
				"[data-things-invite-open]",
				"[data-things-private]",
				"[data-things-links]",
			])
				assert.ok(await w.gone(control), control);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});

/** Who writes the test's own rows (the world's plugin). */
const BY = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
