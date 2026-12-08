// A plain workspace's make form (`plain-make.tsx`) in a browser, on the real store, at both widths: Start with offers the
// thing kinds Recommended names for a plain workspace that have no form of their own (notes, named by its kind's
// title; never a session or a plain workspace), the ticked ones made in the workspace's one commit; Private made
// Private in it, left out shared.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, PHONE } from "@earendil-works/p4/v1/testing";
import { type PageWorld, pageWorld } from "./page-world.ts";

const PLAIN = "p4.things.plain";
const NOTES = "p4.notes.notes";

/** The workspaces right below Team, as the server: id, name and whether Private. */
async function below(w: PageWorld) {
	const rows = await w.store(
		async (store, ctx) => (await store.workspaces.children.page({ parent: w.team }, 20, ctx)).items,
	);
	return Promise.all(
		rows.map(async ({ workspace, name }) => {
			const [line] = await w.store(
				async (store, ctx) => (await store.workspaces.one.page({ workspace }, 1, ctx)).items,
			);
			return { workspace, name, private: line?.private };
		}),
	);
}

/** What lives in `workspace`, by kind and name, as the server. */
function living(w: PageWorld, workspace: WorkspaceId) {
	return w.store(async (store, ctx) =>
		(await store.places.here.page({ workspace }, 20, ctx)).items.map(({ kind, name }) => `${kind} ${name}`),
	);
}

describe("a plain workspace's make form", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		const width = viewport.phone ? "phone" : "desktop";
		it(`starts with the ticked recommended things, Private in its one commit (${width})`, async () => {
			const w = await pageWorld({ viewport });
			try {
				const { browser } = w.page;
				await w.probe("add-start", { start: PLAIN });
				await w.shows(`[data-things-starter="${NOTES}"]`);
				assert.deepEqual(
					await browser.evaluate(
						`[...document.querySelectorAll("[data-things-starter]")].map((e) => e.getAttribute("data-things-starter"))`,
					),
					[NOTES],
					"notes only: a session and a plain workspace are places, not starters",
				);
				await browser.click(`[data-things-starter="${NOTES}"]`);
				await browser.click("[data-things-private-choice]");
				await w.shows("[data-things-plain-make-go]:not([disabled])");
				await browser.click("[data-things-plain-make-go]");
				await browser.wait(`document.querySelector("[data-added]").textContent !== ""`);
				const [made] = await below(w);
				assert.equal(made?.private, true);
				assert.deepEqual(await living(w, ids.workspace(made!.workspace)), [`${NOTES} Notebook`]);
				// Left out: shared, nothing to start with.
				await browser.click("[data-open-dialog]");
				await w.shows("[data-things-plain-make-go]:not([disabled])");
				await browser.click("[data-things-plain-make-go]");
				await browser.wait(
					`document.querySelector("[data-added]").textContent !== ${JSON.stringify(made!.workspace)}`,
				);
				const second = (await below(w)).find(({ workspace }) => workspace !== made!.workspace);
				assert.equal(second?.private, false);
				assert.deepEqual(await living(w, ids.workspace(second!.workspace)), []);
				assert.deepEqual(browser.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
