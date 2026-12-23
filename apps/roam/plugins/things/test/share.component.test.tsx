// Share as rows (`share-rows.tsx`, `share-why.tsx`, `add-people.tsx`, `private-switch.tsx`; target §11, §14, §18) in
// a page (`things-page.tsx`: the things probe's `share` and `share-thing`) at the desktop's width: the Why line of a
// party's sheet for each kind of setter (a plugin, a person, the system as an owner and as a maker, an invite link and
// its maker); Add people (a person, a group, a session's agents, the rung picked) and a role on one thing, each its
// write; Private's question naming who stops coming in, then its write; a refused add in words. The whole app's page
// (`share.test.ts`): the phone's run of each, its sheets fitting the viewport (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { type Party, partyKey, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { ids, Place } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { closeParty, openParty, personParty, pick, press, readsAs, writes } from "./share-steps.tsx";
import { absent, BY, gone, present, thingsPage } from "./things-page.tsx";

/** Party `key`'s Why line, its sheet opened and closed again. */
async function why(page: ComponentPage, key: string): Promise<string> {
	await openParty(page, key);
	const words = (await present(`[data-things-why-line="${key}"]`)).textContent ?? "";
	await closeParty(page, key);
	return words;
}

describe("Share (desktop)", () => {
	it("says why: who set the deciding row, the system, a plugin, an invite link and its maker", async () => {
		const { page, go, lab, kim, ozzy, ben } = await thingsPage(
			{ as: "admin" },
			async ({ team, person, things, someone }) => {
				const kim = await someone("Kim");
				const maker = { kind: "plugin", plugin: ids.plugin("test.maker") } as const;
				const editor = { workspace: team, party: personParty(kim), role: "editor" } as const;
				await things.setRole({ ...editor, source: maker, by: maker });
				const ozzy = await someone("Ozzy");
				await things.setOwner({ person: ozzy, owner: true });
				// A link Anna made brought Ben.
				const { link } = await things.createInvite({ workspace: team, role: "viewer", by: personParty(person) });
				const ben = await someone("Ben");
				await things.redeemInvite({ link, person: ben });
				// Kim made Lab: her maker's row there.
				const lab = await things.makeWorkspace({
					kind: Place.name,
					workspace: team,
					name: "Lab",
					input: {},
					by: personParty(kim),
				});
				return { probe: "share", lab, kim, ozzy, ben };
			},
		);
		const kimKey = partyKey(personParty(kim));
		// Kim's row: set by the test's plugin; then by Anna on this page.
		assert.equal(await why(page, kimKey), "Editor, set here by the plugin test.maker");
		await openParty(page, kimKey);
		await pick(page, `[data-things-party-role="${kimKey}"]`, "participant");
		await closeParty(page, kimKey);
		await readsAs(kimKey, "Participant");
		assert.equal(await why(page, kimKey), "Participant, set here by Anna");
		assert.equal(await why(page, partyKey(personParty(ozzy))), "Admin, set at Global by the system, as an owner");
		assert.equal(await why(page, partyKey(personParty(ben))), "Viewer, set here through an invite link from Anna");
		await go({ probe: "share", w: lab });
		await present(`[data-things-share="${lab}"]`);
		assert.equal(await why(page, kimKey), "Admin, set here by the system, as its maker");
	});

	it("adds a person, a group and a session's agents with the rung picked; a role on one thing", async () => {
		const { page, go, kim, leo, crew, chat, board } = await thingsPage(
			{
				as: "admin",
				builtIns: ["markdown-documents", "mentions", "transcript", "preferences"],
			},
			async ({ pi, things, thing, place, someone, role }) => {
				// Whom Team's Admin is offered: those in Pi, Kim and Leo and Crew.
				const [kim, leo] = [await someone("Kim"), await someone("Leo")];
				for (const person of [kim, leo]) await role(pi, "participant", { person });
				const crew = await things.makeGroup({ name: "Crew", managedBy: { kind: "people" } });
				await things.setRole({
					workspace: pi,
					party: { kind: "group", group: crew },
					role: "viewer",
					source: BY,
					by: BY,
				});
				const chat = await place("Chat", undefined, SessionWorkspace);
				return { probe: "share", kim, leo, crew, chat, board: await thing(DocumentKind, "Board") };
			},
		);
		const agents = { kind: "agent", session: sessionOf(chat) } as const;
		const add = async (party: Party, rung: string) => {
			const key = partyKey(party);
			await press(page, "[data-things-share-actions] [data-things-add-people]");
			if (party.kind === "group") await press(page, '[data-things-recipient-tab="groups"]');
			if (party.kind === "agent") {
				await press(page, '[data-things-recipient-tab="agents"]');
				await press(page, `[data-things-picker-place="${page.team}"]`);
			}
			const choice = await present(`[data-things-pick="${key}"]`);
			assert.equal(choice.getAttribute("aria-current"), null);
			if (party.kind === "group") assert.ok(choice.textContent?.includes("0 members"));
			if (party.kind === "person" && party.person === kim) assert.ok(choice.textContent?.endsWith("Kim"));
			await page.user.click(choice);
			assert.ok((await present("[data-things-add-recipient]")).textContent);
			assert.ok(absent("[data-things-picker-query]"), "selection closes the picker");
			await present("[data-things-add-go]:not([disabled])");
			await pick(page, "[data-things-add-role]", rung);
			await present(`[data-things-add-role="${rung}"]`);
			assert.equal((await present("[data-things-add-go]")).textContent, "Grant access");
			await press(page, "[data-things-add-go]");
			await gone("[data-things-add-people-sheet]");
		};
		const group = { kind: "group", group: crew } as const;
		await add(personParty(kim), "viewer");
		await readsAs(partyKey(personParty(kim)), "Viewer");
		await add(group, "admin");
		await readsAs(partyKey(group), "Admin");
		await add(agents, "participant");
		await readsAs(partyKey(agents), "Participant");
		// One thing: Leo made an Admin of the board alone.
		await go({ probe: "share-thing", params: { t: board } });
		await present(`[data-things-share="${board}"]`);
		await add(personParty(leo), "admin");
		await readsAs(partyKey(personParty(leo)), "Admin");
		const params = { workspace: page.team };
		assert.deepEqual(
			writes(page, "setRole", "unsetRole"),
			[
				{ method: "setRole", params, args: [{ party: personParty(kim), role: "viewer" }] },
				{ method: "setRole", params, args: [{ party: group, role: "admin" }] },
				{ method: "setRole", params, args: [{ party: agents, role: "participant" }] },
				{ method: "setRole", params, args: [{ party: personParty(leo), role: "admin", thing: board }] },
			],
			"each row, Leo's on the board alone",
		);
	});

	it("shows who stops coming in before going Private, then writes it", async () => {
		const { page, leo } = await thingsPage({ as: "admin" }, async ({ pi, someone, role }) => {
			const [leo, max] = [await someone("Leo"), await someone("Max")];
			await role(pi, "editor", { person: leo });
			await role(pi, "admin", { person: max });
			return { probe: "share", leo };
		});
		await press(page, "[data-things-private]");
		await present("[data-things-private-confirm] [data-things-private-leaving]");
		await page.loaded();
		const leaving = [...document.querySelectorAll<HTMLElement>("[data-things-private-leaving]")].map(
			(row) => row.dataset.thingsPrivateLeaving,
		);
		// Leo's row is from above and not Admin; Max's passes (Admin), Anna's is here.
		const leoKey = partyKey(personParty(leo));
		assert.deepEqual(leaving, [leoKey]);
		await press(page, "[data-things-private-confirm] [data-things-confirm-go]");
		await gone("[data-things-private-confirm]");
		await gone(`[data-things-share-row="${leoKey}"]`);
		assert.deepEqual(writes(page, "setPrivate", "setRole", "unsetRole"), [
			{ method: "setPrivate", params: { workspace: page.team }, args: [{ private: true }] },
		]);
		assert.equal((await page.things.workspace(page.team))?.private, true, "Team is Private");
	});

	it("words a refusal: a party picked while offered, no longer offered when added", async () => {
		const { page, kim } = await thingsPage({ as: "admin" }, async ({ someone }) => ({
			probe: "share",
			kim: await someone("Kim", "viewer"),
		}));
		// Kim picked while offered, then no longer anywhere the picker reads: she has no row left.
		await press(page, "[data-things-share-actions] [data-things-add-people]");
		await press(page, `[data-things-pick="${partyKey(personParty(kim))}"]`);
		await page.things.unsetRole({ workspace: page.team, party: personParty(kim) });
		await waitFor(() => assert.ok(absent(`[data-things-share-row="${partyKey(personParty(kim))}"]`), "dropped"));
		await press(page, "[data-things-add-go]");
		await present("[data-things-add-people-sheet] [data-error-line]");
		assert.equal(writes(page, "setRole").length, 1, "one add, refused");
		assert.deepEqual(await page.things.rolesOf(personParty(kim)), [], "Kim is in nothing");
	});
});
