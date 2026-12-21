// Share against the World's answers (ERNDL-1503 step 3, review round 1: Astra's musts 2, 5, 6 and shoulds 1-2, Opus's
// S3, S4), in a browser on the real store at both widths: a thing from above a reader is Admin on by a row of their
// own shares from here (Create link, Add people, the parties' Role); the Why line names the rung a capped row was set to and
// every kind of setter; Private names only those the World says stop coming in; Use inherited only over a row of the
// party's own; Revoke's question follows the live link; a row from above says where it is set. Parties' names and
// roles: `share-names.test.ts`; phone targets: `share-touch.test.ts`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { PersonId } from "@earendil-works/pi-roam/v1";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { closeParty, holder, openParty, person, reads, rowOf, sheetOf, why } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share against the World (${form})`, { skip: BROWSER_SKIP }, () => {
		it("shares a thing from above its reader is Admin on by a row of theirs (Astra 2)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const remote = await w.thing("Remote", { kind: DocumentKind.name, workspace: w.pi });
				await w.role(w.party, "admin", { workspace: w.pi, thing: remote });
				const kim = await w.person("Kim");
				await w.probe("share-thing", { t: remote });
				await holder(w);
				const key = partyKey(person(kim));
				await openParty(w, key);
				await w.shows(`${sheetOf(key)} [data-things-party-role="${key}"]`);
				await closeParty(w, key);
				// Its Create link makes a link to the thing itself, listed under its Share by link.
				await press(w, "[data-things-invite-open]");
				await w.page.browser.settled("[data-things-invite]");
				await press(w, "[data-things-invite-go]");
				await w.shows("[data-things-invite-url]");
				await w.page.browser.escape();
				await w.page.browser.wait(`document.querySelector("[data-things-invite]") === null`);
				// A thing's Share lists only the links to it: the new one is.
				await w.shows("[data-things-links] [data-things-link]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("says why with the rung that was set where a thing from above caps it, and each kind of setter (Astra 6, Opus S3)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const remote = await w.thing("Remote", { kind: DocumentKind.name, workspace: w.pi });
				const kim = await w.person("Kim");
				const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
				const lab = await w.workspace("Lab", w.pi);
				const [gone, named, unnamed] = await w.store(async (store, ctx) => {
					const made: PersonId[] = [];
					for (const name of ["Gone", "Named", "Unnamed"])
						made.push(
							await store.createPerson(
								{ name, madeBy: { kind: "plugin", plugin: ids.plugin("test.maker") } },
								ctx,
							),
						);
					const set = (who: (typeof made)[number], by: Parameters<typeof store.setRole>[0]["by"]) =>
						store.setRole(
							{ workspace: w.team, party: person(who), role: "viewer", source: { kind: "manual" }, by },
							ctx,
						);
					await set(made[0]!, { kind: "person", person: ids.person("someone-gone") });
					await set(made[1]!, { kind: "agent", session: ids.session(chat) });
					await set(made[2]!, { kind: "agent", session: ids.session(lab) });
					return made;
				});
				// Anna is Admin at Team, not on Pi's thing: its Share is read only here.
				await w.probe("share-thing", { t: remote });
				await w.shows(rowOf(remote, partyKey(person(kim))));
				assert.equal(
					await why(w, partyKey(person(kim))),
					"Editor, set at Team by the plugin test.maker, limited to Participant here",
				);
				await w.probe("share");
				await holder(w);
				assert.equal(await why(w, partyKey(person(gone!))), "Viewer, set here by someone removed");
				assert.equal(await why(w, partyKey(person(named!))), "Viewer, set here by Chat");
				assert.equal(await why(w, partyKey(person(unnamed!))), "Viewer, set here by an agent");
				await w.probe("share", { w: chat });
				await holder(w);
				// Seven parties, one list.
				await w.page.browser.wait(`document.querySelectorAll("[data-things-share-row]").length === 7`);
				assert.equal(
					await why(w, partyKey({ kind: "agent", session: ids.session(chat) })),
					"Editor, set here by the system, as this place's own agents",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("lists before Private only those the World says stop coming in: a group row here keeps a member (Astra 5)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				const leo = await w.person("Leo", w.pi);
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.store((s, c) => s.addToGroup({ group: crew, person: kim, source: { kind: "manual" } }, c));
				await w.role({ kind: "group", group: crew }, "viewer");
				await w.probe("share");
				await holder(w);
				await w.shows(rowOf(w.team, partyKey(person(leo))));
				await press(w, "[data-things-private]");
				await w.shows(`[data-things-private-leaving="${partyKey(person(leo))}"]`);
				const leaving = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-private-leaving]")].map((e) => e.getAttribute("data-things-private-leaving"))`,
				);
				assert.deepEqual(leaving, [partyKey(person(leo))], "Kim stays through Crew; Leo stops");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("offers Use inherited only over a row of the party's own here (Astra should 1)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const kim = await w.person("Kim", w.pi);
				await w.role(person(kim), "viewer", { workspace: w.pi });
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.store((s, c) => s.addToGroup({ group: crew, person: kim, source: { kind: "manual" } }, c));
				await w.role({ kind: "group", group: crew }, "editor");
				await w.probe("share");
				await holder(w);
				const key = partyKey(person(kim));
				await openParty(w, key);
				await w.shows(`[data-things-party-remove="${key}"]`);
				await press(w, `[data-things-party-role="${key}"] [role="combobox"]`);
				await w.shows(`[data-pick-option="viewer"]`);
				assert.ok(await w.gone(`[data-pick-option="inherit"]`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("asks Revoke's question of the live link: someone coming through it meanwhile joins it (Astra should 2)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const { link, invite } = await w.store((s, c) =>
					s.createInvite(
						{
							workspace: w.team,
							role: "viewer",
							uses: "unlimited",
							by: person(w.page.as.person),
						},
						c,
					),
				);
				await w.probe("share");
				await holder(w);
				await press(w, `[data-things-link="${invite}"]`);
				await w.page.browser.settled(`[data-things-link-sheet="${invite}"]`);
				await press(w, `[data-things-link-revoke="${invite}"]`);
				await w.shows(`[data-things-revoke="${invite}"]`);
				assert.ok(await w.gone("[data-things-revoke-people]"), "nobody came through it yet");
				await w.store((s, c) => s.redeemInvite({ link, name: "Kim" }, c));
				await w.shows(`[data-things-revoke="${invite}"] [data-things-revoke-people="1"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("says where a row from above is set, and nothing more of a row here (Opus S4)", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const leo = partyKey(person(await w.person("Leo", w.pi)));
				const kim = partyKey(person(await w.person("Kim")));
				await w.probe("share");
				await holder(w);
				await reads(w, leo, "Editor · from Global");
				await reads(w, kim, "Editor");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
