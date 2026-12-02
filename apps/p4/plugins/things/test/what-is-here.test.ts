// What is here (`what-is-here.tsx`) in a browser over the things fixtures, at the desktop's and the phone's widths: a
// Hide holder gets the rows here, then from above with their Hide switches and the hidden ones folded, the default
// "Show things from above" (it writes `setShowsThings`, and the switch follows `info.showsThings`); a reader with no management tick gets the rows and no switch, no default, no Add; a Manage
// ticks holder's bare row opens its Share dialog; a let-in row's name opens it through the view host; "More" pages.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { onEveryPage, pageWorld, thingRow } from "./page-world.ts";

const LIST = "things.managed-things-list";

describe("What is here", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`a Hide holder's rows, switches, folded hidden rows and default (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ ticks: ["hide"], viewport, colorScheme: viewport.phone ? "dark" : "light" });
			try {
				const above = { kind: "above", workspace: w.pi, name: "Pi" } as const;
				await w.list(LIST, { workspace: w.team, of: "", from: "here" }, [
					thingRow("a", "Plan"),
					thingRow("bare", "Tools", { letIn: false }),
				]);
				await w.list(LIST, { workspace: w.team, of: "", from: "above" }, [
					thingRow("b", "Groceries", { from: above }),
					thingRow("c", "Old", { from: above, hidden: true }),
				]);
				await w.probe("what");
				await w.shows(`[data-things-row="b"] [data-things-hide="b"]`);
				assert.ok(await w.gone(`[data-things-row="a"] [data-things-hide]`), "nothing to hide of what is here");
				assert.ok(await w.gone(`[data-things-open="bare"]`), "a bare row opens nothing without Manage ticks");
				assert.ok(await w.gone(`[data-things-row="c"]`), "hidden rows folded");
				await w.page.browser.click(`[data-things-hidden-fold="above"]`);
				await w.shows(`[data-things-row="c"][data-things-hidden]`);
				if (viewport.phone) await w.shows(`[data-things-row="a"][data-narrow]`);
				// The default: written, and the switch follows the workspace's info.
				await w.page.browser.click(`[data-things-shows-things]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-shows-things]").getAttribute("aria-checked") === "false"`,
				);
				const line = await w.store(
					async (store, ctx) => (await store.workspaces.one.page({ workspace: w.team }, 1, ctx)).items[0],
				);
				assert.equal(line?.showsThings, false);
				// The row's switch writes the thing's switch here (`hideThing`), as the person.
				await w.page.browser.click(`[data-things-hide="b"]`);
				await eventually(
					() =>
						w.store(async (store, ctx) => (await store.switches.here.page({ workspace: w.team }, 10, ctx)).items),
					(rows) => rows.some(({ item, shown }) => item.kind === "thing" && item.thing === "b" && !shown),
				);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a reader with no management tick: rows only, no switch, no default, no Add", async () => {
		const w = await pageWorld();
		try {
			await w.list(LIST, { workspace: w.team, of: "", from: "here" }, [thingRow("a", "Plan")]);
			await w.list(LIST, { workspace: w.team, of: "", from: "above" }, [
				thingRow("b", "Groceries", { from: { kind: "aboveUnnamed" } }),
			]);
			await w.probe("what");
			await w.shows(
				`[data-things-what-is-here][data-things-held] [data-things-row="b"] [data-things-from="aboveUnnamed"]`,
			);
			assert.ok(await w.gone("[data-things-hide]"));
			assert.ok(await w.gone("[data-things-shows-things]"));
			assert.ok(await w.gone("[data-things-add]"));
		} finally {
			await w.close();
		}
	});

	it("a bare row opens its Share dialog for a Manage ticks holder; a let-in row's name opens it; More pages", async () => {
		const w = await pageWorld({ ticks: ["manageTicks"] });
		try {
			const rows = Array.from({ length: 55 }, (_, i) =>
				thingRow(`t${String(i).padStart(2, "0")}`, `Note ${String(i).padStart(2, "0")}`),
			);
			await w.list(LIST, { workspace: w.team, of: "", from: "here" }, [
				thingRow("bare", "A tools", { letIn: false }),
				...rows,
			]);
			await w.list(LIST, { workspace: w.team, of: "", from: "above" }, []);
			await w.probe("what");
			await w.shows(`[data-things-row="bare"][data-things-bare]`);
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelectorAll("[data-things-rows=here] [data-things-row]").length`,
				),
				50,
			);
			await w.page.browser.click(`[data-things-more="here"]`);
			await w.page.browser.wait(
				`document.querySelectorAll("[data-things-rows=here] [data-things-row]").length === 56`,
			);
			await w.page.browser.click(`[data-things-open="bare"]`);
			await w.shows(`[data-things-manage="share"]`);
			await w.page.browser.back();
			await w.page.browser.wait(`document.querySelector("[data-things-manage]") === null`);
			await w.page.browser.click(`[data-things-open="t00"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.team}/t/t00"`);
		} finally {
			await w.close();
		}
	});
});

describe("What is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("what-is-here", async (w, role) => {
		await w.list(LIST, { workspace: w.team, of: "", from: "here" }, [thingRow("a", "Plan")]);
		await w.list(LIST, { workspace: w.team, of: "", from: "above" }, [
			thingRow("b", "Groceries", { from: { kind: "aboveUnnamed" } }),
		]);
		await w.probe("what");
		// Absence is read only once the workspace's reference is in: what the switches and Add come from.
		await w.shows(`[data-things-what-is-here][data-things-held] [data-things-row="b"]`);
		// The owner holds every workspace tick by the owner route: Hide's switches and Add; a member or guest neither.
		if (role === "owner") {
			await w.shows(`[data-things-hide="b"]`);
			await w.shows("[data-things-add]");
		} else {
			assert.ok(await w.gone(`[data-things-hide="b"]`));
			assert.ok(await w.gone("[data-things-add]"));
		}
	});
});
