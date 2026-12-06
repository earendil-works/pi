// Super Admin's tree on a desktop, a workspace node dragged onto another (admin-tree.tsx over `useWorkspaceDrag` and
// `useMoveDrop`; target §21): the target marked (allowed, or refused where it may not go: below itself, without the
// reader's Link there), a node dragged only where its parent grants Link, a hovered node opened, a move that takes
// nothing made at once with the notice at the top of the tree and its Undo moving it back, one that takes something
// opening the move's dialog there. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { adminPage, gone, PAINTED, press, shows } from "./admin-page.ts";

/** The centre of the first element `selector` matches on `page`. */
async function centre(page: OpenedPage, selector: string): Promise<{ x: number; y: number }> {
	const box = await page.browser.box(selector);
	return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}

describe("Super Admin's tree: moving a workspace by drag and drop", { skip: BROWSER_SKIP }, () => {
	it("drops Family onto Coding, opened by hovering, moves it at once and Undo moves it back (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			const parentOf = (workspace: WorkspaceId) =>
				writes.store(
					async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items[0]?.parent,
				);
			await page.open("/?app=@earendil-works/p4-admin.app");
			await shows(page, `[data-admin-node='${world.coding}']`);
			const to = await centre(page, `[data-admin-node='${world.coding}']`);
			await page.browser.drag(`[data-admin-node='${world.family}']`, to.x, to.y, async () => {
				await shows(
					page,
					`[data-things-drop-target='${world.coding}'][data-things-drop='allowed'][data-things-drop-over]`,
				);
				// Hovered a while: Coding opens.
				await shows(page, `[data-admin-content='${world.coding}']`);
			});
			await shows(page, "[data-admin-tree] [data-things-moved]");
			await eventually(
				() => parentOf(world.family),
				(parent) => parent === world.coding,
			);
			await press(page, "[data-things-moved-undo]");
			await eventually(
				() => parentOf(world.family),
				(parent) => parent === world.pi,
			);
		});
	});

	it("marks where a workspace may not go, and a drop there moves nothing (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await shows(page, `[data-admin-node='${world.p3}']`);
			const to = await centre(page, `[data-admin-node='${world.p3}']`);
			// Coding onto p3, below it: refused.
			await page.browser.drag(`[data-admin-node='${world.coding}']`, to.x, to.y, () =>
				shows(page, `[data-things-drop-target='${world.p3}'][data-things-drop='refused']`),
			);
			await page.browser.evaluate(PAINTED);
			assert.ok(await gone(page, "[data-things-moved]"));
			assert.ok(await gone(page, "[data-things-move]"));
			const parent = await writes.store(
				async (store, ctx) =>
					(await store.workspaces.one.page({ workspace: world.coding }, 1, ctx)).items[0]?.parent,
			);
			assert.equal(parent, world.pi);
		});
	});

	it("drags only what the parent's Link lets move, onto where the reader has Link (desktop)", async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
			const leo = { kind: "person", person: world.person.leo } as const;
			await writes.tick(world.coding, "link", { party: leo, workspace: world.coding });
			await page.open("/?app=@earendil-works/p4-admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await shows(page, `[data-admin-node='${world.p3}']`);
			const family = await centre(page, `[data-admin-node='${world.family}']`);
			// p3 moves by Link in Coding; Family, without Link there, is no place for it.
			await page.browser.drag(`[data-admin-node='${world.p3}']`, family.x, family.y, async () => {
				await shows(page, `[data-things-drop-target='${world.family}'][data-things-drop]`);
				assert.equal(
					await page.browser.evaluate(
						`document.querySelector("[data-things-drop-target='${world.family}']").dataset.thingsDrop`,
					),
					"refused",
					"Family, without Leo's Link there, is no place for p3",
				);
			});
			// Coding, without Link in Pi, doesn't drag at all.
			await page.browser.drag(`[data-admin-node='${world.coding}']`, family.x, family.y, async () => {
				await page.browser.evaluate(PAINTED);
				assert.ok(await gone(page, "[data-things-drop]"), "Coding doesn't drag without Link in Pi");
			});
			await page.browser.evaluate(PAINTED);
			assert.ok(await gone(page, "[data-things-moved]"));
		});
	});

	it("opens the move's dialog at the top of the tree for a drop that takes something (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/?app=@earendil-works/p4-admin.app`);
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await press(page, `[data-admin-toggle='${world.p3}']`);
			await shows(page, `[data-admin-node='${world.deploy}']`);
			const to = await centre(page, `[data-admin-node='${world.family}']`);
			// Deploy fix leaves p3, whose Plan stops coming to it: the dialog says so before anything moves.
			await page.browser.drag(`[data-admin-node='${world.deploy}']`, to.x, to.y, () =>
				shows(page, `[data-things-drop-target='${world.family}'][data-things-drop-over]`),
			);
			await shows(page, "[data-things-move], [data-things-moved]");
			assert.ok(await gone(page, "[data-things-moved]"), "a drop that takes something: the dialog, no move at once");
			await shows(page, `[data-things-move='${world.deploy}']`);
			await page.browser.wait(
				`document.querySelector("[data-things-move-lost]")?.textContent.includes("Plan") === true`,
			);
		});
	});
});
