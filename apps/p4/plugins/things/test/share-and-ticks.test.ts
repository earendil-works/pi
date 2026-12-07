// The share list on the page (`share-and-ticks.tsx`), minimal until Share replaces it (ERNDL-1503 step 3), in a browser
// on the real store with the `ShareList` the World serves: one row per party with a role at a workspace, or on a thing
// there, each with its role and, for a row set above, where it sits; the owner marked; read only; live as a role
// changes; in the manage dialog's Share part too. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids } from "@earendil-works/p4/v1/testing";
import { onEveryPage, type PageWorld, pageWorld } from "./page-world.ts";

/** Leo, an Editor of Pi, and Kim, a Viewer of Team: their party keys. */
async function people(w: PageWorld): Promise<{ readonly leo: string; readonly kim: string }> {
	const leo = await w.person("Leo", w.pi);
	const kim = await w.person("Kim", w.team);
	await w.role({ kind: "person", person: kim }, "viewer", { workspace: w.team });
	return { leo: `person/${leo}`, kim: `person/${kim}` };
}

describe("the share list on the page", { skip: BROWSER_SKIP }, () => {
	it("lists each party with its role and where it is set, the owner marked, live; nothing to change", async () => {
		const w = await pageWorld({ as: "admin" });
		try {
			const { leo, kim } = await people(w);
			const owner = `person/${(await w.store((store, ctx) => store.machineOwner({}, ctx))).person}`;
			await w.probe("settings");
			const row = (key: string) => `[data-things-share="${w.team}"] [data-things-share-row="${key}"]`;
			for (const key of [leo, kim, owner, `person/${w.page.as.person}`]) await w.shows(row(key));
			// Set above: where it sits named; the owner marked.
			await w.shows(`${row(leo)} [data-things-from]`);
			assert.ok(await w.gone(`${row(kim)} [data-things-from]`), "Kim's row is Team's own");
			await w.shows(`${row(owner)} [data-things-share-owner]`);
			// Read only: no control on any row.
			assert.ok(await w.gone(`[data-things-share="${w.team}"] button`));
			// Live: Kim's None row takes her out.
			await w.role({ kind: "person", person: ids.person(kim.slice("person/".length)) }, "none", {
				workspace: w.team,
			});
			await w.page.browser.wait(`document.querySelector(${JSON.stringify(row(kim))}) === null`);
		} finally {
			await w.close();
		}
	});

	it("lists a thing's rows beside the workspace's in the manage dialog's Share part", async () => {
		const w = await pageWorld({ as: "admin" });
		try {
			const board = await w.thing("Plan");
			const kim = await w.person("Kim");
			await w.role({ kind: "person", person: kim }, "viewer", { workspace: w.team, thing: board });
			await w.probe("manage-share", { t: board });
			await w.shows(`[data-things-share="${board}"] [data-things-share-row="person/${kim}"]`);
			await w.shows(`[data-things-share="${board}"] [data-things-share-row="person/${w.page.as.person}"]`);
		} finally {
			await w.close();
		}
	});
});

describe("the share list on every page", { skip: BROWSER_SKIP }, () => {
	onEveryPage("share-list", async (w) => {
		const { leo } = await people(w);
		await w.probe("manage-share", { t: w.team });
		await w.shows(`[data-things-share="${w.team}"] [data-things-share-row="${leo}"]`);
	});
});
