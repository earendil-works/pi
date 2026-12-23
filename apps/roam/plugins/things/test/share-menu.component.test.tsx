// A party's sheet in Share (`share-rows.tsx`'s `PartySheet`; target §18, §20) in a page
// (`things-page.tsx`: the things probe's `share`), at both widths: the owner's row locked (Owner, no Role pick, no
// removal, no owner's act for an Admin who is no owner) and Use inherited offered only with a row here; at the
// desktop's width, the Role's writes: a rung here, a row
// from above written here, Use inherited, Remove from here; an elevated party's row ("Admin · elevated", by whom and
// until when in its sheet, Take back). The whole app's page (`share-menu.test.ts`): the phone's run of the writes, and an
// owner's Make owner (ERNDL-1768).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { NO_TIME, partyKey, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import type { Tree } from "../../../test/world-page.tsx";
import { sheetOf } from "./share-selectors.ts";
import { closeParty, openParty, personParty, pick, press, readsAs, writes } from "./share-steps.tsx";
import { absent, BY, gone, present, thingsPage } from "./things-page.tsx";

/** Every write of a role the page may make. */
const WRITES = ["setRole", "unsetRole", "takeBack", "setRoleExtra"] as const;

/** Leo, an Editor of Pi. */
async function leoFromPi({ pi, someone, role }: Tree) {
	const leo = await someone("Leo");
	await role(pi, "editor", { person: leo });
	return leo;
}

for (const viewport of [DESKTOP, PHONE])
	describe(`a party's sheet in Share (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("locks the owner's row (Owner, no Role pick or removal) and offers no Use inherited without a row here", async () => {
			const { page, ...made } = await thingsPage({ as: "admin", viewport }, async (at) => {
				const ozzy = await at.someone("Ozzy");
				await at.things.setOwner({ person: ozzy, owner: true });
				return { probe: "share", ozzy, leo: await leoFromPi(at) };
			});
			const owner = partyKey(personParty(made.ozzy));
			await readsAs(owner, "Owner · from Global");
			await openParty(page, owner);
			await page.loaded();
			for (const none of [
				`[data-things-party-role="${owner}"]`,
				`[data-things-party-remove="${owner}"]`,
				"[data-things-person-owner]",
			])
				assert.ok(absent(none), `no ${none}`);
			await closeParty(page, owner);
			// Leo's row comes from Pi: Not here, but no Use inherited.
			const leo = personParty(made.leo);
			const key = partyKey(leo);
			await openParty(page, key);
			await present(`[data-things-party-remove="${key}"]`);
			await press(page, `[data-things-party-role="${key}"] [role="combobox"]`);
			await present('[data-open] [data-pick-option="current"][aria-selected="true"]');
			assert.ok(absent("[data-pick-sheet]"));
			assert.ok(absent('[data-pick-option="inherit"]'), "Use inherited needs a row here");
			// Explicitly grant the same rung here, independent of the source.
			await press(page, '[data-open] [data-pick-option="editor"]');
			await readsAs(key, "Editor");
			assert.deepEqual(writes(page, ...WRITES), [
				{ method: "setRole", params: { workspace: page.team }, args: [{ party: leo, role: "editor" }] },
			]);
		});
	});

/** Picks `option` from party `key`'s Role in its sheet, then closes the sheet. */
async function choose(page: ComponentPage, key: string, option: string): Promise<void> {
	await openParty(page, key);
	await pick(page, `[data-things-party-role="${key}"]`, option);
	await closeParty(page, key);
}

describe("a party's Role in Share (desktop)", () => {
	it("lets a person receive an explicit Admin grant even when a group grants Admin here", async () => {
		const { page, ...made } = await thingsPage({ as: "admin" }, async ({ team, things, someone }) => {
			const kim = await someone("Kim");
			const crew = await things.makeGroup({ name: "Crew", managedBy: { kind: "people" } });
			await things.addToGroup({ group: crew, person: kim, source: { kind: "manual" } });
			const party = { kind: "group", group: crew } as const;
			await things.setRole({ workspace: team, party, role: "admin", source: BY, by: BY });
			await things.setRole({ workspace: team, party: personParty(kim), role: "viewer", source: BY, by: BY });
			return { probe: "share", kim };
		});
		const kim = personParty(made.kim);
		const key = partyKey(kim);
		await openParty(page, key);
		const trigger = `[data-things-party-role="${key}"] [role="combobox"]`;
		await waitFor(() => assert.equal(document.querySelector(trigger)?.textContent, "Admin in Team"));
		await press(page, trigger);
		await present('[data-open] [data-pick-option="current"][aria-selected="true"]');
		await present('[data-open] [data-pick-option="inherit"]');
		await press(page, '[data-open] [data-pick-option="admin"]');
		await gone('[role="combobox"][aria-expanded="true"]');
		assert.deepEqual(writes(page, ...WRITES), [
			{ method: "setRole", params: { workspace: page.team }, args: [{ party: kim, role: "admin" }] },
		]);
		await page.loaded();
		assert.deepEqual(
			(await page.things.rolesOf(kim)).map(({ at, role }) => ({ at, role })),
			[{ at: page.team, role: "admin" }],
			"her own Admin row",
		);
	});

	it("changes a rung here, changes a row from above by writing one here, uses the inherited one again, removes from here", async () => {
		const { page, ...made } = await thingsPage({ as: "admin" }, async (at) => ({
			probe: "share",
			kim: await at.someone("Kim", "editor"),
			leo: await leoFromPi(at),
		}));
		const [kim, leo] = [personParty(made.kim), personParty(made.leo)];
		const [kimKey, leoKey] = [partyKey(kim), partyKey(leo)];
		await readsAs(leoKey, "Editor · from Global");
		// A rung here.
		await choose(page, kimKey, "viewer");
		await readsAs(kimKey, "Viewer");
		// A row from above: Participant written here; the row is Team's own now.
		await choose(page, leoKey, "participant");
		await readsAs(leoKey, "Participant");
		// Use inherited: the row here goes, Editor from Pi again.
		await choose(page, leoKey, "inherit");
		await readsAs(leoKey, "Editor · from Global");
		// Remove from here: Kim leaves the list.
		await openParty(page, kimKey);
		await press(page, `[data-things-party-remove="${kimKey}"]`);
		await gone(`[data-things-share-row="${kimKey}"]`);
		const params = { workspace: page.team };
		assert.deepEqual(
			writes(page, ...WRITES),
			[
				{ method: "setRole", params, args: [{ party: kim, role: "viewer" }] },
				{ method: "setRole", params, args: [{ party: leo, role: "participant" }] },
				{ method: "unsetRole", params, args: [{ party: leo }] },
				{ method: "setRole", params, args: [{ party: kim, role: "none" }] },
			],
			"each write, at Team",
		);
	});
});

/** Deploy, a session in Team, its agents elevated to Admin of Team by Anna until taken back. */
async function elevated({ team, person, things, place }: Tree) {
	const agents = { kind: "agent", session: sessionOf(await place("Deploy", team, SessionWorkspace)) } as const;
	await things.elevate({ workspace: team, party: agents, until: NO_TIME, by: personParty(person) });
	return agents;
}

describe("an elevated party's row in Share (desktop)", () => {
	it("reads Admin · elevated, its sheet says by whom and until when, and Take back takes it back", async () => {
		const { page, agents } = await thingsPage({ as: "admin" }, async (at) => ({
			probe: "share",
			agents: await elevated(at),
		}));
		const key = partyKey(agents);
		await readsAs(key, "Admin · elevated");
		await openParty(page, key);
		assert.equal(
			(await present(`[data-things-why-line="${key}"]`)).textContent,
			"Admin, elevated here by Anna until taken back",
			"by whom and until when",
		);
		// Astra, ERNDL-1551 step 4: a removal offered under a deciding elevation changed nothing.
		await present(`[data-things-party-take-back="${key}"]`);
		await page.loaded();
		assert.ok(absent(`[data-things-party-remove="${key}"]`), "no removal while it decides");
		await press(page, `[data-things-party-take-back="${key}"]`);
		await gone(`[data-things-share-row="${key}"]`);
		assert.deepEqual(
			writes(page, ...WRITES),
			[{ method: "takeBack", params: { workspace: page.team }, args: [{ party: agents }] }],
			"taken back",
		);
		assert.deepEqual(await page.things.elevationsAt(page.team), [], "no elevation left");
	});
});

// Astra, ERNDL-1551 step 4: the elevation's line dropped the cap of a thing from above.
describe("an elevated party's Why where a cap limits it (desktop)", () => {
	it("says the elevation's Admin, limited to the rung it gives here", async () => {
		// A thing of Pi's as Team has it: Team's rows give no more on it than Participant.
		const { page, agents } = await thingsPage({ as: "admin" }, async (at) => {
			await at.role(at.pi, "admin");
			return {
				probe: "share-thing",
				params: { t: await at.thing(DocumentKind, "Plan", at.pi) },
				agents: await elevated(at),
			};
		});
		const key = partyKey(agents);
		await openParty(page, key);
		await present(sheetOf(key));
		assert.equal(
			(await present(`[data-things-why-line="${key}"]`)).textContent,
			"Admin, elevated here by Anna until taken back, limited to Participant here",
			"limited to the cap",
		);
	});
});
