// The switcher's view of a place in another app on page stand-ins (`chrome-stand-ins.tsx`; the browser's
// `switcher-view.test.ts`, ERNDL-1768): an app picked shows the place in it, one step; moves stay in that app (the test
// app's opening probe, naming no destination) until a place opening with another app; Back and Forward step through
// those entries, back to the place in its own app.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { DESKTOP, PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, N, O, PI } from "./chrome-stand-ins.tsx";

const NESTED = "p4-test-app.nested";
const GLOBAL = "p4-test-app.global";
const APP = "p4-test-app.app";

/** The address of `ids` in the app `app`. */
const pathTo = (ids: readonly string[], app: string) => `/w/${ids.join("/")}?app=${app}`;

/** Clicks what `selector` matches, once drawn. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector(selector) !== null, selector));
	await page.user.click(document.querySelector<HTMLElement>(selector)!);
}

/** Waits until the page is at `url`. */
const at = (page: PageStandIns, url: string) => waitFor(() => assert.equal(page.history.url, url, `at ${url}`));

/** Waits for `app` drawing the page with its path ending at `id`. */
const drawn = (app: string, id: string) =>
	waitFor(() => {
		const shown = document.querySelector<HTMLElement>(`[data-app="${app}"]`)?.dataset;
		assert.ok(shown?.choice === "app" && shown.path?.endsWith(id) === true, `${app} drawing ${id}`);
	});

/** Opens workspace `id` through the app's opening probe (`useLinks().open`, naming no destination). */
async function openById(page: PageStandIns, id: string): Promise<void> {
	await waitFor(() => assert.ok(document.querySelector("[data-open-id]") !== null, "the opening probe"));
	document.querySelector<HTMLInputElement>("[data-open-id]")!.value = id;
	await press(page, "[data-open-target]");
}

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

describe("the switcher's view of a place in another app, on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE])
		it(`shows the place in that app; moves stay in it until a place opening with another app; Back steps back (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const p = await chromeStandIns({ address: `/w/${PI}/${A}/${C}`, viewport }, context);
			page = p;
			await at(p, pathTo([PI, A, C], APP));
			const start = p.history.index;
			await press(p, "[data-switcher]");
			await press(p, `[data-switcher-popup] [data-switcher-app="${GLOBAL}"]`);
			await at(p, pathTo([PI, A, C], GLOBAL));
			await drawn(GLOBAL, C);
			assert.equal(p.history.index, start + 1);
			// O has no Opens with of its own (A's above it doesn't count): the move stays in the app picked.
			await openById(p, O);
			await at(p, pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			assert.equal(p.history.index, start + 2);
			// N opens with the nested app: the move goes there.
			await openById(p, N);
			await at(p, pathTo([PI, A, N], NESTED));
			await drawn(NESTED, N);
			assert.equal(p.history.index, start + 3);
			p.back();
			await at(p, pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			p.back();
			await at(p, pathTo([PI, A, C], GLOBAL));
			p.forward();
			await at(p, pathTo([PI, A, O], GLOBAL));
			await drawn(GLOBAL, O);
			p.back();
			await at(p, pathTo([PI, A, C], GLOBAL));
			await drawn(GLOBAL, C);
			p.back();
			await at(p, pathTo([PI, A, C], APP));
			assert.equal(p.history.index, start);
		});
});
