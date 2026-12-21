// Add access in a browser at both widths: the step reuses its Share sheet, the role picker is dismissible,
// Back returns to the preceding step, and granting a role keeps existing plugin roles.
// A warning for sharing with a session's agents on a thing from above is also tested on the phone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { eventually } from "../../../test/until.ts";
import { holder, person, pick, reads, rows } from "./share-page.ts";

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`adding to Share (${form})`, { skip: BROWSER_SKIP }, () => {
		it("reuses the Share sheet and returns to the access list on Back or save", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const name = `Kim ${"Montgomery".repeat(15)}`;
				const kim = person(await w.person(name, w.pi));
				const key = partyKey(kim);
				const add = "[data-things-add-people]";
				const step = "[data-things-add-people-sheet]";
				const list = "[data-things-share-list]";
				const { browser } = w.page;
				await w.probe("manage-share");
				await holder(w);
				await browser.settled('[data-things-manage="share"]');
				await browser.evaluate('document.querySelector("[data-sheet-frame]").dataset.testShareFrame = "original"');
				await press(w, add);
				await w.shows(`[data-test-share-frame="original"] ${step}`);
				assert.equal(await browser.evaluate('document.querySelectorAll("[data-sheet-frame]").length'), 1);
				assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(list)}) === null`), true);
				assert.equal(await browser.evaluate('document.querySelector("[data-things-add-role]") === null'), true);
				if (!viewport.phone) {
					const [people, groups, agents] = await Promise.all([
						browser.box('[data-things-recipient-tab="people"]'),
						browser.box('[data-things-recipient-tab="groups"]'),
						browser.box('[data-things-recipient-tab="agents"]'),
					]);
					assert.ok(Math.abs(groups.x - people.x - people.width) < 0.5, "no gap between People and Groups");
					assert.ok(Math.abs(agents.x - groups.x - groups.width) < 0.5, "no gap between Groups and Agents");
					await browser.call("Input.dispatchMouseEvent", {
						type: "mouseMoved",
						x: groups.x + 2,
						y: groups.y + groups.height / 2,
					});
					assert.equal(
						await browser.evaluate(`(() => {
							const tab = document.querySelector('[data-things-recipient-tab="groups"]');
							const width = parseFloat(getComputedStyle(tab, "::after").width);
							return tab.matches(":hover") && Math.abs(width - tab.getBoundingClientRect().width) < 0.5;
						})()`),
						true,
						"hovering the tab padding underlines its full width",
					);
				}
				await press(w, `[data-things-pick="${key}"]`);
				await w.shows("[data-things-add-recipient]");
				assert.equal(await browser.evaluate('document.querySelector("[data-things-picker]") === null'), true);
				await w.shows('[data-things-add-role="participant"]');
				assert.equal(await browser.text("[data-things-add-go]"), "Grant access");
				assert.equal(await browser.text("[data-things-add-recipient]"), name);
				assert.equal(
					await browser.evaluate(`(() => {
						const recipient = document.querySelector("[data-things-add-recipient]");
						return recipient.scrollWidth <= recipient.clientWidth;
					})()`),
					true,
					"the full recipient name wraps within the sheet",
				);
				if (viewport.phone) {
					// The role is a phone's row (48 px); Back and Grant access are buttons at Elanor's size, a phone touch
					// target of at least 24 px (page.md).
					const role = await browser.box("[data-things-add-role]");
					assert.ok(role.width >= 48 && role.height >= 48, "role has a 48 px touch target");
					for (const control of ["back", "go"]) {
						const { width, height } = await browser.box(`[data-things-add-${control}]`);
						assert.ok(width >= 24 && height >= 24, `${control} has a 24 px touch target`);
					}
				}
				const trigger = '[data-things-add-role] [role="combobox"]';
				await press(w, trigger);
				await w.shows('[data-open] [data-pick-option="participant"][aria-selected="true"]');
				assert.ok(await w.gone("[data-pick-sheet]"));
				await browser.escape();
				await browser.wait(`document.activeElement?.matches('${trigger}[aria-expanded="false"]')`);
				await w.shows(`[data-test-share-frame="original"] ${step}`);
				await press(w, "[data-things-add-back]");
				await w.shows('[data-things-recipient-tab="people"]');
				await press(w, "[data-things-add-back]");
				await w.shows(list);
				assert.equal(await browser.evaluate(`document.activeElement.matches(${JSON.stringify(add)})`), true);
				assert.equal(await rows(w, kim), "pi editor");

				await press(w, add);
				await press(w, `[data-things-pick="${key}"]`);
				await pick(w, "[data-things-add-role]", "editor");
				await press(w, "[data-things-add-go]");
				await w.shows(`[data-test-share-frame="original"] ${list}`);
				await reads(w, key, "Editor");
				assert.equal(await rows(w, kim), "pi editor, team editor");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("Back clears the recipient and lets a search with no matches be cleared", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const anna = await w.person("Anna");
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-things-add-people-sheet]");
				await press(w, `[data-things-pick="${partyKey({ kind: "person", person: anna })}"]`);
				await w.page.browser.wait(`!document.querySelector("[data-things-add-go]").disabled`);
				await press(w, "[data-things-add-back]");
				await w.page.browser.type("[data-things-picker-query]", "Nobody matches");
				await w.shows("[data-things-picker-none]");
				await w.page.browser.wait(`document.querySelector("[data-things-add-go]") === null`);
				await press(w, '[aria-label="Clear recipient search"]');
				assert.equal(
					await w.page.browser.evaluate('document.querySelector("[data-things-picker-query]").value'),
					"",
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("keeps a listed party's plugin roles when Add people gives it another rung", async () => {
			const w = await pageWorld({
				as: "admin",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/agent-kit"],
			});
			try {
				await w.thing("Kit", { kind: ids.kind("roam-test-agent-kit.kit") });
				const chat = await w.workspace("Chat", w.pi, ids.kind("pi.sessions.session"));
				const party = { kind: "agent", session: ids.session(chat) } as const;
				const operator = "roam-test-agent-kit.operator";
				await w.store((store, ctx) =>
					store.setRole(
						{ workspace: w.team, party, role: "participant", extras: [operator], source: BY, by: BY },
						ctx,
					),
				);
				await w.probe("share");
				await holder(w);
				await w.shows(`[data-things-share-row="${partyKey(party)}"]`);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-things-add-people-sheet]");
				await press(w, '[data-things-recipient-tab="agents"]');
				await press(w, '[data-things-picker-place=""]');
				await press(w, `[data-things-pick="${partyKey(party)}"]`);
				await pick(w, "[data-things-add-role]", "editor");
				await press(w, "[data-things-add-go]");
				const row = await eventually(
					() =>
						w.store(async (store, ctx) =>
							(await store.rolesAt(w.team, ctx)).find((each) => partyKey(each.party) === partyKey(party)),
						),
					(found) => found?.role === "editor",
				);
				assert.deepEqual(row?.extras, [operator], "the plugin role stays");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("searches session titles across workspaces and goes Back one step at a time", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const sessionKind = ids.kind("pi.sessions.session");
				const shared = await w.workspace("Check the rollout", w.team, sessionKind);
				const first = await w.workspace("Check the rollout", w.team, sessionKind);
				const other = await w.workspace("Releases", w.pi);
				const name =
					"Check the rollout plan for the new onboarding flow and review any follow-up items before the team meeting";
				const second = await w.workspace(name, other, sessionKind);
				const button = (session: string) =>
					`[data-things-pick="${partyKey({ kind: "agent", session: ids.session(session) })}"]`;
				const { browser } = w.page;
				await w.probe("manage-share", { w: shared });
				await holder(w);
				await press(w, "[data-things-add-people]");
				await press(w, '[data-things-recipient-tab="agents"]');
				await w.shows(`[data-things-picker-place="${other}"]`);
				await browser.type("[data-things-picker-query]", "Check the rollout");
				await w.shows(button(first));
				await w.shows(button(second));
				assert.equal(await w.gone(button(shared)), true, "search omits the session being shared");
				assert.match(await browser.text(button(first)), /Started /, "a session shows its creation time");
				await press(w, '[aria-label="Clear recipient search"]');
				await press(w, `[data-things-picker-place="${w.team}"]`);
				await w.shows(button(first));
				assert.equal(await w.gone(button(shared)), true, "workspace browsing omits the session being shared");
				await press(w, "[data-things-add-back]");
				await press(w, `[data-things-picker-place="${other}"]`);
				await w.shows(button(second));
				assert.equal(await w.gone(button(first)), true, "the workspace shows only its own sessions");
				await press(w, button(second));
				await w.shows("[data-things-add-role]");
				assert.ok((await browser.text("[data-things-add-recipient]")).startsWith(name));
				assert.equal(await browser.text("[data-things-add-go]"), "Grant access");
				assert.equal(await browser.text("[data-things-add-back]"), "Back to sessions");
				await press(w, "[data-things-add-back]");
				await w.shows(button(second));
				assert.equal(await browser.text("[data-things-add-back]"), "Back to workspaces");
				await press(w, "[data-things-add-back]");
				await w.shows(`[data-things-picker-place="${other}"]`);
				assert.equal(await browser.text("[data-things-add-back]"), "Back to Share");
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});

		// The World judges the grant where the thing lives, not where the person opens it.
		if (viewport.phone)
			it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
				try {
					const plan = await w.thing("Plan", { kind: DocumentKind.name });
					const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
					await w.probe("share-thing", { w: chat, t: plan });
					await holder(w);
					await press(w, "[data-things-add-people]");
					await w.page.browser.settled("[data-sheet-frame]");
					await press(w, '[data-things-recipient-tab="agents"]');
					await press(w, `[data-things-picker-place="${w.team}"]`);
					await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
					await w.shows("[data-things-add-agent-private]");
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});
	});
}
