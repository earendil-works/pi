// The page host following a target that moved (`page-view.ts`, `shown-targets.ts`; target §21, ERNDL-1343), in a
// browser on the test app: an open page whose target moves is replaced in place with its new path (no Back step),
// `?app=` and the piece kept while the move stays in the app (`appOfMove`: nothing on the new path picks another app
// through Opens with); moved below a place opening with another app, that app named and the piece dropped; a Back to an
// entry from before the move follows too; a reload knows nothing of it: the old path is Not available. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, type OpenedPage } from "@earendil-works/p4/v1/testing";
import { at, paging, pathTo } from "./test-app-page.ts";

/** Opens workspace `id` from inside the page (the test app's opening probe, through the view host): no new document. */
async function openInPage(page: OpenedPage, id: string): Promise<void> {
	await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
	await page.browser.type("[data-open-id]", id);
	await page.browser.click("[data-open-target]");
}

describe("the page host following a move", { skip: BROWSER_SKIP }, () => {
	it("replaces an open page's address with its new path, the app and the piece kept, no Back step", async () => {
		await paging("anna", async (page, { pi, A, C, O }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			const before = (await page.browser.history()).urls.length;
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(O) }, ctx),
			);
			await at(page, pathTo([pi, A, O, C], "/-/t2?app=p4-test-app.app"));
			assert.equal((await page.browser.history()).urls.length, before);
		});
	});

	it("names the app the new path picks, without the piece, where it opens with another app", async () => {
		await paging("kim", async (page, { pi, A, C, N }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(N) }, ctx),
			);
			// N, inert on Kim's new path, opens with the nested app.
			await at(page, pathTo([pi, A, N, C], "?app=p4-test-app.nested"));
			await page.browser.wait(`document.querySelector('[data-app="p4-test-app.nested"]') !== null`);
		});
	});

	it("keeps ?app= and its piece where nothing on the new path picks an app: the app says it can't show it", async () => {
		await paging("kim", async (page, { pi, A, C, secret }, writes) => {
			await page.open(pathTo([pi, A, C], "/-/t2?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await writes.store((store, ctx) =>
				store.moveWorkspace(
					{ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(secret) },
					ctx,
				),
			);
			await at(page, pathTo([pi, secret, C], "/-/t2?app=p4-test-app.app"));
			// The test app shows only what is below one of its kind's places.
			await page.browser.wait(`document.querySelector('[data-things-app-cannot-show="p4-test-app.app"]') !== null`);
		});
	});

	it("follows a Back to an entry from before the move; after a reload the old path is Not available", async () => {
		await paging("anna", async (page, { pi, A, C, O }, writes) => {
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-app]") !== null`);
			await openInPage(page, O);
			await at(page, pathTo([pi, A, O], "?app=p4-test-app.app"));
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: ids.workspace(A), workspace: ids.workspace(C), to: ids.workspace(O) }, ctx),
			);
			await page.browser.back();
			await at(page, pathTo([pi, A, O, C], "?app=p4-test-app.app"));
			await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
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
			// A plain place with Kim's own workspace in it: nothing on their path opens with an app.
			const plain = await writes.workspace("Plain", pi);
			const own = await writes.workspace("Own", plain);
			await writes.role({ kind: "person", person: tree.person.kim }, "editor", { workspace: own });
			await page.open(pathTo([pi, plain, own], "/-/t2?app=p4-test-app.global"));
			await page.browser.wait(`document.querySelector("[data-app]")?.dataset.tab === "t2"`);
			const count = (await page.browser.history()).urls.length;
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: pi, workspace: plain, to: ids.workspace(secret) }, ctx),
			);
			await at(page, pathTo([pi, secret, plain, own], "/-/t2?app=p4-test-app.global"));
			assert.equal((await page.browser.history()).urls.length, count);
		});
	},
);

// ERNDL-1550: an ancestor's move below a place opening with another app takes the page there.
it(
	"follows an ancestor's move below a place opening with another app to that app",
	{ skip: BROWSER_SKIP },
	async () => {
		await paging("kim", async (page, tree, writes) => {
			const { pi, N } = tree;
			const plain = await writes.workspace("Plain", pi);
			const own = await writes.workspace("Own", plain);
			await writes.role({ kind: "person", person: tree.person.kim }, "editor", { workspace: own });
			await page.open(pathTo([pi, plain, own], "?app=p4-test-app.global"));
			await page.browser.wait(`document.querySelector('[data-app="p4-test-app.global"]') !== null`);
			await writes.store((store, ctx) =>
				store.moveWorkspace({ parent: pi, workspace: plain, to: ids.workspace(N) }, ctx),
			);
			await at(page, pathTo([pi, tree.A, N, plain, own], "?app=p4-test-app.nested"));
		});
	},
);
