// The switcher's pick in the address (`?pick=`, ERNDL-1550) in a browser, on a desktop and on a phone: an app picked
// from the switcher stays through every move (`openTarget`, a crumb), also through a place that opens with that same
// app and the move after it, and the app's own piece moves; Back and a reload keep it; a new pick replaces it; the
// switcher's entry of the place's own app, and Home, end it, and moves hand over again. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/p4/v1/testing";
import { at, chromePage, historyMoves, pathTo, recordHistory } from "./chrome-page.ts";

const NESTED = "p4-test-app.nested";
const GLOBAL = "p4-test-app.global";
const APP = "p4-test-app.app";

/** The page's chrome at a width: the desktop's menu and bar, or the phone's places sheet. */
type Look = { readonly name: string; readonly viewport: Viewport | undefined; readonly phone: boolean };

const LOOKS: readonly Look[] = [
	{ name: "desktop", viewport: undefined, phone: false },
	{ name: "phone", viewport: PHONE, phone: true },
];

/** Picks `app` from the switcher (the phone's places sheet). */
async function pick(page: OpenedPage, look: Look, app: string): Promise<void> {
	if (look.phone) {
		await page.browser.click("[data-place]");
		await page.browser.click(`[data-places-sheet] [data-switcher-app="${app}"]`);
	} else {
		await page.browser.click("[data-switcher]");
		await page.browser.click(`[data-switcher-popup] [data-switcher-app="${app}"]`);
	}
}

/** Picks Home from the switcher. */
async function home(page: OpenedPage, look: Look): Promise<void> {
	if (look.phone) {
		await page.browser.click("[data-place]");
		await page.browser.click("[data-places-sheet] [data-switcher-home]");
	} else {
		await page.browser.click("[data-switcher]");
		await page.browser.click("[data-switcher-popup] [data-switcher-home]");
	}
}

/** Clicks the crumb of `workspace` (the phone's in its places sheet). */
async function crumb(page: OpenedPage, look: Look, workspace: string): Promise<void> {
	if (look.phone) {
		await page.browser.click("[data-place]");
		await page.browser.click(`[data-places-sheet] [data-crumb="${workspace}"]`);
	} else {
		await page.browser.click(`[data-crumbs] [data-crumb="${workspace}"]`);
	}
}

/** Opens the workspace `id` through the app's opening probe (`openTarget`, naming no choice). */
async function openTarget(page: OpenedPage, id: string): Promise<void> {
	await page.browser.evaluate(`document.querySelector('[data-open-id]').value = ${JSON.stringify(id)}`);
	await page.browser.click("[data-open-target]");
}

/**
 * Waits for `app` drawing the page, named by the address as `choice` (`app` or `pick`), with its path ending at `id`.
 */
async function drawn(page: OpenedPage, app: string, choice: "app" | "pick", id: string): Promise<void> {
	await page.browser.wait(
		`(({ dataset: d }) => d.choice === "${choice}" && d.path.endsWith("${id}"))(document.querySelector('[data-app="${app}"]') ?? { dataset: {} })`,
	);
}

describe("the switcher's pick in the address", { skip: BROWSER_SKIP }, () => {
	for (const look of LOOKS) {
		// Astra, ERNDL-1550 round 1: the pick was forgotten once a move reached a place opening with the picked app.
		it(`stays through a place that opens with the picked app and the move after it, one push each (${look.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordHistory(page);
					await page.open(pathTo([pi, A, C]));
					await at(page, pathTo([pi, A, C], `?app=${APP}`));
					await pick(page, look, NESTED);
					await at(page, pathTo([pi, A, C], `?pick=${NESTED}`));
					await drawn(page, NESTED, "pick", C);
					const before = (await historyMoves(page)).length;
					// N opens with the nested app itself: the pick stays a pick.
					await openTarget(page, N);
					await at(page, pathTo([pi, A, N], `?pick=${NESTED}`));
					await drawn(page, NESTED, "pick", N);
					// A opens with the test app: a crumb never ends a pick.
					await crumb(page, look, A);
					await at(page, pathTo([pi, A], `?pick=${NESTED}`));
					await drawn(page, NESTED, "pick", A);
					if (!look.phone) assert.deepEqual((await historyMoves(page)).slice(before), ["pushState", "pushState"]);
					// Back keeps it, as the address does.
					await page.browser.back();
					await at(page, pathTo([pi, A, N], `?pick=${NESTED}`));
					await drawn(page, NESTED, "pick", N);
				},
				{ viewport: look.viewport },
			);
		});

		it(`is kept by a reload, replaced by a new pick, ended by the place's own app, then moves hand over (${look.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A, N }) => {
					await page.open(pathTo([pi, A, N], `?pick=${GLOBAL}`));
					await drawn(page, GLOBAL, "pick", N);
					await page.browser.reload();
					await at(page, pathTo([pi, A, N], `?pick=${GLOBAL}`));
					await drawn(page, GLOBAL, "pick", N);
					// The app's own piece moves keep it too.
					await page.browser.click('[data-tab-go="t1"]');
					await at(page, pathTo([pi, A, N], `/-/t1?pick=${GLOBAL}`));
					// A new pick replaces it.
					await pick(page, look, APP);
					await at(page, pathTo([pi, A, N], `?pick=${APP}`));
					await drawn(page, APP, "pick", N);
					// N's own app (it opens with the nested app) is named with `?app=`: the pick ends.
					await pick(page, look, NESTED);
					await at(page, pathTo([pi, A, N], `?app=${NESTED}`));
					await drawn(page, NESTED, "app", N);
					// Without a pick, a crumb to A hands the nested app over to A's.
					await crumb(page, look, A);
					await at(page, pathTo([pi, A], `?app=${APP}`));
					await drawn(page, APP, "app", A);
				},
				{ viewport: look.viewport },
			);
		});

		it(`is ended by Home (${look.name})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					await page.open(pathTo([pi, A], `?pick=${NESTED}`));
					await drawn(page, NESTED, "pick", A);
					await home(page, look);
					// Home names no app, so the page host resolves it: its first app, named with `?app=`.
					await at(page, `/?app=${GLOBAL}`);
					await page.browser.wait(`document.querySelector('[data-app="${GLOBAL}"]')?.dataset.choice === "app"`);
				},
				{ viewport: look.viewport },
			);
		});
	}
});
