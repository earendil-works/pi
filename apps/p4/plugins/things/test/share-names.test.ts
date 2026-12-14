// Share's names and parties (ERNDL-1503 step 3, review rounds 1 and 2: Astra 7, should 3 and item 27), in a browser
// at both widths: a party no page of here admits has no Open in its sheet (a guest of one thing) and a link's
// newcomer to one thing is a row that opens nothing, while a person the reader may see through a group opens from
// both; a party's sheet offers an agents' plugin role on an agents' row only, and only one a kind here offers. Adding people and invite targets:
// `share-adding.test.ts`. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, DESKTOP, ids, type PageWorld, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { closeParty, holder, openParty, person, sheetOf } from "./share-page.ts";

/** The tag of the row of `who` among the people link `invite`'s sheet says came through it (a button opens them). */
async function linkPersonTag(w: PageWorld, invite: string, who: string): Promise<string> {
	await press(w, `[data-things-link="${invite}"]`);
	const row = `[data-things-link-sheet="${invite}"] [data-things-link-person="${who}"]`;
	await w.page.browser.settled(`[data-things-link-sheet="${invite}"]`);
	await w.shows(row);
	return w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(row)}).tagName`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share's parties (${form})`, { skip: BROWSER_SKIP }, () => {
		it("opens nothing for a party no page of here admits: a guest of one thing, a link's newcomer to one thing (Astra 7)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const plan = await w.thing("Plan", { kind: NotesKind.name });
				const { guest, invite } = await w.store(async (s, c) => {
					const { link, invite } = await s.createInvite(
						{
							workspace: w.team,
							target: plan,
							role: "viewer",
							uses: "unlimited",
							by: person(w.page.as.person),
						},
						c,
					);
					const made = await s.redeemInvite({ link, name: "Guest" }, c);
					if (made.kind !== "made") throw new Error(made.kind);
					return { guest: made.person, invite };
				});
				await w.probe("share-thing", { t: plan });
				await holder(w);
				const key = partyKey(person(guest));
				await openParty(w, key);
				await w.shows(`${sheetOf(key)} [data-things-why-line="${key}"]`);
				assert.ok(await w.gone(`[data-things-party-open="${key}"]`), "a guest of one thing opens no page");
				await closeParty(w, key);
				assert.equal(await linkPersonTag(w, invite, guest), "DIV", "a link's newcomer to one thing opens nothing");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers an agents' plugin role on an agents' row only (Astra should 3)", async () => {
			const w = await pageWorld({
				as: "admin",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				await w.thing("Kit", { kind: ids.kind("p4-test-agent-kit.kit") });
				const chat = await w.workspace("Chat", w.pi, ids.kind("pi.sessions.session"));
				const agents = partyKey({ kind: "agent", session: ids.session(chat) });
				await w.role({ kind: "agent", session: ids.session(chat) }, "participant");
				const kim = partyKey(person(await w.person("Kim")));
				await w.probe("share");
				await holder(w);
				const operator = '[data-things-party-extra="p4-test-agent-kit.operator"]';
				await openParty(w, agents);
				await w.shows(`${sheetOf(agents)} ${operator}`);
				await closeParty(w, agents);
				await openParty(w, kim);
				await w.shows(`${sheetOf(kim)} [data-things-party-role="${kim}"]`);
				assert.ok(await w.gone(operator), "no agents' role on a person's row");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Page audit round 2 (things-b M1): the page read the roles of every kind it listed; the server's `Workspace.roles`
		// now offers those of the kinds here, the ones `setRole` accepts, live.
		it("offers no plugin role of a kind with no thing here, and offers it once one comes", async () => {
			const w = await pageWorld({
				as: "admin",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const elsewhere = await w.workspace("Elsewhere", w.pi);
				await w.thing("Kit", { kind: ids.kind("p4-test-agent-kit.kit"), workspace: elsewhere });
				const chat = await w.workspace("Chat", w.pi, ids.kind("pi.sessions.session"));
				const agents = partyKey({ kind: "agent", session: ids.session(chat) });
				await w.role({ kind: "agent", session: ids.session(chat) }, "participant");
				await w.probe("share");
				await holder(w);
				const operator = `${sheetOf(agents)} [data-things-party-extra="p4-test-agent-kit.operator"]`;
				await openParty(w, agents);
				await w.shows(`${sheetOf(agents)} [data-things-party-role="${agents}"]`);
				assert.ok(await w.gone(operator), "no kit lives here or above: no Operator");
				await w.thing("Kit here", { kind: ids.kind("p4-test-agent-kit.kit") });
				await w.shows(operator);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 27): Locate admits a person through a group; Share and the links open them.
		it("opens a person the reader may see through a group from Share and from the links", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const one = await w.thing("One", { kind: NotesKind.name });
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.role({ kind: "group", group: crew }, "editor");
				const { kim, invite } = await w.store(async (s, c) => {
					const { link, invite } = await s.createInvite(
						{
							workspace: w.team,
							target: one,
							role: "viewer",
							group: crew,
							uses: "unlimited",
							by: person(w.page.as.person),
						},
						c,
					);
					const made = await s.redeemInvite({ link, name: "Kim" }, c);
					if (made.kind !== "made") throw new Error(made.kind);
					return { kim: made.person, invite };
				});
				await w.probe("share-thing", { t: one });
				await holder(w);
				const key = partyKey(person(kim));
				await openParty(w, key);
				await w.shows(`${sheetOf(key)} [data-things-why-line="${key}"]`);
				assert.ok(!(await w.gone(`[data-things-party-open="${key}"]`)), "a person through Crew opens from Share");
				await closeParty(w, key);
				assert.equal(
					await linkPersonTag(w, invite, kim),
					"A",
					"a person through Crew opens from the link: its page's link",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
