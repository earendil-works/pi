// Add access in a browser at both widths: the step reuses its Share sheet, the role picker is dismissible,
// changing the recipient clears the choice, and granting a role keeps existing plugin roles.
// A warning for sharing with a session's agents on a thing from above is also tested on the phone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { partyKey } from "@earendil-works/p4/v1";
import { NotesKind } from "@earendil-works/p4/v1/notes";
import { BROWSER_SKIP, DESKTOP, ids, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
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
				await press(w, `[data-things-pick="${key}"]`);
				await w.shows("[data-things-add-recipient]");
				assert.equal(await browser.evaluate('document.querySelector("[data-things-picker]") === null'), true);
				await w.shows('[data-things-add-role="viewer"]');
				assert.equal(await browser.text("[data-things-add-go]"), `Add ${name} as Viewer`);
				assert.equal(
					await browser.evaluate(`(() => {
						const button = document.querySelector("[data-things-add-go]");
						return button.scrollWidth <= button.clientWidth;
					})()`),
					true,
					"the full grant fits even with a long name",
				);
				if (viewport.phone) {
					for (const control of ["back", "change", "role", "go"]) {
						const { width, height } = await browser.box(`[data-things-add-${control}]`);
						assert.ok(width >= 48 && height >= 48, `${control} has a 48 px touch target`);
					}
				}
				await press(w, "[data-things-add-role]");
				await w.shows('[data-pick-option="editor"]');
				await browser.escape();
				await browser.wait('document.querySelector("[data-pick-option]") === null');
				await w.shows(`[data-test-share-frame="original"] ${step}`);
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

		it("clears the recipient on Change and lets a search with no matches be cleared", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const anna = await w.person("Anna");
				await w.probe("share");
				await holder(w);
				await press(w, "[data-things-add-people]");
				await w.page.browser.settled("[data-things-add-people-sheet]");
				await press(w, `[data-things-pick="${partyKey({ kind: "person", person: anna })}"]`);
				await w.page.browser.wait(`!document.querySelector("[data-things-add-go]").disabled`);
				await press(w, "[data-things-add-change]");
				await w.page.browser.type("[data-things-picker-query]", "Nobody matches");
				await w.shows("[data-things-picker-none]");
				await w.page.browser.wait(`document.querySelector("[data-things-add-go]").disabled`);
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
				await w.thing("Kit", { kind: ids.kind("p4-test-agent-kit.kit") });
				const chat = await w.workspace("Chat", w.pi, ids.kind("pi.sessions.session"));
				const party = { kind: "agent", session: ids.session(chat) } as const;
				const operator = "p4-test-agent-kit.operator";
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

		// The World judges the grant where the thing lives, not where the person opens it.
		if (viewport.phone)
			it("warns, adding a session's agents to a thing from above opened in that session, that it goes Private", async () => {
				const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
				try {
					const plan = await w.thing("Plan", { kind: NotesKind.name });
					const chat = await w.workspace("Chat", w.team, ids.kind("pi.sessions.session"));
					await w.probe("share-thing", { w: chat, t: plan });
					await holder(w);
					await press(w, "[data-things-add-people]");
					await w.page.browser.settled("[data-sheet-frame]");
					await press(w, `[data-things-pick="${partyKey({ kind: "agent", session: ids.session(chat) })}"]`);
					await w.shows("[data-things-add-agent-private]");
					assert.deepEqual(w.page.browser.errors, []);
				} finally {
					await w.close();
				}
			});
	});
}
