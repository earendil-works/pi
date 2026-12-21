// The page host following a target that moved (`page-view.ts`, `shown-targets.ts`; target §21, ERNDL-1343), in a
// browser on the test app: an open page whose target moves is replaced in place with its new path (no Back step),
// `?app=` and the piece kept, also below a place opening with another app (nobody moved the page), and
// where the app can't show the target it says so; a Back to an entry from before the move follows too; a reload knows
// nothing of it: the old path is Not available. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";

import { at, pathTo } from "../../../test/page-tools.ts";
import { paging } from "../../../test/test-app-page.ts";

/** Opens workspace `id` from inside the page (the test app's opening probe, through the view host): no new document. */
async function openInPage(page: OpenedPage, id: string): Promise<void> {
	await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
	await page.browser.type("[data-open-id]", id);
	await page.browser.click("[data-open-target]");
}

describe("the page host following a move", { skip: BROWSER_SKIP }, () => {
	it("replaces an open page's address with its new path, the app and the piece kept, no Back step", async () => {
		await paging("anna", async (page, { pi, A, C, O }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			const before = (await page.browser.history()).urls.length;
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(O) }, ctx),
			);
			await at(page, pathTo([pi, A, O, C], "/-/t2?app=roam-test-app.app"));
			assert.equal((await page.browser.history()).urls.length, before);
		});
	});

	it("keeps ?app= and its piece below a place opening with another app", async () => {
		await paging("kim", async (page, { pi, A, C, N }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(N) }, ctx),
			);
			// N, inert on Kim's new path, opens with the nested app: the test app stays.
			await at(page, pathTo([pi, A, N, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector('[data-app="roam-test-app.app"]')?.dataset.tab === "t2"`);
		});
	});

	it("keeps ?app= and its piece where nothing on the new path picks an app: the app says it can't show it", async () => {
		await paging("kim", async (page, { pi, A, C, secret }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await writes.store((store, ctx) =>
				store.moveWorkspace(
					{ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(secret) },
					ctx,
				),
			);
			await at(page, pathTo([pi, secret, C], "/-/t2?app=roam-test-app.app"));
			// The test app shows only what is below one of its kind's places.
			await page.browser.wait(
				`document.querySelector('[data-things-app-cannot-show="roam-test-app.app"]') !== null`,
			);
		});
	});

	it("follows a Back to an entry from before the move; after a reload the old path is Not available", async () => {
		await paging("anna", async (page, { pi, A, C, O }, writes) => {
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await openInPage(page, O);
			await at(page, pathTo([pi, A, O], "?app=roam-test-app.app"));
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(O) }, ctx),
			);
			await page.browser.back();
			await at(page, pathTo([pi, A, O, C], "?app=roam-test-app.app"));
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.reload();
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
		});
	});
});

// Astra, ERNDL-1343 round 1: an ancestor's move, a global app.
it(
	"follows an ancestor's move on an open page, keeping the global app, the piece and the history's length",
	{ skip: BROWSER_SKIP },
	async () => {
		await paging("kim", async (page, tree, writes) => {
			const { pi, secret } = tree;
			// A place with Kim's own workspace in it: nothing on their path opens with an app.
			const place = await writes.workspace("Place", pi);
			const own = await writes.workspace("Own", place);
			await writes.role({ kind: "person", person: tree.person.kim }, "editor", { workspace: own });
			await page.open(pathTo([pi, place, own], "/-/t2?app=roam-test-app.global"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			const count = (await page.browser.history()).urls.length;
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: pi, workspace: place, to: ids.workspace(secret) }, ctx),
			);
			await at(page, pathTo([pi, secret, place, own], "/-/t2?app=roam-test-app.global"));
			assert.equal((await page.browser.history()).urls.length, count);
		});
	},
);
