// The page host, the view order and hosting in a browser (`page-view.ts`, `page-view.tsx`, `hosted-view.tsx`,
// `app-reading.ts`), on the test app (`test/plugins/test-app/`): an address lacking its view gets the resolved one in
// place (no Back step); a link to a child of the app is canonicalized to the app's workspace, for a member and a guest of
// the child alike, the guest's app view at the child; the guest is denied the app's start; one address carries three
// levels (the app's open, the child pane's tab, the items' focused pane) and Back steps through them; an opened id the
// app no longer shows gives the guest the child's own view and a member the start; the Settings face and its stray
// piece; the home view; Pi opens no view of its own here (Super Admin's isn't installed: Settings); the tabs host keeps
// the focused tab's piece in the address and the others' in storage, a reload restoring them. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type Source } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, openPage, PHONE } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";

const BY: Source = { kind: "plugin", plugin: "test" };
const PLUGINS = ["test/plugins/test-app"];

/** The workspaces of a test: the app A, its child C, a child it doesn't show O, a nested app N with a child M. */
type Tree = {
	readonly pi: string;
	readonly A: string;
	readonly C: string;
	readonly O: string;
	readonly N: string;
	readonly M: string;
};

/** A page signed in as `id`, on a tree where Anna is in A and Kim only in C; closed however `fn` ends. */
async function paging(id: "anna" | "kim", fn: (page: OpenedPage, tree: Tree) => Promise<void>, viewport = DESKTOP) {
	const page = await openPage({ plugins: PLUGINS, as: { kind: "person", id, name: id }, viewport }, context);
	try {
		const tree = await page.server.host.root(async (ctx) => {
			const store = await ctx.get(ThingsStore, {});
			const pi = (await store.workspaces.children.page({ parent: "" }, 1, ctx)).items[0]!.workspace;
			const make = (kind: string, parent: string, name: string) =>
				store.makeWorkspace({ kind, workspace: parent, name, input: {}, by: BY }, ctx);
			const A = await make("test-app.app", pi, "App");
			const C = await make("test-app.child", A, "Child");
			const O = await make("test-app.other", A, "Other");
			const N = await make("test-app.nested", A, "Nested");
			const M = await make("test-app.child", N, "Inner");
			await store.putParty({ workspace: A, party: { kind: "person", person: "anna" }, source: BY }, ctx);
			await store.putParty({ workspace: C, party: { kind: "person", person: "kim" }, source: BY }, ctx);
			return { pi, A, C, O, N, M };
		}, context);
		await fn(page, tree);
		assert.deepEqual(page.browser.errors, []);
	} finally {
		await page.close(context);
	}
}

/** Waits until the page's address is `path`. */
async function at(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(path)}`);
}

describe("the page host", { skip: BROWSER_SKIP }, () => {
	it("writes the resolved view into an address lacking it, in place", async () => {
		await paging("anna", async (page, { N, O, M }) => {
			await page.open(`/w/${O}`);
			await at(page, `/w/${O}/settings`);
			// A child of the nested app inherits that app, not the outer one.
			await page.open(`/w/${M}`);
			await at(page, `/w/${N}/${M}?view=test-app.nested`);
			const history = await page.browser.history();
			assert.equal(history.urls.filter((url) => url.includes(O)).length, 1);
		});
	});

	it("canonicalizes a child's link to the app's workspace, for a member and a guest alike", async () => {
		for (const who of ["anna", "kim"] as const) {
			await paging(who, async (page, { A, C }) => {
				await page.open(`/w/${C}`);
				await at(page, `/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(
					`document.querySelector("[data-app]")?.dataset.app === ${JSON.stringify(who === "kim" ? C : A)}`,
				);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-app]").dataset.open`), C);
				// The View menu's owner is the opened workspace (`opens`), not the app's.
				assert.equal(
					JSON.parse(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.owner`))
						.workspace,
					C,
				);
			});
		}
	});

	it("denies a guest of the child the app's start", async () => {
		await paging("kim", async (page, { A }) => {
			await page.open(`/w/${A}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
		});
	});

	it("carries three levels in one address, and Back steps through them", async () => {
		await paging("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}/${C}?view=test-app.app`);
			await page.browser.wait(`document.querySelector("[data-child-pane]") !== null`);
			await page.browser.click(`[data-tab-go="t2"]`);
			await at(page, `/w/${A}/${C}/t2?view=test-app.app`);
			await page.browser.click(`[data-pane-tab="p2"] [role="tab"]`);
			await at(page, `/w/${A}/${C}/t2/p2?view=test-app.app`);
			await page.browser.back();
			await at(page, `/w/${A}/${C}/t2?view=test-app.app`);
			await page.browser.back();
			await at(page, `/w/${A}/${C}?view=test-app.app`);
		});
	});

	it("gives an opened id the app doesn't show: the member the start, the guest of another its own view", async () => {
		await paging("anna", async (page, { A, O, M }) => {
			await page.open(`/w/${A}/${O}?view=test-app.app`);
			await at(page, `/w/${A}?view=test-app.app`);
			await page.open(`/w/${A}/${M}?view=test-app.app`);
			await at(page, `/w/${A}?view=test-app.app`);
		});
	});

	it("replaces a Settings face's stray piece, and shows home at /", async () => {
		await paging("anna", async (page, { A }) => {
			await page.open(`/w/${A}/settings/x`);
			await at(page, `/w/${A}/settings`);
			await page.open("/w.x");
			await page.browser.wait(`document.querySelector("[data-home]")?.dataset.home === "w.x"`);
		});
	});
});

describe("the tabs host", { skip: BROWSER_SKIP }, () => {
	it("keeps the focused tab's piece in the address and the others' in storage, a reload restoring them", async () => {
		await paging("anna", async (page, { A, C }) => {
			await page.open(`/w/${A}?view=test-app.tabs`);
			await page.browser.type("[data-tab-target]", `${C}~test-app.items`);
			await page.browser.click("[data-tab-open]");
			await at(page, `/w/${A}/${C}~test-app.items?view=test-app.tabs`);
			await page.browser.click(`[data-items] [data-pane-tab="p2"] [role="tab"]`);
			await at(page, `/w/${A}/${C}~test-app.items/p2?view=test-app.tabs`);
			await page.browser.reload();
			await page.browser.wait(`document.querySelector("[data-items]")?.dataset.focused === "p2"`);
		});
	});

	it("shows chips in a grid narrower than 48rem, on a phone", async () => {
		await paging(
			"anna",
			async (page, { A, C }) => {
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(
					`document.querySelector("[data-items] [data-pane-layout]")?.dataset.form === "chips"`,
				);
			},
			PHONE,
		);
	});
});
