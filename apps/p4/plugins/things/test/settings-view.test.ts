// The generic Settings view (`settings-view.tsx`) in a browser, on the real store with the lists from the things
// fixtures: a workspace's General with Rename where its parent gives it (and the rename reaching `info`), "Archived" for
// its own mark and "Archived above" for an inherited one, Archive or Restore with Link in the parent; a thing linked
// here with Rename, Opens with and Delete by `onlyHere` (the confirm ends on the workspace's Settings), a fixed one
// without Remove or Delete, one from above with only its Hide switch and where it comes from, a bare row with Who may
// only; sections collapsible, all open on a desktop, the first on a phone, a closed one holding nothing. Skipped
// without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, PHONE } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { type PageWorld, pageWorld, thingRow } from "./page-world.ts";
import { paging } from "./test-app-page.ts";

const BY = { kind: "plugin", plugin: "test" } as const;

/** Puts the page's person into Pi too, with `ticks` there (Team's parent's). */
const inPi = (w: PageWorld, ticks: readonly string[]) =>
	w.store(async (store, ctx) => {
		await store.putParty({ workspace: w.pi, party: w.party, source: BY }, ctx);
		await store.setTicks(
			{
				source: BY,
				ticks: ticks.map((tick) => ({ workspace: w.pi, thing: w.pi, party: w.party, tick, gives: true })),
			},
			ctx,
		);
	});

/** `Locate`'s answer for thing `thing` in Team: the management row `row`. */
const located = (w: PageWorld, thing: string, row: ReturnType<typeof thingRow>) =>
	w.fixtures((f, ctx) =>
		f.locate(
			{
				list: "things.locate",
				params: { workspace: w.team, thing, person: "", group: "", under: "" },
				caller: w.caller,
				answer: { kind: "ready", placement: row.from.kind === "here" ? "here" : "above", path: [], row },
			},
			ctx,
		),
	);

describe("the Settings view", { skip: BROWSER_SKIP }, () => {
	it("a workspace: Rename where the parent gives it, archived here and above, Archive and Restore with the parent's Link", async () => {
		const w = await pageWorld();
		try {
			await inPi(w, ["rename", "link"]);
			await w.probe("settings");
			await w.shows("[data-things-rename-input]");
			await w.page.browser.type("[data-things-rename-input]", " B");
			await w.page.browser.click("[data-things-rename]");
			await w.page.browser.wait(`document.querySelector("[data-things-rename-input]").value === "Team B"`);
			assert.ok(await w.gone("[data-things-archived]"));
			await w.page.browser.click(`[data-things-archive="archive"]`);
			await w.shows(`[data-things-archived="here"]`);
			await w.page.browser.click(`[data-things-archive="restore"]`);
			await w.page.browser.wait(`document.querySelector("[data-things-archived]") === null`);
			// A workspace below an archived one: "Archived above", never naming it; no Archive there without Link in Team.
			const inner = await w.store((store, ctx) =>
				store.makeWorkspace({ kind: "things.plain", workspace: w.team, name: "Inner", input: {}, by: BY }, ctx),
			);
			await w.store((store, ctx) => store.setArchived({ parent: w.pi, thing: w.team, archived: true, by: BY }, ctx));
			await w.probe("settings", { w: inner });
			await w.shows(`[data-things-archived="above"]`);
			assert.ok(await w.gone("[data-things-archive]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a workspace's Opens with offers its kind's views, the all-workspace views and its inherited app; a choice sets it on the parent", async () => {
		await paging(
			"anna",
			async (page, { A, C }) => {
				await page.server.host.root(
					async (ctx) =>
						(await ctx.get(ThingsStore, {})).setTicks(
							{
								source: BY,
								ticks: [
									{
										workspace: A,
										thing: A,
										party: { kind: "person", person: "anna" },
										tick: "rename",
										gives: true,
									},
								],
							},
							ctx,
						),
					context,
				);
				await page.open(`/w/${C}/settings`);
				await page.browser.click("[data-things-opens-with]");
				for (const view of ["test-app.child", "test-app.wide", "test-app.app"])
					await page.browser.wait(`document.querySelector('[data-things-view="${view}"]') !== null`);
				await page.browser.click(`[data-things-view="test-app.child"]`);
				const chosen = async () =>
					page.server.host.root(
						async (ctx) =>
							(await (await ctx.get(ThingsStore, {})).workspaces.one.page({ workspace: C }, 1, ctx)).items[0]
								?.view,
						context,
					);
				for (let tries = 0; (await chosen()) !== "test-app.child"; tries++) {
					assert.ok(tries < 200, "the parent's setView wrote the child's view");
					await new Promise((resolve) => setTimeout(resolve, 10));
				}
			},
			{ fixtures: true },
		);
	});

	it("a thing linked here: Rename, Opens with, Delete by onlyHere, the confirm ending on the workspace's Settings", async () => {
		const w = await pageWorld({ ticks: ["rename", "link"] });
		try {
			const plan = await w.store(async (store, ctx) =>
				store.make({ kind: "notes.notes", name: "Plan", workspace: w.team, input: {}, by: BY }, ctx),
			);
			await located(w, plan, thingRow(plan, "Plan", { onlyHere: true }));
			await w.probe("settings-thing", { t: plan });
			await w.shows(`[data-things-unlink="delete"]`);
			await w.shows("[data-things-opens-with]");
			await w.page.browser.click(`[data-things-unlink="delete"]`);
			await w.page.browser.click("[data-things-confirm-yes]");
			await w.page.browser.wait(`location.pathname === "/w/${w.team}/settings"`);
			const gone = await w.store(
				async (store, ctx) => (await store.things.one.page({ thing: plan }, 1, ctx)).items.length,
			);
			assert.equal(gone, 0, "its last link: deleted");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("a fixed thing has no Remove or Delete; one from above only its Hide switch; a bare row only Who may", async () => {
		const w = await pageWorld({ ticks: ["rename", "link", "hide"] });
		try {
			await located(w, "fixed", thingRow("fixed", "Agent", { fixed: true, onlyHere: true }));
			await w.probe("settings-thing", { t: "fixed" });
			await w.shows("[data-things-rename-input]");
			assert.ok(await w.gone("[data-things-unlink]"));
			await located(w, "up", thingRow("up", "Groceries", { from: { kind: "above", workspace: w.pi, name: "Pi" } }));
			await w.probe("settings-thing", { t: "up" });
			await w.shows(`[data-things-hide="up"]`);
			await w.shows(`[data-things-from="above"]`);
			assert.ok(await w.gone("[data-things-rename-input]"));
			assert.ok(await w.gone("[data-things-unlink]"));
			assert.ok(await w.gone("[data-things-opens-with]"));
			await located(w, "bare", thingRow("bare", "Tools", { letIn: false }));
			await w.probe("settings-thing", { t: "bare" });
			await w.shows(`[data-things-section="who-may"]`);
			assert.ok(await w.gone(`[data-things-section="general"]`));
		} finally {
			await w.close();
		}
	});

	it("sections: all open on a desktop; on a phone the first, a closed one holding nothing until opened", async () => {
		const w = await pageWorld({ viewport: PHONE, ticks: ["hide"] });
		try {
			await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "here" }, [
				thingRow("a", "Plan"),
			]);
			await w.list("things.managed-things-list", { workspace: w.team, of: "", from: "above" }, []);
			await w.probe("settings");
			await w.shows(`[data-things-section="general"] [data-things-general]`);
			assert.ok(await w.gone("[data-things-what-is-here]"), "closed: nothing held");
			await w.page.browser.click(`[data-things-section-toggle="what"]`);
			await w.shows(`[data-things-row="a"]`);
		} finally {
			await w.close();
		}
	});
});
