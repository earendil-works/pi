// The app switcher (`app-switcher.tsx`, `switcher.ts`) on page stand-ins (`chrome-stand-ins.tsx`, a second plugin's
// app listed after the test app's three; the browser's `workspace-switcher.test.ts`, ERNDL-1768): its menu every listed
// app in plugin order, named by its title, the drawing one marked current, the same on a desktop and a phone; at home
// home's app current, a pick going home with `?app=`; a pick shows the place in that app, the path kept, also where the
// place opens with another app, π going home; one hold of Pi for the page across those moves, none on opening; the
// trigger says "Apps" where the page is denied.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** Every app of the test world, in plugin order. */
const EVERY = "p4-test-app.global p4-test-app.app p4-test-app.nested p4-test-home.launcher";

/** The open switcher's app entries. */
const entries = () => [...document.querySelectorAll<HTMLElement>("[data-switcher-popup] [data-switcher-app]")];

/** The trigger's text. */
const trigger = () => document.querySelector("[data-switcher]")?.textContent;

/** The open switcher's entry marked current (the app drawing the page). */
const current = () =>
	document.querySelector<HTMLElement>('[data-switcher-popup] [data-switcher-app][aria-current="page"]')?.dataset
		.switcherApp ?? null;

/** Opens the switcher and waits until its entries are every app's. */
async function opened(page: PageStandIns): Promise<void> {
	await page.user.click(document.querySelector<HTMLElement>("[data-switcher]")!);
	await waitFor(() =>
		assert.equal(
			entries()
				.map((entry) => entry.dataset.switcherApp)
				.join(" "),
			EVERY,
			"every app",
		),
	);
}

/** Picks the open switcher's entry of `app`. */
const pick = (page: PageStandIns, app: string) =>
	page.user.click(document.querySelector<HTMLElement>(`[data-switcher-popup] [data-switcher-app="${app}"]`)!);

/** Waits until the page is at `url`. */
const at = (page: PageStandIns, url: string) => waitFor(() => assert.equal(page.history.url, url, `at ${url}`));

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the app switcher on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`lists every app in plugin order, named by its title, the drawing one current (${viewport.phone ? "phone" : "desktop"})`, async () => {
			page = await chromeStandIns(
				{ address: `/w/${PI}/${A}/${C}?app=p4-test-app.app`, plugins: ["test-home"], viewport },
				context,
			);
			// Named apart from the apps' titles: the trigger names the app drawing, not its place.
			page.behavior.rename(A, "Team");
			await waitFor(() => assert.ok(document.querySelector('[data-app="p4-test-app.app"]') !== null, "the app"));
			await waitFor(() => assert.equal(trigger(), "App", "the trigger names the app"));
			await opened(page);
			assert.equal(
				entries()
					.map((entry) => entry.textContent)
					.join(","),
				"Global,App,Nested,Launcher",
			);
			assert.equal(current(), "p4-test-app.app");
		});

	it("at home lists every app, home's the current one, a pick going home with ?app=", async () => {
		page = await chromeStandIns({ who: "kim", address: "/", plugins: ["test-home"] }, context);
		await at(page, "/?app=p4-test-app.global");
		await opened(page);
		assert.equal(current(), "p4-test-app.global");
		await pick(page, "p4-test-app.app");
		await at(page, "/?app=p4-test-app.app");
	});

	it("keeps the path for a pick, also where the place opens with another app, π goes home; Pi held once, nothing on opening", async () => {
		page = await chromeStandIns(
			{ address: `/w/${PI}/${A}/${C}?app=p4-test-app.app`, plugins: ["test-home"] },
			context,
		);
		await waitFor(() => assert.equal(trigger(), "App", "the trigger names the app"));
		const held = page.frames.holds().length;
		await opened(page);
		assert.equal(page.frames.holds().length, held, "opening the switcher holds nothing");
		await pick(page, "p4-test-home.launcher");
		await at(page, `/w/${PI}/${A}/${C}?app=p4-test-home.launcher`);
		await waitFor(() => assert.equal(trigger(), "Launcher"));
		// The nested app at C, which A opens with the test app: the switcher shows C in it.
		await page.user.click(document.querySelector<HTMLElement>("[data-switcher]")!);
		await waitFor(() => assert.ok(entries().length > 0, "the switcher open"));
		await pick(page, "p4-test-app.nested");
		await at(page, `/w/${PI}/${A}/${C}?app=p4-test-app.nested`);
		await waitFor(() =>
			assert.equal(document.querySelector<HTMLElement>('[data-app="p4-test-app.nested"]')?.dataset.root, ""),
		);
		await waitFor(() => assert.equal(trigger(), "Nested"));
		await page.user.click(document.querySelector<HTMLElement>("[data-switcher-pi]")!);
		await at(page, "/?app=p4-test-app.global");
		// Pi held as `useWorkspace(PI_WORKSPACE)` does (`""`), once for the page.
		const pis = page.frames
			.holds()
			.filter(({ contract, params }) => contract === "pi.things.workspace" && JSON.parse(params).workspace === "");
		assert.equal(pis.length, 1, "Pi held once for the page");
	});

	// Opus, ERNDL-1271 round 1, N5: the trigger said Home on a workspace's page until its place was known.
	it("says Apps, not Home, on a page whose place is denied", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}/p/nobody` }, context);
		await waitFor(() => assert.equal(trigger(), "Apps"));
	});
});
