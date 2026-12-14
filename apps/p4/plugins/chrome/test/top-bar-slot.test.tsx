// The top bar's slot (`top-bar-slot.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the browser's
// `top-bar-slot.test.ts`, ERNDL-1768): nothing of it on a wide viewport; on a phone its children only in the open View
// sheet's "This tab", gone with the sheet at Back; only the page's top view fills it, a hosted view's own slot (a tabs
// host nested in a tab) never.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { PHONE } from "@earendil-works/p4/v1/testing";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { A, C, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

/** The tabs host's slot content. */
const slot = () => document.querySelector("[data-slot='tabs']");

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

describe("the top bar's slot on stand-ins", () => {
	it("renders nothing on a wide viewport", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.tabs` }, context);
		await waitFor(() => assert.ok(document.querySelector("[data-tabs]") !== null, "the tabs host"));
		assert.ok(slot() === null, "no slot on a wide viewport");
	});

	it("renders into the open View sheet on a phone, and goes with it", async () => {
		page = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.tabs`, viewport: PHONE }, context);
		await waitFor(() => assert.ok(document.querySelector("[data-tabs]") !== null, "the tabs host"));
		assert.ok(slot() === null, "no slot before the sheet opens");
		await page.user.click(document.querySelector<HTMLElement>("[data-view-button]")!);
		await waitFor(() => assert.ok(slot()?.closest("[data-view-sheet]") != null, "the slot in the View sheet"));
		page.back();
		await waitFor(() => assert.ok(slot() === null, "gone with the sheet"));
	});

	// Astra, ERNDL-1271 round 1, must 4: both hosts' controls filled "This tab".
	it("holds only the top view's controls, not a hosted view's own", async () => {
		page = await chromeStandIns(
			{ address: `/w/${PI}/${A}/-/${C}~p4-test-app.tabs?view=p4-test-app.tabs`, viewport: PHONE },
			context,
		);
		await waitFor(() => assert.equal(document.querySelectorAll("[data-tabs]").length, 2, "both tabs hosts"));
		await page.user.click(document.querySelector<HTMLElement>("[data-view-button]")!);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-view-sheet] [data-slot-tab]") !== null, "This tab's controls"),
		);
		// The top host's focused tab; the nested host in it focuses nothing of its own.
		assert.deepEqual(
			[...document.querySelectorAll<HTMLElement>("[data-view-sheet] [data-slot-tab]")].map(
				(each) => each.dataset.slotTab,
			),
			[C],
		);
	});
});
