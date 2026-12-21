// An app drawing a place it can't show (`app-cannot-show.tsx`, `AppCannotShow`; target §21) on page stand-ins, the
// chrome's page over the test app (`test/plugins/test-app`), whose `roam-test-app.app` shows only targets below one of its
// kind's places, and the home tests' launcher (`test/plugins/test-home`): "<App> can't show <place>." with the place's
// name (a workspace's, a thing's), Open with its default replacing the address with the target's own view (the one the
// page resolves with no app named: one replace, so Back skips the screen that couldn't show it), then the other apps as
// tiles, the drawing app's left out, a tile a push keeping the path with its app picked (`?app=`), Back returning;
// also at the app's start, a place opening with it. In a browser (`app-cannot-show.test.ts`): the phone's Open with
// its default, its 48 px target (ERNDL-1768).

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type OpensWith } from "@earendil-works/pi-roam/v1";
import { DocumentKind } from "@earendil-works/pi-roam/v1/markdown-documents";
import { DESKTOP, ids, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, pageStandIns, type StandInPlace } from "@earendil-works/pi-roam/v1/testing/page";
import { useRegistry } from "@earendil-works/pi-roam/v1/web";
import { PageRoot } from "@earendil-works/pi-roam/v1/web/kit";
import { waitFor } from "@testing-library/dom";
import { pathTo } from "../../../test/page-tools.ts";
import testApp from "../../../test/plugins/test-app/web.tsx";
import testHome from "../../../test/plugins/test-home/web.tsx";
import { PI, PLACE } from "./things-stand-ins.tsx";

const CANNOT = "[data-things-app-cannot-show='roam-test-app.app']";
const APP = ids.view("roam-test-app.app");
const place = ids.workspace("place");
const plans = ids.thing("plans", DocumentKind);

/** Pi > Place, where Anna is an Editor, holding Plans; Place opening with `opensWith` when given. */
function tree(opensWith?: OpensWith): StandInPlace {
	return {
		workspace: PI,
		kind: ids.kind("pi.things.pi"),
		name: "Root",
		ticks: "inert",
		children: [
			{
				workspace: place,
				kind: PLACE,
				name: "Place",
				ticks: ["move", "rename", "hide", "share"],
				...(opensWith === undefined ? {} : { opensWith }),
				things: [{ thing: plans, kind: DocumentKind.name, name: "Plans", ticks: ["read"] }],
			},
		],
	};
}

let page: PageStandIns | undefined;

afterEach(async () => {
	const opened = page;
	page = undefined;
	if (opened === undefined) return;
	try {
		assert.deepEqual(opened.errors, []);
	} finally {
		await opened.close(context);
	}
});

/** The page's root, as the page draws it: the chrome's. */
function Root() {
	const Page = useRegistry(PageRoot);
	return Page === undefined ? null : <Page />;
}

/** Anna's page at `address`, at `viewport`, the chrome's root drawn over the test apps. */
async function opened(address: string, viewport: Viewport, opensWith?: OpensWith): Promise<PageStandIns> {
	page = await pageStandIns(
		{
			tree: tree(opensWith),
			kinds: [DocumentKind],
			builtIns: ["chrome", "things", "preferences"],
			facets: [
				{ name: "test-app", facet: testApp },
				{ name: "test-home", facet: testHome },
			],
			address,
			viewport,
		},
		context,
	);
	page.render(<Root />);
	return page;
}

/** The element `selector` finds, once there. */
function present(selector: string): Promise<HTMLElement> {
	return waitFor(() => {
		const found = document.querySelector<HTMLElement>(selector);
		assert.ok(found !== null, `${selector} there`);
		return found;
	});
}

/** Waits until the screen says `words`. */
function says(words: string): Promise<void> {
	return waitFor(() => assert.equal(document.querySelector(`${CANNOT} h2`)?.textContent, words));
}

/** Waits until the page's address is `path`. */
function at(path: string): Promise<void> {
	return waitFor(() => assert.equal(page!.history.url, path));
}

/** The kinds of the history moves since the `since`th. */
const moves = (since: number) => page!.log.moves.slice(since).map(({ kind }) => kind);

describe("an app that can't show a place, on stand-ins", () => {
	it("says so with the place's name, Open with its default replacing the address (desktop)", async () => {
		await opened(pathTo([PI, place]), DESKTOP);
		// The address its own view resolves to, with no app named.
		await waitFor(() => assert.ok(page!.history.url.includes("?view="), "its own view named"));
		const own = page!.history.url;
		await page!.close(context);
		await opened(pathTo([PI, place], `?app=${APP}`), DESKTOP);
		await says("App can't show Place.");
		const button = await present(`${CANNOT} [data-things-open-default]:not([disabled])`);
		const since = page!.log.moves.length;
		await page!.user.click(button);
		await at(own);
		assert.deepEqual(moves(since), ["replace"], "one replace: no Back step to the screen that couldn't show it");
		assert.ok(document.querySelector(CANNOT) === null, "gone");
	});

	for (const viewport of [DESKTOP, PHONE])
		it(`offers the other apps as tiles, a tile a push keeping the path, Back returning (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const start = pathTo([PI, place], `/t/${plans}?app=${APP}`);
			await opened(start, viewport);
			// A thing's own name.
			await says("App can't show Plans.");
			const tiles = () =>
				[...document.querySelectorAll<HTMLElement>(`${CANNOT} [data-app-tile]`)].map((e) => e.dataset.appTile);
			await waitFor(() =>
				assert.deepEqual(tiles(), ["roam-test-app.global", "roam-test-app.nested", "roam-test-home.launcher"]),
			);
			const since = page!.log.moves.length;
			await page!.user.click(await present(`${CANNOT} [data-app-tile="roam-test-home.launcher"]`));
			// A tile is the switcher's entry: the thing's arrival address with `?app=`, replaced in place by the full one.
			await at(pathTo([PI, place], `/t/${plans}?app=roam-test-home.launcher`));
			assert.deepEqual(moves(since), ["push", "replace"]);
			page!.back();
			await at(start);
			await present(CANNOT);
		});

	// Astra, ERNDL-1550 round 1: at its own start (no focus) the kind-bound test app drew a place not of its kind.
	it("says so at a place that opens with it but isn't of its kind, the app's start", async () => {
		const path = pathTo([PI, place]);
		await opened(path, DESKTOP, { kind: "app", app: APP });
		await at(`${path}?app=${APP}`);
		await says("App can't show Place.");
	});
});
