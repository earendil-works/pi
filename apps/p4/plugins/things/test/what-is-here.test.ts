// What is here (`what-is-here.tsx`) in a browser on the real store, at the desktop's and the phone's widths: a Hide
// holder gets the rows here (a bare one where they aren't let in but may move it), then from above with their Hide
// switches (a switch turned off writes it, and the row joins the hidden ones) and the hidden ones folded, the default
// "Show things from above" (it writes `setShowsThings`, and the switch follows `info.showsThings`); a Participant gets
// the rows and no switch, no default, no Add; every row opens: a bare row its Settings face, a let-in row's name its
// view, through the view host; every row at once, by name; rows that arrive open no registry read of their own.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { ThingId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { eventually } from "../../../test/until.ts";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";
import { paging, pathTo } from "./test-app-page.ts";

/** Plan made in Team and Groceries in Pi (coming down to Team). */
async function planAndGroceries(w: PageWorld): Promise<{ plan: ThingId; groceries: ThingId }> {
	return { plan: await w.thing("Plan"), groceries: await w.thing("Groceries", { workspace: w.pi }) };
}

describe("What is here", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`a Hide holder's rows, switches, folded hidden rows and default (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const w = await pageWorld({ viewport, colorScheme: viewport.phone ? "dark" : "light" });
			try {
				const { plan, groceries } = await planAndGroceries(w);
				// Tools lets the page's person not in (her own None row on it): a bare row for her Move here.
				const tools = await w.thing("Tools");
				await w.role(w.party, "none", { thing: tools });
				const old = await w.thing("Old", { workspace: w.pi });
				await w.hide({ kind: "thing", thing: ids.thing(old) });
				await w.probe("what");
				await w.shows(`[data-things-row="${groceries}"] [data-things-hide="${groceries}"]`);
				assert.ok(
					await w.gone(`[data-things-row="${plan}"] [data-things-hide]`),
					"nothing to hide of what is here",
				);
				await w.shows(`[data-things-row="${tools}"][data-things-bare]`);
				await w.shows(`[data-things-open="${tools}"]`);
				assert.ok(await w.gone(`[data-things-row="${old}"]`), "hidden rows folded");
				await w.page.browser.click(`[data-things-hidden-fold="above"]`);
				await w.shows(`[data-things-row="${old}"][data-things-hidden]`);
				if (viewport.phone) await w.shows(`[data-things-row="${plan}"][data-narrow]`);
				// The row's switch writes the thing's switch here (`hideThing`), as the person; the row joins the hidden.
				await w.page.browser.click(`[data-things-hide="${groceries}"]`);
				await eventually(
					() =>
						w.store(async (store, ctx) => (await store.switches.here.page({ workspace: w.team }, 10, ctx)).items),
					(rows) => rows.some(({ item, shown }) => item.kind === "thing" && item.thing === groceries && !shown),
				);
				await w.shows(`[data-things-row="${groceries}"][data-things-hidden]`);
				// The default: written, and the switch follows the workspace's info.
				await w.page.browser.click(`[data-things-shows-things]`);
				await w.page.browser.wait(
					`document.querySelector("[data-things-shows-things]").getAttribute("aria-checked") === "false"`,
				);
				const line = await w.store(
					async (store, ctx) => (await store.workspaces.one.page({ workspace: w.team }, 1, ctx)).items[0],
				);
				assert.equal(line?.showsThings, false);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("a Participant: rows only, no switch, no default, no Add", async () => {
		const w = await pageWorld({ as: "participant" });
		try {
			const { groceries } = await planAndGroceries(w);
			await w.probe("what");
			await w.shows(
				`[data-things-what-is-here][data-things-held] [data-things-row="${groceries}"] [data-things-from="above"]`,
			);
			assert.ok(await w.gone("[data-things-hide]"));
			assert.ok(await w.gone("[data-things-shows-things]"));
			assert.ok(await w.gone("[data-things-add]"));
		} finally {
			await w.close();
		}
	});

	it("a bare row opens its Settings face; a let-in row's name opens its view; every row at once", async () => {
		// An Editor: Move here, her own None row on the bare one (an Admin's role would pass it).
		const w = await pageWorld();
		try {
			const bare = await w.thing("A tools");
			await w.role(w.party, "none", { thing: bare });
			const notes: string[] = [];
			for (let i = 0; i < 55; i++) notes.push(await w.thing(`Note ${String(i).padStart(2, "0")}`));
			await w.probe("what");
			await w.shows(`[data-things-row="${bare}"][data-things-bare]`);
			// Whole: the 56 rows at once, by name, no More.
			await w.page.browser.wait(
				`document.querySelectorAll("[data-things-rows=here] [data-things-row]").length === 56`,
			);
			assert.ok(await w.gone(`[data-things-more="here"]`));
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-things-rows=here] [data-things-row]").getAttribute("data-things-row")`,
				),
				bare,
			);
			await w.page.browser.click(`[data-things-open="${bare}"]`);
			// Its Settings face, through the view host.
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/t/${bare}/settings"`);
			await w.page.browser.back();
			await w.page.browser.wait(`!location.pathname.includes("/t/")`);
			await w.page.browser.click(`[data-things-open="${notes[0]}"]`);
			await w.page.browser.wait(`location.pathname === "/w/${w.pi}/${w.team}/t/${notes[0]}"`);
		} finally {
			await w.close();
		}
	});
});

describe("What is here's cost", { skip: BROWSER_SKIP }, () => {
	// Astra, round 1, should 5: each row read the view registries itself, two subscriptions per row for a later click.
	it("rows that arrive open no registry read of their own", async () => {
		await paging("anna", async (page, { pi, A }, writes) => {
			const first = await writes.thing("First", { workspace: ids.workspace(A) });
			await page.open(pathTo([pi, A], "/settings"));
			const visible = (id: string) =>
				page.browser.wait(`document.querySelector('[data-things-open="${id}"]') !== null`);
			await visible(first);
			const reads = () => page.browser.evaluate<Record<string, number>>("window.registryReads");
			const before = await reads();
			for (const name of ["Second", "Third", "Fourth"])
				await visible(await writes.thing(name, { workspace: ids.workspace(A) }));
			const after = await reads();
			const added = (name: string) => (after[name] ?? 0) - (before[name] ?? 0);
			assert.deepEqual([added("p4.things.interface-views"), added("p4.things.pages")], [0, 0]);
		});
	});
});

describe("What is here on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("what-is-here", async (w, role) => {
		const { groceries } = await planAndGroceries(w);
		await w.probe("what");
		// Absence is read only once the workspace's reference is in: what the switches and Add come from.
		await w.shows(`[data-things-what-is-here][data-things-held] [data-things-row="${groceries}"]`);
		// Hide's switches and Add from Editor up (the owner is Admin at Pi); a Participant, a Viewer or a guest neither.
		if (role === "owner" || role === "admin" || role === "editor") {
			await w.shows(`[data-things-hide="${groceries}"]`);
			await w.shows("[data-things-add]");
		} else {
			assert.ok(await w.gone(`[data-things-hide="${groceries}"]`));
			assert.ok(await w.gone("[data-things-add]"));
		}
	});
});
