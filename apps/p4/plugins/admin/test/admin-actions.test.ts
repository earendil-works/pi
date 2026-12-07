// Super Admin's actions (admin-actions.tsx): each shows exactly when its member is granted and its row allows it, and
// calls its method: Rename, Archive and Restore (the row moving live), Delete with its confirm, Remove from here with a
// `last_link` refusal asking again with Delete and the answer shown, New opening what it made in its tab (from a
// phone's child row too), a fixed thing Rename only, Make group, Invite and Who may called, an archived tab Not
// available, Move to by the parent's Link opening the move's dialog (from a phone's sheet too); right click on a
// desktop, a long press's sheet on a phone.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, ThisDevice, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { SessionDefaultsKind, SessionWorkspace } from "../../sessions/contract.ts";
import { adminPage, gone, press, shows } from "./admin-page.ts";

/** The ids of the actions the open menu offers. */
const OFFERED = `[...document.querySelectorAll([
	"[data-admin-menu] [data-admin-action]",
	"[data-admin-context-menu] [data-admin-action]",
	"[data-admin-sheet] [data-admin-action]",
].join())].map((item) => item.dataset.adminAction)`;

/** The ⋯ button of the row holding `selector`, as an expression. */
const moreOf = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.parentElement.querySelector("[data-admin-more]")`;

/**
 * Waits until the row holding `selector` has its actions (its ⋯, a right click's menu, a long press's sheet): they come
 * with the row's own hold, and a row shows its name from its parent's list first.
 */
async function actionsOf(page: OpenedPage, selector: string): Promise<void> {
	await page.browser.wait(`${moreOf(selector)} != null`);
}

/** Opens the ⋯ menu of the row holding `selector`. */
async function menuOf(page: OpenedPage, selector: string): Promise<void> {
	await actionsOf(page, selector);
	await page.browser.evaluate(`${moreOf(selector)}.click()`);
	await page.browser.wait(`${OFFERED}.length > 0`);
}

/** Picks action `id` in the open menu or sheet. */
function pick(page: OpenedPage, id: string): Promise<void> {
	return press(page, `[data-admin-menu] [data-admin-action='${id}'], [data-admin-sheet] [data-admin-action='${id}']`);
}

/** Types `text` into the name dialog and saves. */
async function saveName(page: OpenedPage, text: string): Promise<void> {
	await shows(page, "[data-admin-name]");
	// The name selected, then typed over, as a person replaces it.
	await page.browser.evaluate(
		`(() => { const input = document.querySelector("[data-admin-name]"); input.focus(); input.select(); })()`,
	);
	await page.browser.call("Input.insertText", { text });
	await press(page, "[data-admin-save]");
}

describe("Super Admin's actions", { skip: BROWSER_SKIP }, () => {
	it("offers the owner every workspace action, and Pi none of its parent's (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.coding}']`);
			assert.deepEqual(await page.browser.evaluate(OFFERED), [
				"open",
				"new",
				"rename",
				"move",
				"archive",
				"delete",
				"whoMay",
				"invite",
				"makeGroup",
			]);
			await page.browser.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
			await page.browser.wait(`${OFFERED}.length === 0`);
			await menuOf(page, `[data-admin-node='${world.pi}']`);
			assert.deepEqual(
				await page.browser.evaluate(OFFERED),
				["open", "new", "rename", "whoMay", "invite", "makeGroup"],
				"Pi offers none of its parent's actions",
			);
		});
	});

	it("makes a thing with New, its tab opened once its row shows (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "new");
			await press(page, `[data-things-add-thing][data-things-held] [data-things-make="p4.notes.notes"]`);
			await press(page, "[data-things-make-go]");
			await page.browser.wait(`location.pathname.startsWith("/-/t.${world.family}.")`);
			await shows(page, "[data-admin-tab-view='p4.notes.notes']");
			await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
		});
	});

	it("offers a Viewer only what his presence gives (desktop)", async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world, writes) => {
			await writes.role({ kind: "person", person: world.person.leo }, "viewer", { workspace: world.coding });
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.coding}']`);
			assert.deepEqual(await page.browser.evaluate(OFFERED), ["open", "whoMay"]);
		});
	});

	it("renames, archives and restores a workspace, the row moving live (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "rename");
			await saveName(page, "Home");
			await page.browser.wait(
				`document.querySelector("[data-admin-node='${world.family}']")?.textContent === "Home"`,
			);
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "archive");
			await page.browser.wait(`document.querySelector("[data-admin-node='${world.family}']") === null`);
			await press(page, `[data-admin-fold='archived.${world.pi}']`);
			await shows(page, `[data-admin-archived-row='${world.family}']`);
			await menuOf(page, `[data-admin-archived-row='${world.family}']`);
			assert.deepEqual(await page.browser.evaluate(OFFERED), ["restore", "delete"]);
			await pick(page, "restore");
			await shows(page, `[data-admin-node='${world.family}']`);
		});
	});

	it("deletes a workspace after its confirm, which names no counts (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "delete");
			await shows(page, "[data-admin-confirm]");
			const text = await page.browser.evaluate<string>(`document.querySelector("[data-admin-confirm]").innerText`);
			assert.match(text, /Delete “Family”\? It goes with everything in it/);
			await press(page, "[data-admin-confirm-yes]");
			await page.browser.wait(`document.querySelector("[data-admin-node='${world.family}']") === null`);
		});
	});

	it("opens a thing New made from a phone's child row in its tab, whichever level shows (phone)", async () => {
		// Astra, ERNDL-1274 round 1, must 4.
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "new");
			await press(page, `[data-things-add-thing][data-things-held] [data-things-make="p4.notes.notes"]`);
			await press(page, "[data-things-make-go]");
			await page.browser.wait(`location.pathname.startsWith("/-/t.${world.family}.")`);
			await shows(page, "[data-admin-tab-view='p4.notes.notes']");
		});
	});

	it("offers a fixed thing Rename and no Remove or Delete (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP, plugins: ["test/plugins/fixed-probe"] },
			async (page, world, writes) => {
				const crew = await writes.workspace("Crew", world.coding, ids.kind("p4-test-fixed-probe.crew"));
				await page.open("/?app=p4.admin.app");
				await press(page, `[data-admin-toggle='${world.coding}']`);
				await press(page, `[data-admin-toggle='${crew}']`);
				await shows(page, `[data-admin-things='${crew}'] [data-admin-lock]`);
				await menuOf(page, `[data-admin-things='${crew}'] [data-admin-lock]`);
				assert.deepEqual(await page.browser.evaluate(OFFERED), ["open", "rename", "whoMay"]);
			},
		);
	});

	it("calls Make group, Invite and Who may (desktop)", async () => {
		// Opus, ERNDL-1274 round 1, should 6: each action called, not only offered.
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "makeGroup");
			await saveName(page, "Cousins");
			await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			// Made, managed by Family, with no role row yet (Share gives it one).
			await eventually(
				() =>
					writes.store(async (store, ctx) =>
						(await store.groups.all.page({}, 100, ctx)).items.filter(({ name }) => name === "Cousins"),
					),
				(groups) =>
					groups.length === 1 &&
					JSON.stringify(groups[0]!.managedBy) === JSON.stringify({ kind: "workspace", workspace: world.family }),
			);
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "invite");
			await shows(page, "[data-sheet-frame]");
			await page.browser.back();
			await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "whoMay");
			await shows(page, "[data-things-manage='share']");
		});
	});

	it("shows an archived tab Not available and moves its node into the Archived fold (desktop)", async () => {
		// Opus, ERNDL-1274 round 1, should 6 (the issue's trace, step 7).
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open(`/-/w.${world.family}~settings?app=p4.admin.app`);
			await shows(page, "[data-admin-tab-settings]");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "archive");
			await shows(page, "[data-admin-not-available]");
			await page.browser.wait(`document.querySelector("[data-admin-node='${world.family}']") === null`);
			await press(page, `[data-admin-fold='archived.${world.pi}']`);
			await shows(page, `[data-admin-archived-row='${world.family}']`);
		});
	});

	it("moves a workspace with Move to, offered by Link in its parent only (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world, writes) => {
			await page.open("/?app=p4.admin.app");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "move");
			await shows(page, `[data-things-move='${world.family}']`);
			await press(page, `[data-things-move-destination='${world.coding}']`);
			await press(page, "[data-things-move-confirm]");
			await page.browser.wait(`document.querySelector("[data-admin-node='${world.family}']") === null`);
			const parent = await writes.store(
				async (store, ctx) =>
					(await store.workspaces.one.page({ workspace: world.family }, 1, ctx)).items[0]?.parent,
			);
			assert.equal(parent, world.coding);
		});
	});

	it("offers Move where the parent gives it (Leo an Editor of Coding), not to Coding itself (no Move in Pi) (desktop)", async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await press(page, `[data-admin-toggle='${world.coding}']`);
			await menuOf(page, `[data-admin-node='${world.p3}']`);
			assert.ok((await page.browser.evaluate<string[]>(OFFERED)).includes("move"), "Move in Coding moves p3");
			await page.browser.evaluate(`document.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" }))`);
			await page.browser.wait(`${OFFERED}.length === 0`);
			await menuOf(page, `[data-admin-node='${world.coding}']`);
			assert.ok(!(await page.browser.evaluate<string[]>(OFFERED)).includes("move"), "no Move in Pi: Coding stays");
		});
	});

	it("opens the move's dialog from a long press's sheet, and drags nothing (phone)", async () => {
		await adminPage("anna", { viewport: PHONE }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await shows(page, `[data-admin-node='${world.family}']`);
			assert.ok(await gone(page, "[data-things-drop-target]"), "a phone's rows are no drop targets");
			await menuOf(page, `[data-admin-node='${world.family}']`);
			await pick(page, "move");
			await shows(page, `[data-things-move='${world.family}']`);
		});
	});

	it("opens the actions on a right click (desktop)", async () => {
		await adminPage("anna", { viewport: DESKTOP }, async (page, world) => {
			await page.open("/?app=p4.admin.app");
			await actionsOf(page, `[data-admin-node='${world.coding}']`);
			await page.browser.evaluate(`(() => {
				const node = document.querySelector("[data-admin-node='${world.coding}']");
				const { x, y } = node.getBoundingClientRect();
				node.dispatchEvent(new MouseEvent("contextmenu", {
					bubbles: true, cancelable: true, clientX: x + 4, clientY: y + 4, button: 2,
				}));
			})()`);
			await page.browser.wait(
				`document.querySelectorAll("[data-admin-context-menu] [data-admin-action]").length > 0`,
			);
		});
	});

	it("opens the actions as a sheet on a long press, Back closing it first (phone)", async () => {
		await adminPage(
			"anna",
			{ viewport: PHONE },
			async (page, world) => {
				await page.open("/?app=p4.admin.app");
				await actionsOf(page, `[data-admin-node='${world.coding}']`);
				// The owner's Plugins row comes once the page knows Anna owns Pi, above the rows: the touch is aimed after it.
				await shows(page, "[data-admin-plugins-node]");
				const before = await page.browser.evaluate<string>("location.href");
				const { x, y } = await page.browser.evaluate<{ x: number; y: number }>(`(() => {
					const node = document.querySelector("[data-admin-node='${world.coding}']");
					const { x, y, width, height } = node.getBoundingClientRect();
					return { x: x + width / 2, y: y + height / 2 };
				})()`);
				await page.browser.call("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x, y }] });
				await shows(page, "[data-admin-sheet]");
				await page.browser.call("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
				// The press opened the sheet only: no level was entered.
				assert.equal(await page.browser.evaluate<string>("location.href"), before);
				assert.ok((await page.browser.evaluate<string[]>(OFFERED)).includes("rename"));
				await page.browser.back();
				await page.browser.wait(`document.querySelector("[data-admin-sheet]") === null`);
				assert.equal(await page.browser.evaluate<string>("location.href"), before);
			},
			"sheet-phone",
		);
	});
});

// Astra, ERNDL-1343 round 1: the dialog was the node's, and the node leaves its level when the move commits.
describe("Super Admin's Move to after the move", { skip: BROWSER_SKIP }, () => {
	it("keeps its failed follow-up visible after the node leaves the level (desktop)", async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, w, writes) => {
			const dev = await page.server.host.get(OneThing, { kind: ThisDevice.name }, context);
			const machine = await until(dev.thing, (id) => id !== "", context);
			const session = await writes.workspace("S", w.coding, SessionWorkspace.name);
			const defaults = { model: null, location: { machine, folder: "/target" }, shared: true, opensWith: null };
			await writes.store((store, ctx) =>
				store.make(
					{
						kind: SessionDefaultsKind.name,
						workspace: w.family,
						name: "New folder",
						input: { defaults },
						by: { kind: "plugin", plugin: ids.plugin("test.maker") },
					},
					ctx,
				),
			);
			// Leo, an Editor of Coding and Family: Move at both ends, Configure on the session's agent.
			await page.open("/?app=p4.admin.app");
			await press(page, `[data-admin-toggle='${w.coding}']`);
			await menuOf(page, `[data-admin-node='${session}']`);
			await pick(page, "move");
			await press(page, "[data-things-move-up]");
			await press(page, `[data-things-move-destination='${w.family}']`);
			await shows(page, '[data-things-move-option="followFolder"][data-checked]');
			// The machine hidden at Family after the offer (no Use there): the step after the move is refused.
			await writes.hide({ kind: "thing", thing: machine }, w.family);
			await press(page, "[data-things-move-confirm]");
			await page.browser.wait(`document.querySelector("[data-admin-node='${session}']") === null`);
			const parent = await writes.store(
				async (store, ctx) => (await store.workspaces.one.page({ workspace: session }, 1, ctx)).items[0]?.parent,
			);
			assert.equal(parent, w.family);
			await shows(page, "[data-things-move] [data-things-error]");
		});
	});
});
