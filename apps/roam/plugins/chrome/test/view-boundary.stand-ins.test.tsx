// The view's boundary (`view-boundary.tsx`) on page stand-ins (`chrome-stand-ins.tsx`): a view that throws shows its
// error in its place, the bar kept, the boundary reporting it; at another address it starts afresh. An app whose view
// throws has its error inset as a view's (`data-inset`; the padding seen in the browser: `frame.test.ts`), its items
// gone with it and the chrome's account kept, until it renders again, to the main area's edges, in the same bar.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { PageStandIns } from "@earendil-works/pi-roam/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TestFilledApp } from "../../../test/plugins/test-app/contract.ts";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

describe("the view's boundary on stand-ins", () => {
	it("shows a view's error in its place, keeps the bar, and starts afresh at another address", async () => {
		const p = await chromeStandIns(
			{ address: `/w/${PI}/${A}?view=roam-test-app.throws`, expectErrors: "the test app's view throws" },
			context,
		);
		page = p;
		await waitFor(() => assert.ok(document.querySelector("[data-view-error]") !== null, "the view's error"));
		assert.ok(document.querySelector("[data-top-bar]") !== null, "the bar kept");
		assert.ok(document.querySelector("[data-view-error]")?.textContent?.includes("This view stopped with an error."));
		history.pushState({ roamEntry: crypto.randomUUID() }, "", "/");
		await waitFor(() =>
			assert.ok(document.querySelector("[data-app='roam-test-app.global']") !== null, "home's app"),
		);
		assert.ok(document.querySelector("[data-view-error]") === null, "started afresh");
		// The boundary reports it (Opus, ERNDL-1271 round 1, N6), React logs what it caught; nothing else.
		const reported = p.errors.map(String);
		assert.ok(
			reported.some((error) => error.includes("chrome: the page's view failed")),
			reported.join("\n"),
		);
		assert.ok(
			reported.every((error) => error.includes("the test app's view threw")),
			reported.join("\n"),
		);
	});

	it("insets an app's failed view, its items gone, the account kept, until it renders again", async () => {
		const p = await chromeStandIns(
			{ address: `/-/fine?app=${TestFilledApp}`, expectErrors: "the app's view throws at /-/throws" },
			context,
		);
		page = p;
		const inset = () => document.querySelector<HTMLElement>("[data-frame]")?.dataset.inset;
		await waitFor(() =>
			assert.ok(document.querySelector("[data-title-bar] [data-filled-bar]") !== null, "the app's items"),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-title-bar] [data-account]") !== null, "the account"));
		assert.equal(inset(), undefined, "the app to the main area's edges");
		const bar = document.querySelector("[data-title-bar]");
		// Its view throws: the app's items went with it; the bar's end items stay.
		history.pushState({ roamEntry: crypto.randomUUID() }, "", `/-/throws?app=${TestFilledApp}`);
		await waitFor(() => assert.ok(document.querySelector("[data-view-error]") !== null, "the view's error"));
		await waitFor(() => assert.equal(inset(), "", "the failure inset"));
		assert.ok(document.querySelector("[data-filled-bar]") === null, "the app's items gone");
		assert.ok(document.querySelector("[data-title-bar] [data-account]") !== null, "the account kept");
		// It renders again at another address: its own items, to the main area's edges.
		history.pushState({ roamEntry: crypto.randomUUID() }, "", `/-/fine?app=${TestFilledApp}`);
		await waitFor(() => assert.ok(document.querySelector("[data-title-bar] [data-filled-bar]") !== null, "back"));
		await waitFor(() => assert.equal(inset(), undefined, "not inset again"));
		assert.ok(bar !== null && document.querySelector("[data-title-bar]") === bar, "the same bar");
		const reported = p.errors.map(String);
		assert.ok(
			reported.every(
				(error) => error.includes(`${TestFilledApp} threw`) || error.includes("chrome: the page's view failed"),
			),
			reported.join("\n"),
		);
	});
});
