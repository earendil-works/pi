// Share's names and parties (ERNDL-1503 step 3, review round 1: Astra 7 and should 3, roles-1503 S2), in a browser
// at both widths: a party no page of here admits is plain text (a guest of one thing, a link's newcomer to one
// thing); More roles offers an agents' role on an agents' row only; adding a session's agents outside their session
// says the session goes Private. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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
	});
}
