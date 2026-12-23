// An app drawing a place it can't show (`app-cannot-show.tsx`, `AppCannotShow`; target §21) in a page, the
// chrome's page over the test app (`test/plugins/test-app`), whose `roam-test-app.app` shows only targets below one of its
// kind's places, and the home tests' launcher (`test/plugins/test-home`): "<App> can't show <place>." with the place's
// name (a workspace's, a thing's), Open with its default replacing the address with the target's own view (the one the
// page resolves with no app named: one replace, so Back skips the screen that couldn't show it), then the other apps as
// tiles, the drawing app's left out, a tile a push keeping the path with its app picked (`?app=`), Back returning;
// also at the app's start, a place opening with it. The whole app's page (`app-cannot-show.test.ts`): the phone's Open with
// its default, its 48 px target (ERNDL-1768).
// roam-test: plugins test/plugins/test-app

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { WorkspaceId } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { redirect, useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import testApp from "../../../test/plugins/test-app/web.tsx";
import testHome from "../../../test/plugins/test-home/web.tsx";
import { absent, present, worldPage } from "../../../test/world-page.tsx";

const CANNOT = "[data-things-app-cannot-show='roam-test-app.app']";
const APP = ids.view("roam-test-app.app");

/** The page's root, as the page draws it: the chrome's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** The path to `place`, right below Pi. */
const pathTo = (pi: WorkspaceId, place: WorkspaceId, rest = "") => `/w/${pi}/${place}${rest}`;

/**
 * The page of Team's Editor, who is in no place above it, at Team and what `rest` makes of its document Plans, the
 * chrome's root drawn over the test apps; Team opening with the kind-bound app where `opensWithApp`.
 */
async function opened(
	rest: (plans: string) => string,
	viewport: Viewport,
	opensWithApp = false,
): Promise<{ readonly page: ComponentPage; readonly start: string; readonly plans: string }> {
	const made = await worldPage(
		{
			builtIns: ["chrome", "things", "preferences"],
			facets: [
				{ name: "test-app", facet: testApp },
				{ name: "test-home", facet: testHome },
			],
			viewport,
		},
		async ({ pi, team, things, thing }) => {
			const plans = await thing(DocumentKind, "Plans");
			if (opensWithApp) await things.setOpensWith({ workspace: team, opensWith: { kind: "app", app: APP } });
			const start = pathTo(pi, team, rest(plans));
			return { address: start, start, plans };
		},
	);
	made.page.render(<Root />);
	return made;
}

/** Where the page is. */
const here = () => location.pathname + location.search;

/** Waits until the screen says `words`. */
const says = (words: string) => waitFor(() => assert.equal(document.querySelector(`${CANNOT} h2`)?.textContent, words));

/** Waits until the page's address is `path`. */
const at = (path: string) => waitFor(() => assert.equal(here(), path));

/** The kinds of `page`'s history moves since the `since`th. */
const moves = (page: ComponentPage, since: number) => page.moves.slice(since).map(({ kind }) => kind);

describe("an app that can't show a place", () => {
	it("says so with the place's name, Open with its default replacing the address (desktop)", async () => {
		const { page } = await opened(() => "", DESKTOP);
		// The address its own view resolves to, with no app named.
		await waitFor(() => assert.ok(here().includes("?view="), "its own view named"));
		const own = here();
		// The same entry at the app's address: no entry of the view's own is below it.
		redirect(pathTo(page.pi, page.team, `?app=${APP}`));
		await says("App can't show Team.");
		const button = await present(`${CANNOT} [data-things-open-default]:not([disabled])`);
		await page.loaded();
		const since = page.moves.length;
		await page.user.click(button);
		await at(own);
		assert.deepEqual(
			moves(page, since),
			["replace"],
			"one replace: no Back step to the screen that couldn't show it",
		);
		assert.ok(absent(CANNOT), "gone");
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`offers the other apps as tiles, a tile a push keeping the path, Back returning (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const { page, start, plans } = await opened((plans) => `/t/${plans}?app=${APP}`, viewport);
			// A thing's own name.
			await says("App can't show Plans.");
			const tiles = () =>
				[...document.querySelectorAll<HTMLElement>(`${CANNOT} [data-app-tile]`)].map((e) => e.dataset.appTile);
			await waitFor(() =>
				assert.deepEqual(tiles(), ["roam-test-app.global", "roam-test-app.nested", "roam-test-home.launcher"]),
			);
			await page.loaded();
			const since = page.moves.length;
			await page.user.click(await present(`${CANNOT} [data-app-tile="roam-test-home.launcher"]`));
			// A tile is the switcher's entry: the thing's arrival address with `?app=`, replaced in place by the full one.
			await at(pathTo(page.pi, page.team, `/t/${plans}?app=roam-test-home.launcher`));
			assert.deepEqual(moves(page, since), ["push", "replace"]);
			history.back();
			await at(start);
			await present(CANNOT);
		});

	// Astra, ERNDL-1550 round 1: at its own start (no focus) the kind-bound test app drew a place not of its kind.
	it("says so at a place that opens with it but isn't of its kind, the app's start", async () => {
		const { start } = await opened(() => "", DESKTOP, true);
		await at(`${start}?app=${APP}`);
		await says("App can't show Team.");
	});
});
