// The generic Settings view (`settings-view.tsx`) in a browser, on the real store with the lists from the things
// fixtures: a workspace's General with Rename where its parent gives it (and the rename reaching `info`), "Archived" for
// its own mark and "Archived above" for an inherited one, Archive or Restore with Link in the parent; a thing linked
// here with Rename, Opens with and Delete by `onlyHere` (the confirm ends on the workspace's Settings), a fixed one
// without Remove or Delete, one from above with only its Hide switch and where it comes from, a bare row with Who may
// only; sections collapsible, by the viewport: all open on a desktop, only General on a phone, from the first render
// (every section ever opened recorded), a closed one holding nothing (counted from the frames the page sends: no list
// held, and one object per section shown), following the viewport across 48rem; every role at both widths, light and
// dark. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { ThingsStore } from "../contract.server.ts";
import {
	attributeValues,
	LOOKS,
	onEveryPage,
	type PageWorld,
	pageWorld,
	recordAttribute,
	thingRow,
} from "./page-world.ts";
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
			// Absence is read once the parent (Team) is held: Archive comes from its Link.
			await w.shows(`[data-things-general="held"]`);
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
				// The parent's setView wrote the child's view.
				await eventually(chosen, (view) => view === "test-app.child");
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

describe("what the Settings view holds (counted from the frames the page sends)", { skip: BROWSER_SKIP }, () => {
	it("one object per section shown, each held once however many components read it", async () => {
		const w = await pageWorld({ ticks: ["hide"] });
		try {
			await w.recordFrames();
			await w.probe("settings");
			await w.shows(`[data-things-section="who-may"]`);
			await w.shows("[data-things-what-is-here]");
			const holds = (await w.holds()).filter(({ contract }) => contract.startsWith("things."));
			const named = holds.map(({ contract, params }) => `${contract} ${params}`);
			assert.equal(new Set(named).size, named.length, `no object held twice: ${named.join(" | ")}`);
			const contracts = holds.map(({ contract }) => contract).sort();
			assert.deepEqual(contracts, [
				"things.managed-things-list",
				"things.managed-things-list",
				"things.people-list",
				"things.who-may",
				"things.workspace",
			]);
		} finally {
			await w.close();
		}
	});

	it("a collapsed section holds no list until it is opened (a phone's: only General opens at first)", async () => {
		const w = await pageWorld({ ticks: ["hide"], viewport: PHONE });
		try {
			await w.recordFrames();
			await w.probe("settings");
			await w.shows("[data-things-general]");
			const lists = async () =>
				(await w.holds()).filter(({ contract }) => contract.endsWith("-list") || contract === "things.who-may");
			assert.deepEqual(await lists(), [], "closed sections: no list held");
			await w.page.browser.click(`[data-things-section-toggle="what"]`);
			await w.shows("[data-things-what-is-here]");
			// The section's lists are held by its components' effects, a moment after they render.
			const opened = await eventually(
				async () => (await lists()).map(({ contract }) => contract),
				(contracts) => contracts.length === 2,
			);
			assert.deepEqual(opened, ["things.managed-things-list", "things.managed-things-list"]);
		} finally {
			await w.close();
		}
	});
});

describe("the Settings view's sections by the viewport", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		const opened = viewport.phone ? ["general"] : ["general", "what", "who", "who-may"];
		it(`opens ${viewport.phone ? "only General, holding no list" : "every section"}, from its first render (${look})`, async () => {
			const w = await pageWorld({ ticks: ["hide"], viewport, colorScheme });
			try {
				await recordAttribute(w.page, "data-things-section-fields");
				await w.recordFrames();
				await w.probe("settings");
				await w.shows(`[data-things-section-fields="general"] [data-things-general]`);
				const sections = [...(await attributeValues(w.page, "data-things-section-fields"))].sort();
				assert.deepEqual(sections, [...opened].sort(), "every section opened, however briefly");
				if (viewport.phone) {
					const lists = (await w.holds()).filter(
						({ contract }) => contract.endsWith("-list") || contract === "things.who-may",
					);
					assert.deepEqual(lists, [], "a phone's closed sections: no list held");
				}
				await w.page.browser.screenshot(join(SHOTS, `settings-sections-${look.replace(", ", "-")}.png`));
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("follows the viewport across 48rem: a desktop's sections not chosen close on a phone's width, and open again", async () => {
		const w = await pageWorld({ ticks: ["hide"] });
		try {
			await w.probe("settings");
			await w.shows(`[data-things-section-fields="what"] [data-things-what-is-here]`);
			await w.page.browser.size(PHONE);
			await w.page.browser.wait(`document.querySelector('[data-things-section-fields="what"]') === null`);
			await w.shows(`[data-things-section-fields="general"]`);
			await w.page.browser.size(DESKTOP);
			await w.shows(`[data-things-section-fields="what"] [data-things-what-is-here]`);
		} finally {
			await w.close();
		}
	});
});

describe("the Settings view on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("settings", async (w, role) => {
		await w.probe("settings");
		await w.shows(`[data-things-section="general"] [data-things-general]`);
		// Rename on Team is its parent's (Pi's): only the owner holds it there. For anyone else Team's parent is above
		// them, unnamed, so the name shows without Rename at once, and stays so.
		if (role === "owner") await w.shows("[data-things-rename-input]");
		else {
			await w.shows(`[data-things-general="held"] [data-things-name]`);
			assert.ok(await w.gone("[data-things-rename-input]"));
		}
		assert.ok(!(await w.gone(`[data-things-section="who-may"]`)));
	});
});
