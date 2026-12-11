// A group page's manager acts (`group-view.tsx`) in a browser, on the real store, at a phone's width and a desktop's:
// the name renamed in place (Enter saves; an Editor of the place has no rename); a workspace-managed group's own Admin
// (no owner) renames it, invites with its role there and deletes it; Invite link opens the invite sheet with the group
// and its role at the place chosen, and the link made shows under it as an open link joining the group, revoked from
// its sheet; Delete asks first, then the place it was seen from opens, the group gone with its role row and its members
// kept. Invite link waits, disabled, for the group's role at the managing place (seen from a place below, that answer
// comes on its own), so a link never starts from a role the group doesn't have; an open invite sheet names its group as
// it is renamed. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it, mock } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE, pageWorld } from "@earendil-works/p4/v1/testing";
import { World } from "../../../src/things/world.ts";
import { press, THINGS_PROBE } from "../../../test/page-tools.ts";
import { withKids } from "./group-page.ts";

for (const [look, viewport] of [
	["phone", PHONE],
	["desktop", DESKTOP],
] as const) {
	describe(`a group's manager, ${look}`, { skip: BROWSER_SKIP }, () => {
		it("renames the group in place; an Editor here can't", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const { kids } = await withKids(w);
				await w.probe("group", { g: kids });
				await press(w, "[data-things-group] [data-things-rename-open]");
				await w.page.browser.type("[data-things-rename]", " club");
				await w.page.browser.enter();
				await w.page.browser.wait(
					`document.querySelector("[data-things-group] [data-things-name]")?.textContent === "Kids club"`,
				);
				assert.equal((await w.store((store, ctx) => store.group(kids, ctx)))?.name, "Kids club");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
			const editor = await pageWorld({ plugins: [THINGS_PROBE], viewport });
			try {
				const { kids } = await withKids(editor);
				await editor.probe("group", { g: kids });
				await editor.shows("[data-things-group] [data-things-name]");
				assert.ok(await editor.gone("[data-things-rename-open]"), "no rename for a reader");
				assert.ok(await editor.gone("[data-things-group-invite]"), "no Invite link for a reader");
				assert.ok(await editor.gone("[data-things-group-delete]"), "no Delete for a reader");
			} finally {
				await editor.close();
			}
		});

		it("makes an invite link into the group with its role here, lists it, and revokes it", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const { kids } = await withKids(w);
				await w.probe("group", { g: kids });
				await press(w, `[data-things-group-invite="${w.team}"]`);
				// Kids is an Editor in Team: the sheet starts there, joining Kids.
				await w.shows(`[data-things-invite="${w.team}"] [data-things-invite-group="${kids}"]`);
				await w.shows(`[data-things-invite="${w.team}"] [data-things-invite-role="editor"]`);
				await press(w, "[data-things-invite-go]");
				await w.shows("[data-things-invite-url]");
				await w.page.browser.escape();
				await w.page.browser.wait(`document.querySelector("[data-things-invite]") === null`);
				await w.shows(`[data-things-group] [data-things-links="${w.team}"] [data-things-link]`);
				await press(w, `[data-things-links="${w.team}"] [data-things-link]`);
				await press(w, "[data-things-link-revoke]");
				await press(w, "[data-things-revoke] [data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector("[data-things-link]") === null`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("a workspace-managed group's Admin there (no owner) renames it, invites with its role there, and deletes it", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "admin", viewport });
			try {
				const kids = await w.store((store, ctx) =>
					store.makeWorkspaceGroup({ workspace: w.team, name: "Kids" }, ctx),
				);
				await w.role({ kind: "group", group: kids }, "editor");
				await w.probe("group", { g: kids });
				await press(w, "[data-things-group] [data-things-rename-open]");
				await w.page.browser.type("[data-things-rename]", " club");
				await w.page.browser.enter();
				await w.page.browser.wait(
					`document.querySelector("[data-things-group] [data-things-name]")?.textContent === "Kids club"`,
				);
				await press(w, `[data-things-group-invite="${w.team}"]`);
				await w.shows(`[data-things-invite="${w.team}"] [data-things-invite-group="${kids}"]`);
				await w.shows(`[data-things-invite="${w.team}"] [data-things-invite-role="editor"]`);
				await press(w, "[data-things-invite-go]");
				await w.shows("[data-things-invite-url]");
				await w.page.browser.escape();
				await w.shows(`[data-things-links="${w.team}"] [data-things-link]`);
				await press(w, "[data-things-group-delete]");
				await press(w, "[data-things-group-delete-confirm] [data-things-confirm-go]");
				await w.page.browser.wait(`document.querySelector("[data-tab]")?.dataset.tab === "workspace"`);
				assert.equal(await w.store((store, ctx) => store.group(kids, ctx)), undefined, "the group is gone");
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});

		it("deletes the group after asking, then opens the place; its role row goes, its member stays", async () => {
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport });
			try {
				const { kids, leo } = await withKids(w);
				await w.probe("group", { g: kids });
				await press(w, "[data-things-group-delete]");
				await w.shows("[data-things-group-delete-confirm]");
				// The question counts the members it knows: Leo, kept in the Pi.
				assert.match(
					await w.page.browser.evaluate(
						`document.querySelector("[data-things-group-delete-confirm]").textContent`,
					),
					/Its member leaves Kids and stays in this Pi/,
					"Delete asks with the members it read",
				);
				await press(w, "[data-things-group-delete-confirm] [data-things-confirm-go]");
				// The probe's tab host takes the place's target in the group's stead (a page's host opens its Settings).
				await w.page.browser.wait(`document.querySelector("[data-tab]")?.dataset.tab === "workspace"`);
				const [group, member, roles] = await w.store(async (store, ctx) => [
					await store.group(kids, ctx),
					await store.person(leo, ctx),
					await store.rolesOf({ kind: "group", group: kids }, ctx),
				]);
				assert.equal(group, undefined, "the group is gone");
				assert.equal(member?.name, "Leo", "its member stays");
				assert.deepEqual(roles, []);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}

describe("a group's Invite link", { skip: BROWSER_SKIP }, () => {
	it("waits for the group's role at the managing place: a link never starts from a role it doesn't have (Astra)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		// Holds back the managing place's Locate of the group alone (the page below answers its own at once).
		const release = Promise.withResolvers<void>();
		const attach = World.prototype.attachValue;
		const held = mock.method(
			World.prototype,
			"attachValue",
			async function (this: World, ...args: Parameters<typeof attach>) {
				const [source] = args;
				if (source.kind === "locate" && source.group !== undefined && source.workspace === w.team)
					await release.promise;
				return attach.apply(this, args);
			},
		);
		try {
			const below = await w.workspace("Downstairs", w.team);
			const kids = await w.store((store, ctx) => store.makeWorkspaceGroup({ workspace: w.team, name: "Kids" }, ctx));
			await w.role({ kind: "group", group: kids }, "editor");
			await w.probe("group", { w: below, g: kids });
			await w.shows(`[data-things-group-invite="${w.team}"][disabled]`);
			release.resolve();
			await w.page.browser.wait(
				`document.querySelector('[data-things-group-invite="${w.team}"]')?.disabled === false`,
			);
			await press(w, `[data-things-group-invite="${w.team}"]`);
			await w.shows(`[data-things-invite="${w.team}"] [data-things-invite-role="editor"]`);
			await press(w, "[data-things-invite-go]");
			await w.shows("[data-things-invite-url]");
			await w.page.browser.escape();
			await press(w, `[data-things-links="${w.team}"] [data-things-link]`);
			assert.match(
				await w.page.browser.evaluate(`document.querySelector("[data-things-link-sheet]").textContent`),
				/Editor/,
				"the link gives the group's role at the managing place",
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			release.resolve();
			held.mock.restore();
			await w.close();
		}
	});

	it("names its group in the open sheet as it is renamed, keeping the pick (Astra)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner" });
		try {
			const { kids } = await withKids(w);
			await w.probe("group", { g: kids });
			await press(w, `[data-things-group-invite="${w.team}"]`);
			await w.shows(`[data-things-invite-group="${kids}"]`);
			await w.store((store, ctx) => store.renameGroup({ group: kids, name: "Children" }, ctx));
			await w.page.browser.wait(
				`document.querySelector('[data-things-invite-group="${kids}"]')?.textContent.includes("Children")`,
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
