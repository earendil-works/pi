// The pane layout in a browser (`pane-layout.tsx`, `pane-splits.tsx`, `tab-bar.tsx`, `pane-chips.tsx`), nested: the
// test app's tabs host (`test/plugins/test-app/`) shows a tab whose view is itself a layout of two panes. A tab
// dragged to a group's edge splits that group, in its own layout only; a tab dragged out over the outer layout
// changes neither; a drag from outside a layout is taken where the host accepts outside drops; the close menu's
// "Close others" and a middle click close through the host. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";

const BY: Source = { kind: "plugin", plugin: "test" };

/** A page as Anna, present in an app workspace A with two children C and D, the tabs host open on A with C's tab. */
async function nested(fn: (page: OpenedPage, ids: { readonly A: string; readonly D: string }) => Promise<void>) {
	const page = await openPage(
		{ plugins: ["test/plugins/test-app"], as: { kind: "person", id: "anna", name: "Anna" }, viewport: DESKTOP },
		context,
	);
	try {
		const ids = await page.server.host.root(async (ctx) => {
			const store = await ctx.get(ThingsStore, {});
			const pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
			const make = (kind: string, parent: string, name: string) =>
				store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, ctx);
			const A = await make("test-app.app", pi, "App");
			const C = await make("test-app.child", A, "C");
			const D = await make("test-app.child", A, "D");
			await store.putParty({ workspace: A, party: { kind: "person", person: "anna" }, source: BY }, ctx);
			return { A, C, D };
		}, context);
		await page.open(`/w/${ids.A}/${ids.C}~test-app.items?view=test-app.tabs`);
		await page.browser.wait(`document.querySelector("[data-items] [data-pane-tab='p2']") !== null`);
		await fn(page, ids);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** How many groups the inner layout and the outer one have. */
async function groups(page: OpenedPage): Promise<readonly number[]> {
	return page.browser.evaluate(
		`[document.querySelectorAll("[data-items] [data-pane-group]").length, document.querySelectorAll("[data-tabs] > [data-pane-layout] [data-pane-group]").length - document.querySelectorAll("[data-items] [data-pane-group]").length]`,
	);
}

describe("nested pane layouts", { skip: BROWSER_SKIP }, () => {
	it("split a group by a tab dragged to its edge, in the tab's own layout only", async () => {
		await nested(async (page) => {
			const body = await page.browser.box("[data-items] [data-pane-body]");
			await page.browser.drag(
				"[data-items] [data-pane-tab='p2'] [role='tab']",
				body.x + body.width - 4,
				body.y + body.height / 2,
			);
			await page.browser.wait(`document.querySelectorAll("[data-items] [data-pane-group]").length === 2`);
			assert.deepEqual(await groups(page), [2, 1]);
		});
	});

	it("drop nothing of an inner layout onto the outer one", async () => {
		await nested(async (page) => {
			const bar = await page.browser.box("[data-tabs] > [data-pane-layout] [data-pane-tabs]");
			await page.browser.drag(
				"[data-items] [data-pane-tab='p1'] [role='tab']",
				bar.x + bar.width - 8,
				bar.y + bar.height / 2,
			);
			assert.deepEqual(await groups(page), [1, 1]);
		});
	});

	it("take a drag from outside where the host accepts it", async () => {
		await nested(async (page, { A, D }) => {
			await page.browser.type("[data-tab-target]", D);
			const body = await page.browser.box("[data-tabs] > [data-pane-layout] [data-pane-body]");
			await page.browser.drag("[data-drag-source]", body.x + body.width / 2, body.y + body.height / 2);
			await page.browser.wait(`location.pathname === ${JSON.stringify(`/w/${A}/${D}~test-app.items`)}`);
		});
	});

	it("close through the host: the close menu's Close others, and a middle click", async () => {
		await nested(async (page) => {
			await page.browser.evaluate(
				`(() => { const tab = document.querySelector("[data-items] [data-pane-tab='p1']"); const r = tab.getBoundingClientRect(); tab.dispatchEvent(new MouseEvent("contextmenu", { bubbles: true, clientX: r.left + 4, clientY: r.top + 4 })); })()`,
			);
			await page.browser.wait(`document.querySelector("[data-pane-menu='p1']") !== null`);
			await page.browser.evaluate(
				`[...document.querySelectorAll("[data-pane-menu='p1'] [role='menuitem']")].find((item) => item.textContent === "Close others").click()`,
			);
			await page.browser.wait(`document.querySelector("[data-items] [data-pane-tab='p2']") === null`);
			await page.browser.evaluate(
				`document.querySelector("[data-items] [data-pane-tab='p1'] [role='tab']").dispatchEvent(new MouseEvent("auxclick", { bubbles: true, button: 1 }))`,
			);
			await page.browser.wait(`document.querySelector("[data-items] [data-pane-tab='p1']") === null`);
		});
	});
});
