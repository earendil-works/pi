// Share's parties (ERNDL-1503 step 3, review rounds 1 and 2: Astra 7 and should 3) in a page
// (`things-page.tsx`: the things probe's `share` and `share-thing`): a party whose
// row opens nothing (a guest of one thing) has no Open in its sheet, and a link's newcomer it opens nothing for is a
// row that is no button; a party's sheet offers an agents' plugin role on an agents' row only (both widths). The whole
// app's page (`share-names.test.ts`): which party opens, and what a place offers live (ERNDL-1768).
// roam-test: plugins test/plugins/agent-kit

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey, sessionOf } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { SessionWorkspace } from "@earendil-works/pi-roam/v1/sessions";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { KitKind, Operator } from "../../../test/plugins/agent-kit/contract.ts";
import agentKitWeb from "../../../test/plugins/agent-kit/web.tsx";
import { sheetOf } from "./share-selectors.ts";
import { closeParty, openParty, personParty, press } from "./share-steps.tsx";
import { absent, BY, present, thingsPage } from "./things-page.tsx";

describe("Share's parties (desktop)", () => {
	it("opens nothing for a party no page of here admits: a guest of one thing, a link's newcomer to one thing (Astra 7)", async () => {
		const { page, guest, invite } = await thingsPage({ as: "admin" }, async ({ team, person, things, thing }) => {
			const plan = await thing(DocumentKind, "Plan");
			const { link, invite } = await things.createInvite({
				workspace: team,
				target: plan,
				role: "viewer",
				uses: "unlimited",
				by: personParty(person),
			});
			const redeemed = await things.redeemInvite({ link, name: "Guest" });
			assert.ok(redeemed.kind === "made");
			return { probe: "share-thing", params: { t: plan }, guest: redeemed.person, invite };
		});
		const key = partyKey(personParty(guest));
		await openParty(page, key);
		await present(`${sheetOf(key)} [data-things-why-line="${key}"]`);
		await page.loaded();
		assert.ok(absent(`[data-things-party-open="${key}"]`), "a guest of one thing opens no page");
		await closeParty(page, key);
		await press(page, `[data-things-link="${invite}"]`);
		const newcomer = await present(`[data-things-link-sheet="${invite}"] [data-things-link-person="${guest}"]`);
		assert.equal(newcomer.tagName, "DIV", "a link's newcomer to one thing opens nothing");
	});
});

for (const viewport of [DESKTOP, PHONE])
	describe(`Share's plugin roles (${viewport.phone ? "phone" : "desktop"})`, () => {
		it("offers an agents' plugin role on an agents' row only (Astra should 3)", async () => {
			const { page, agents, kim } = await thingsPage(
				// The agent kit's page facet: its role's words.
				{ as: "admin", viewport, facets: [{ name: "agent-kit", facet: agentKitWeb }] },
				async ({ team, things, thing, place, someone }) => {
					// A kit in Team: its role is offered where one is.
					await thing(KitKind, "Kit");
					const chat = await place("Chat", team, SessionWorkspace);
					const agents = { kind: "agent", session: sessionOf(chat) } as const;
					await things.setRole({ workspace: team, party: agents, role: "participant", source: BY, by: BY });
					return { probe: "share", agents, kim: await someone("Kim", "editor") };
				},
			);
			const operator = `[data-things-party-extra="${Operator.name}"]`;
			const [agentsKey, kimKey] = [partyKey(agents), partyKey(personParty(kim))];
			await openParty(page, agentsKey);
			await present(operator);
			await closeParty(page, agentsKey);
			await openParty(page, kimKey);
			await present(`${sheetOf(kimKey)} [data-things-party-role="${kimKey}"]`);
			await page.loaded();
			assert.ok(absent(operator), "no agents' role on a person's row");
		});
	});
