// Share's names and parties (ERNDL-1503 step 3, review round 1: Astra 7 and should 3, roles-1503 S2), in a browser
// at both widths: a party no page of here admits is plain text (a guest of one thing, a link's newcomer to one
// thing), and a person the reader may see through a group opens; More roles offers an agents' role on an agents' row
// only; adding a session's agents outside their session (a thing's row: outside the thing's home) says the session goes
// Private; a thing shared without being let in on is its own Invite's target, by name. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { partyKey } from "../contract.ts";
import { pageWorld } from "./page-world.ts";
import { holder, person, press } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`Share's parties (${form})`, { skip: BROWSER_SKIP }, () => {
		it("shows as text a party no page of here admits: a guest of one thing, a link's newcomer to one thing (Astra 7)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				const guest = await w.store(async (s, c) => {
					const { link } = await s.createInvite(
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
					return made.person;
				});
				await w.probe("share-thing", { t: plan });
				await holder(w);
				const name = `[data-things-share-name="${partyKey(person(guest))}"]`;
				await w.shows(name);
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector(${JSON.stringify(name)}).tagName`),
					"SPAN",
					"a guest of one thing is text",
				);
				await w.shows(`[data-things-link-person="${guest}"]`);
				assert.notEqual(
					await w.page.browser.evaluate(`document.querySelector('[data-things-link-person="${guest}"]').tagName`),
					"BUTTON",
					"a link's newcomer to one thing is text",
				);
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
				const chat = await w.workspace("Chat", w.pi, ids.kind("p4.sessions.session"));
				const agents = { kind: "agent", session: ids.session(chat) } as const;
				await w.role(agents, "participant");
				await w.probe("share");
				await holder(w);
				const operator = '[data-things-role-choice="extra:p4-test-agent-kit.operator"]';
				await press(w, `[data-things-role-menu="${partyKey(agents)}"]`);
				await w.shows(`[data-things-role-popup="${partyKey(agents)}"] ${operator}`);
				await w.page.browser.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
				await w.page.browser.wait(`document.querySelector("[data-things-role-popup]") === null`);
				const kim = partyKey(person(await w.person("Kim")));
				await press(w, `[data-things-role-menu="${kim}"]`);
				await w.shows(`[data-things-role-popup="${kim}"] [data-things-role-choice="remove"]`);
				assert.ok(
					await w.gone(`[data-things-role-popup="${kim}"] ${operator}`),
					"no agents' role on a person's row",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("says, adding a session's agents outside their session, that the session goes Private (roles-1503 S2)", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-add-agent-private]")?.textContent.startsWith("Chat becomes Private")`,
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 27): Locate admits a person through a group; Share and the links open them.
		it("opens a person the reader may see through a group from Share and from the links", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const one = await w.thing("One");
				const crew = await w.store((s, c) => s.makeWorkspaceGroup({ workspace: w.team, name: "Crew" }, c));
				await w.role({ kind: "group", group: crew }, "editor");
				const kim = await w.store(async (s, c) => {
					const { link } = await s.createInvite(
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
					return made.person;
				});
				await w.probe("share-thing", { t: one });
				await holder(w);
				const share = `[data-things-share-name="${partyKey(person(kim))}"]`;
				const link = `[data-things-link-person="${kim}"]`;
				await w.shows(share);
				await w.shows(link);
				const tags = await w.page.browser.evaluate<string[]>(
					`[${[share, link].map((selector) => `document.querySelector(${JSON.stringify(selector)}).tagName`).join(", ")}]`,
				);
				assert.deepEqual(tags, ["BUTTON", "BUTTON"], "a person through Crew opens from both");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 26): the World judges a thing's row where the thing lives.
		it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
			const w = await pageWorld({ as: "admin", viewport });
			try {
				const plan = await w.thing("Plan");
				const chat = await w.workspace("Chat", w.team, ids.kind("p4.sessions.session"));
				await w.probe("share-thing", { w: chat, t: plan });
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-sheet-frame]");
				await press(w, `[data-things-add-among="agents"]`);
				await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
				await w.shows("[data-things-add-agent-private]");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// Astra, step 3 round 2 (item 29): a thing shared without being let in on is its own Invite's target, named.
		it("offers a Share-only thing as the target of its own Invite, by name", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				const kit = await w.thing("Kit", { workspace: w.pi, kind: ids.kind("p4-test-agent-kit.kit") });
				await w.probe("share-thing", { t: kit });
				await w.shows("[data-things-share-ready] [data-things-add-people]");
				await w.shows("[data-things-share-ready] [data-things-links]");
				await press(w, "[data-things-invite-open]");
				await w.page.browser.settled("[data-sheet-frame]");
				await w.page.browser.wait(
					`document.querySelector("[data-things-invite-target]")?.textContent.includes("Kit") === true`,
				);
				await press(w, "[data-things-invite-target]");
				await w.shows(`[data-things-invite-target-item="${kit}"]`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
