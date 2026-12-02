// The page host, the view order and hosting in a browser (`page-view.ts`, `page-view.tsx`, `hosted-view.tsx`,
// `app-reading.ts`), on the test app (`test/plugins/test-app/`): an address lacking its view gets the resolved one in
// place (no Back step); a link to a child of the app is canonicalized to the app's workspace, for a member and a guest
// of the child alike, the guest's app view at the child; the guest is denied the app's start; one address carries three
// levels (the app's open, the child pane's tab, the items' focused pane) and Back steps through them; an opened id the
// app no longer shows gives the guest the child's own view and a member the start; the Settings face and its stray
// piece; home: `/` pinned in place to the first home view by plugin name, the install's default over it and the
// address's view over that, a stale `?view=` replaced and the piece kept (a piece addressed to one home view reaches it
// only with its `?view=`), at the phone's and the desktop's width, light and dark; Pi opens no view of its own here
// (Super Admin's isn't installed: Settings); the tabs host keeps the focused tab's piece in the address and the others'
// in storage, a reload restoring them. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../contract.server.ts";
import { at, paging, personOf } from "./test-app-page.ts";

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

	// Opus S1, round 1: an inert target opens no view, also a workspace of a kind with no app (its Settings face).
	it("shows Not available at a plain workspace the reader holds inert, on the way to where they are present", async () => {
		await paging("kim", async (page, tree, writes) => {
			const outer = await writes.workspace("Outer", tree.pi);
			const inner = await writes.workspace("Inner", outer);
			await writes.putIn(personOf(tree, "kim"), inner);
			await page.open(`/w/${outer}`);
			await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
		});
	});

	// Opus S1, round 1: an inert target opens no view (the view order's branch, no `?view`).
	it("shows a guest of the child Not available at the inert workspace above it, its own address", async () => {
		await paging("kim", async (page, { A }) => {
			await page.open(`/w/${A}`);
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

	it("replaces a Settings face's stray piece", async () => {
		await paging("anna", async (page, { A }) => {
			await page.open(`/w/${A}/settings/x`);
			await at(page, `/w/${A}/settings`);
		});
	});
});

describe("home", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["phone", PHONE],
		["desktop", DESKTOP],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			const look = `${width}, ${colorScheme}`;

			it(`pins the first home view by plugin name in place, a stale one replaced and the piece kept (${look})`, async () => {
				await paging(
					"anna",
					async (page) => {
						await page.open("/");
						await at(page, "/?view=test-app.home");
						await page.browser.wait(`document.querySelector("[data-home]")?.dataset.home === ""`);
						assert.equal((await page.browser.history()).urls.filter((url) => url.endsWith("/")).length, 0);
						await page.open("/w.x");
						await at(page, "/w.x?view=test-app.home");
						await page.browser.wait(`document.querySelector("[data-home]")?.dataset.home === "w.x"`);
						await page.open("/w.x?view=gone");
						await at(page, "/w.x?view=test-app.home");
						await page.browser.screenshot(`${SHOTS}/home-first-${width}-${colorScheme}.png`);
					},
					{ viewport, colorScheme, plugins: ["test/plugins/test-home"] },
				);
			});

			it(`takes the install's default over the first, and the address's view over the default (${look})`, async () => {
				await paging(
					"anna",
					async (page) => {
						await page.server.host.root(
							async (ctx) => (await ctx.get(ThingsStore, {})).setHomeView({ view: "test-home.launcher" }, ctx),
							context,
						);
						await page.open("/");
						await at(page, "/?view=test-home.launcher");
						await page.browser.wait(`document.querySelector("[data-launcher]") !== null`);
						await page.open("/w.x?view=test-app.home");
						await page.browser.wait(`document.querySelector("[data-home]")?.dataset.home === "w.x"`);
						assert.equal(await page.browser.evaluate("location.search"), "?view=test-app.home");
						// Astra, rw-1254h round 1, must 2: a link made for one home view names it, so another default
						// doesn't take its piece (Super Admin's tab keys, ERNDL-1274's links).
						await page.open("/plugins");
						await at(page, "/?view=test-home.launcher");
						await page.open("/plugins?view=test-app.home");
						await page.browser.wait(`document.querySelector("[data-home]")?.dataset.home === "plugins"`);
						// A default no home view has is skipped: the first by plugin name opens.
						await page.server.host.root(
							async (ctx) => (await ctx.get(ThingsStore, {})).setHomeView({ view: "gone.view" }, ctx),
							context,
						);
						await page.open("/");
						await at(page, "/?view=test-app.home");
						await page.browser.screenshot(`${SHOTS}/home-default-${width}-${colorScheme}.png`);
					},
					{ viewport, colorScheme, plugins: ["test/plugins/test-home"] },
				);
			});
		}
	}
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
			{ viewport: PHONE },
		);
	});
});
