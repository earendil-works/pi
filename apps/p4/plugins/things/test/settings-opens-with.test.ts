// Opens with on a workspace's Settings face (`opens-with-choice.tsx`, a pick; target §18, §21) in a browser, on the
// real store: it lists the kind's views, those offered on its kind, the all-workspace views and the listed apps, a
// choice set on the workspace itself; its Default reads the app the page host would pick ("Inherited: Nested" under a
// nearer place opening with it); read only without Rename. An app an inert row's Opens with names, drawing for a guest
// below it: `settings-opens-inert.test.ts` (a file of its own, within the mutation check's limit per file). Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { eventually } from "../../../test/until.ts";
import { pageWorld } from "./page-world.ts";
import { FACE, press, pressable } from "./share-page.ts";
import { paging } from "./test-app-page.ts";

describe("Opens with on a workspace's Settings", { skip: BROWSER_SKIP }, () => {
	it("a workspace's Opens with offers its kind's views, those offered on its kind and the all-workspace views; a choice sets it on itself", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/${C}/settings`);
			await press({ page }, "[data-things-opens-with]");
			for (const view of ["p4-test-app.child", "p4-test-app.kids", "p4-test-app.wide"])
				await page.browser.wait(`document.querySelector('[data-pick-option="view ${view}"]') !== null`);
			await press({ page }, `[data-pick-option="view p4-test-app.child"]`);
			const chosen = async () =>
				page.server.host.root(
					async (ctx) =>
						(await (await ctx.get(ThingsStore, {})).workspaces.one.page({ workspace: ids.workspace(C) }, 1, ctx))
							.items[0]?.opensWith,
					context,
				);
			// Its own setOpensWith wrote the view (an Editor of A is one of C).
			await eventually(chosen, (opensWith) => opensWith?.kind === "view" && opensWith.view === "p4-test-app.child");
		});
	});

	it("a workspace's Opens with offers the apps too; one chosen holds below: Default reads As above there", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/settings`);
			await press({ page }, "[data-things-opens-with]");
			await page.browser.wait(`document.querySelector('[data-pick-option="app p4-test-app.global"]') !== null`);
			// An app not listed (ERNDL-1550) isn't offered.
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector('[data-pick-option="app p4-test-app.unlisted"]') === null`,
				),
				true,
				"p4-test-app.unlisted is not listed: not offered",
			);
			await press({ page }, `[data-pick-option="app p4-test-app.global"]`);
			const opensWith = () =>
				page.server.host.root(
					async (ctx) =>
						(await (await ctx.get(ThingsStore, {})).workspaces.one.page({ workspace: ids.workspace(A) }, 1, ctx))
							.items[0]?.opensWith,
					context,
				);
			await eventually(opensWith, (value) => value?.kind === "app" && value.app === "p4-test-app.global");
			// At A, its own app is no "Inherited": Default is what A would open with without it.
			await page.browser.wait(`document.querySelector("[data-things-opens-with]")?.textContent.endsWith("Global")`);
			await press({ page }, "[data-things-opens-with]");
			await page.browser.wait(`document.querySelector('[data-pick-option=""]') !== null`);
			assert.equal(
				await page.browser.text(`[data-pick-option=""]`),
				"Its default view",
				"Default at A reads past its own app",
			);
			await page.browser.escape();
			// Below A, C's Default is A's app.
			await page.open(`/w/${pi}/${A}/${C}/settings`);
			await page.browser.wait(
				`document.querySelector("[data-things-opens-with]")?.textContent.includes("Inherited: Global") === true`,
			);
		});
	});

	it("Default reads the app the page host would pick: a nearer Opens with beats an app named higher up", async () => {
		await paging("anna", async (page, { pi, A, N, M }, writes) => {
			await writes.store((store, ctx) =>
				store.setOpensWith({ workspace: A, opensWith: { kind: "app", app: ids.view("p4-test-app.global") } }, ctx),
			);
			await page.open(`/w/${pi}/${A}/${N}/${M}/settings`);
			await page.browser.wait(
				`document.querySelector("[data-things-opens-with]")?.textContent.includes("Inherited: Nested") === true`,
			);
		});
	});

	it("without the workspace's Rename (a Participant) its name is text and Opens with read only", async () => {
		const w = await pageWorld({ as: "participant" });
		try {
			await w.probe("settings");
			await w.shows(`${FACE} [data-things-head] [data-things-name]`);
			assert.ok(await w.gone("[data-things-rename-open]"));
			await w.shows("[data-things-opens-with]");
			assert.equal(
				await pressable(w, "[data-things-opens-with]"),
				false,
				"Opens with is words alone without Rename",
			);
		} finally {
			await w.close();
		}
	});
});
