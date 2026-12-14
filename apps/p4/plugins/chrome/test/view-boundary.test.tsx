// The view's boundary (`view-boundary.tsx`) on page stand-ins (`chrome-stand-ins.tsx`; the browser's
// `view-boundary.test.ts`, ERNDL-1768): a view that throws shows its error in its place, the bar kept, the boundary
// reporting it; at another address it starts afresh. An app placing the chrome's items itself whose view throws gets
// the chrome's own items until it renders again, in the same bar.

import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { TestOwnApp } from "../../../test/plugins/test-app/contract.ts";
import { A, chromeStandIns, PI } from "./chrome-stand-ins.tsx";

let page: PageStandIns | undefined;
afterEach(async () => {
	await page?.close(context);
	page = undefined;
});

describe("the view's boundary on stand-ins", () => {
	it("shows a view's error in its place, keeps the bar, and starts afresh at another address", async () => {
		const p = await chromeStandIns({ address: `/w/${PI}/${A}?view=p4-test-app.throws` }, context);
		page = p;
		await waitFor(() => assert.ok(document.querySelector("[data-view-error]") !== null, "the view's error"));
		assert.ok(document.querySelector("[data-top-bar]") !== null, "the bar kept");
		assert.ok(document.querySelector("[data-view-error]")?.textContent?.includes("This view stopped with an error."));
		await p.user.click(document.querySelector<HTMLElement>("[data-switcher-pi]")!);
		await waitFor(() => assert.ok(document.querySelector("[data-app='p4-test-app.global']") !== null, "home's app"));
		assert.ok(document.querySelector("[data-view-error]") === null, "started afresh");
		// The boundary reports it (Opus, ERNDL-1271 round 1, N6), React logs what it caught; nothing else.
		const reported = p.errors.splice(0).map(String);
		assert.ok(
			reported.some((error) => error.includes("chrome: the page's view failed")),
			reported.join("\n"),
		);
		assert.ok(
			reported.every((error) => error.includes("the test app's view threw")),
			reported.join("\n"),
		);
		assert.deepEqual(p.errors, []);
	});

	// The phone's run stays in the browser: the chrome's items seen while the app's view fails.
	it("gives an app placing the chrome's items the chrome's own items while its view fails (desktop)", async () => {
		const p = await chromeStandIns({ address: `/-/fine?app=${TestOwnApp}` }, context);
		page = p;
		const homes = () => document.querySelectorAll("[data-title-bar] [data-switcher-pi]").length;
		await waitFor(() =>
			assert.ok(
				document.querySelector("[data-title-bar] [data-own-bar] [data-switcher]") !== null,
				"the app's items",
			),
		);
		assert.equal(homes(), 1, "the app's switcher only, none of the chrome's");
		const bar = document.querySelector("[data-title-bar]");
		// Its view throws: the app's items went with it, so the chrome's own come, the account among them.
		history.pushState({ p4entry: crypto.randomUUID() }, "", `/-/throws?app=${TestOwnApp}`);
		await waitFor(() => assert.ok(document.querySelector("[data-view-error]") !== null, "the view's error"));
		await waitFor(() =>
			assert.ok(document.querySelector("[data-title-bar] [data-account-menu]") !== null, "the chrome's own items"),
		);
		assert.ok(document.querySelector("[data-title-bar] [data-switcher-pi]") !== null, "the chrome's switcher");
		assert.ok(document.querySelector("[data-own-bar]") === null, "the app's items gone");
		// It renders again at another address: its own items, and none of the chrome's.
		history.pushState({ p4entry: crypto.randomUUID() }, "", `/-/fine?app=${TestOwnApp}`);
		await waitFor(() =>
			assert.ok(document.querySelector("[data-title-bar] [data-own-bar] [data-switcher]") !== null, "back"),
		);
		await waitFor(() => assert.equal(homes(), 1, "none of the chrome's"));
		assert.ok(bar !== null && document.querySelector("[data-title-bar]") === bar, "the same bar");
		const reported = p.errors.splice(0).map(String);
		assert.ok(
			reported.every(
				(error) => error.includes(`${TestOwnApp} threw`) || error.includes("chrome: the page's view failed"),
			),
			reported.join("\n"),
		);
		assert.deepEqual(p.errors, []);
	});
});
