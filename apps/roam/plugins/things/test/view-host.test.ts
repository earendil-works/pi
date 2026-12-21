// The page's moves to a target (`useLinks().open` and `replace` with no view host above, `view-host.ts`), in a browser
// on the test app (`test/plugins/test-app/`, its opening probe): a workspace on the shown path opens at once at its
// full address, a prefix of the path (one push, no read); one off the path opens through its arrival address, replaced
// in place once its `Locate` answered (one push, one replace); inside an app it goes to the app the rule of arrivals
// names (a workspace's own Opens with's app, else the drawing app, also one the switcher named); a view asked is named
// outright; outside an app no choice is written and the page resolves it in place; a target asked from a sheet takes
// the sheet's entry; a denied target shows Not available at its arrival address, Back returning; `replace` moves the
// same way with no history step; the Settings face goes in the drawing app's declared Settings piece, else the generic
// face naming the app it came from (`?from=`), a person's (none) naming no choice; the target's defaults (`default`) name no app. The links themselves and
// their arrival: `test/app-links.test.ts`. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, type OpenedPage } from "@earendil-works/pi-roam/v1/testing";
import { at, historyMoves, pathTo, recordHistory } from "../../../test/page-tools.ts";
import { paging } from "../../../test/test-app-page.ts";

const HAS_APP = `document.querySelector("[data-app]") !== null`;

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

/** Types `id` into the opening probe and presses `button`. */
async function opening(
	page: OpenedPage,
	button: "open-target" | "replace-target" | "open-view" | "go-to",
	id: string,
): Promise<void> {
	await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
	await page.browser.type("[data-open-id]", id);
	await page.browser.click(`[data-${button}]`);
}

/** The history moves `page` makes from now on, after `act`. */
async function movesOf(page: OpenedPage, act: () => Promise<void>): Promise<readonly string[]> {
	const before = (await historyMoves(page)).length;
	await act();
	return (await historyMoves(page)).slice(before);
}

describe("the page's moves", { skip: BROWSER_SKIP }, () => {
	it("open a workspace on the shown path at once, keeping the app: one push, no read", async () => {
		await paging("anna", async (page, { pi, A, C }) => {
			await recordHistory(page);
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			const moves = await movesOf(page, async () => {
				await opening(page, "open-target", A);
				await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			});
			assert.deepEqual(moves, ["pushState"]);
		});
	});

	it("open one off the path through its arrival address, keeping the app: one push, one replace", async () => {
		await paging("anna", async (page, { pi, A, C, O }) => {
			await recordHistory(page);
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			const moves = await movesOf(page, async () => {
				await opening(page, "open-target", O);
				await at(page, pathTo([pi, A, O], "?app=roam-test-app.app"));
			});
			assert.deepEqual(moves, ["pushState", "replaceState"]);
		});
	});

	it("replace the entry the same ways, with no history step", async () => {
		await paging("anna", async (page, { pi, A, C, O }) => {
			await recordHistory(page);
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			const entries = (await page.browser.history()).urls.length;
			const onPath = await movesOf(page, async () => {
				await opening(page, "replace-target", A);
				await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			});
			assert.deepEqual(onPath, ["replaceState"], "on the shown path: in place at once");
			await page.browser.wait(HAS_APP);
			const offPath = await movesOf(page, async () => {
				await opening(page, "replace-target", O);
				await at(page, pathTo([pi, A, O], "?app=roam-test-app.app"));
			});
			assert.deepEqual(
				offPath,
				["replaceState", "replaceState"],
				"off it: the arrival address, then its resolution",
			);
			assert.equal((await page.browser.history()).urls.length, entries, "no history step");
		});
	});

	it("name no choice outside an app: the page resolves it in place", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?view=roam-test-app.child"));
			await page.browser.wait(`document.querySelector("[data-child-own]") !== null`);
			const before = (await page.browser.history()).urls.length;
			await opening(page, "open-target", N);
			// N opens with the nested app: it draws there.
			await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
			assert.equal((await page.browser.history()).urls.length, before + 1, "one step, resolved in place");
		});
	});

	it("open a target asked from a sheet once its path is in, the sheet's entry taken", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			const before = (await page.browser.history()).index;
			await page.browser.click("[data-probe-sheet-open]");
			await page.browser.wait(`document.querySelector("[data-probe-sheet]") !== null`);
			await page.browser.type("[data-probe-sheet] [data-open-id]", N);
			await page.browser.click("[data-probe-sheet] [data-open-target]");
			// N opens with the nested app: the move goes there.
			await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
			assert.equal((await page.browser.history()).index, before + 1);
		});
	});

	it("show a denied target Not available at its arrival address; Back returns", async () => {
		await paging("anna", async (page, { pi, A, C, secret }) => {
			const start = pathTo([pi, A, C], "?app=roam-test-app.app");
			await page.open(start);
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", secret);
			await at(page, `/at/w/${secret}?from=roam-test-app.app`);
			await page.browser.wait(NOT_AVAILABLE);
			await page.browser.back();
			await at(page, start);
			await page.browser.wait(HAS_APP);
		});
	});
});

describe("the page's moves to a Settings face", { skip: BROWSER_SKIP }, () => {
	// Mario's screenshot: the game lab's ⚙ opened its Settings as a page no app drew ("Apps ▾").
	it("stay in an app that shows Settings faces itself, also one drawing a place its path gives another", async () => {
		await paging("anna", async (page, { pi, A, C, N, M }) => {
			await page.open(pathTo([pi, A, N, M], "?app=roam-test-app.nested"));
			await page.browser.wait(HAS_APP);
			const before = (await page.browser.history()).index;
			await page.browser.type("[data-open-id]", N);
			await page.browser.click("[data-open-settings]");
			await at(page, pathTo([pi, A, N], "/-/settings?app=roam-test-app.nested"));
			await page.browser.wait(
				`document.querySelector('[data-app="roam-test-app.nested"]')?.dataset.tab === "settings"`,
			);
			assert.equal((await page.browser.history()).index, before + 1);
			await page.browser.back();
			await at(page, pathTo([pi, A, N, M], "?app=roam-test-app.nested"));
			// The switcher's view of C in the nested app (A's path gives the test app): its Settings stay in the nested app.
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.nested"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", C);
			await page.browser.click("[data-open-settings]");
			await at(page, pathTo([pi, A, C], "/-/settings?app=roam-test-app.nested"));
		});
	});

	// Astra, round 1, must 4: a person or a group has no Settings face; asked for, it opens naming no choice.
	it("open the generic face from an app declaring none, and a person, which has none, naming no choice", async () => {
		await paging("anna", async (page, { pi, A, C }, writes) => {
			const pat = await writes.person("Pat", ids.workspace(A));
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", A);
			await page.browser.click("[data-open-settings]");
			// The generic face names the app it came from, its top link going back there.
			await at(page, pathTo([pi, A], "/settings?from=roam-test-app.app"));
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			await page.browser.type("[data-open-id]", A);
			await page.browser.type("[data-open-person]", pat);
			await page.browser.click("[data-open-settings]");
			// No Settings face for a person: the drawing app stays, as for any person.
			await at(page, pathTo([pi, A], `/p/${pat}?app=roam-test-app.app`));
			await page.browser.wait(
				`document.querySelector("[data-app]")?.dataset.focus === ${JSON.stringify(`p.${A}.${pat}`)}`,
			);
		});
	});
});

describe("the page's moves inside an app", { skip: BROWSER_SKIP }, () => {
	// One rule for moves and links: a workspace whose own Opens with names an app opens in it; anything else stays in the
	// app drawing the page, also one the switcher named.
	it("hand over to the app the place's own Opens with names, else stay; a view asked is named outright", async () => {
		await paging("anna", async (page, { pi, A, C, N, M, O, person }, writes) => {
			// Below N (opening with the nested app) a workspace opening with the test app: the move goes there.
			const deeper = await writes.workspace("Deeper app", ids.workspace(N), ids.kind("roam-test-app.app"));
			// Beside A a workspace Anna is in: nothing on its path opens with an app.
			const place = await writes.workspace("Place", pi);
			await writes.role({ kind: "person", person: person.anna }, "editor", { workspace: place });
			await page.open(pathTo([pi, A, N, M], "?app=roam-test-app.nested"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", deeper);
			await at(page, pathTo([pi, A, N, deeper], "?app=roam-test-app.app"));
			await page.open(pathTo([pi, A, N, M], "?app=roam-test-app.nested"));
			await page.browser.wait(HAS_APP);
			// N, on the shown path: it picks the nested app itself, which stays.
			await opening(page, "open-target", N);
			await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
			// A, above N, opens with the test app: the nested app hands over to it.
			await opening(page, "open-target", A);
			await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
			// The global app, as the switcher shows C in it: O has no Opens with of its own (A's above it doesn't count), so
			// the move stays in the global app.
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.global"));
			await page.browser.wait(HAS_APP);
			await opening(page, "open-target", O);
			await at(page, pathTo([pi, A, O], "?app=roam-test-app.global"));
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			// The workspace: no Opens with of its own, the test app stays, and can't show it.
			await opening(page, "open-target", place);
			await at(page, pathTo([pi, place], "?app=roam-test-app.app"));
			await page.browser.wait(`document.querySelector("[data-things-app-cannot-show]") !== null`);
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
			await page.browser.wait(HAS_APP);
			// A view asked: named outright, whatever draws.
			await opening(page, "open-view", A);
			await at(page, pathTo([pi, A], "?view=roam-test-app.wide"));
		});
	});

	it("go to the target's defaults, keeping no app; Back returns", async () => {
		await paging("anna", async (page, { pi, A, C, N }) => {
			await page.open(pathTo([pi, A, C], "?app=roam-test-app.global"));
			await page.browser.wait(HAS_APP);
			await opening(page, "go-to", N);
			// No app named: the page picks the app N's Opens with names.
			await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
			await page.browser.back();
			await at(page, pathTo([pi, A, C], "?app=roam-test-app.global"));
		});
	});
});
