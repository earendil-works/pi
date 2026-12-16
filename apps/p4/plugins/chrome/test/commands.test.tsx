// The chrome's commands (`commands.tsx`) on page stand-ins (`chrome-stand-ins.tsx`, the commands plugin loaded), run
// from the command menu: Theme shows a page of System, Light and Dark, the current one checked (drawn with an icon),
// the query narrowing it, a pick writing the person's Theme; Language a page of the browser's language and each offered
// one, a pick writing the person's Language; Open your settings opens the person's own modal route over the page shown,
// Home goes home (a page step, leaving the modal route behind); Sign out is offered to a person, but not where the
// page's host keeps its sign-in; Switch app (the
// frame's) a page of the apps the switcher lists, a pick moving to the shown target in that app, or home in it where
// the page shows none (at home). The platform is Windows here, so `mod` is Ctrl.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type JsonValue } from "@earendil-works/p4/v1";
import type { PageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { menuClosed, openMenu, pickRow, menuRows as rows } from "../../../test/command-menu-rows.ts";
import { Language } from "../language-preference.ts";
import { Theme } from "../preferences.ts";
import { A, C, chromeStandIns, HOST_KEEPS, PI } from "./chrome-stand-ins.tsx";

const AT_C = `/w/${PI}/${A}/${C}?app=p4-test-app.app`;

/** The rows drawn with an icon: on a page of choices, the checked one. */
function checked(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"))
		.filter((row) => row.querySelector("svg") !== null)
		.map((row) => String(row.getAttribute("data-command-row")));
}

/** The values the page's preference sets wrote for `name`, in order. */
function written(page: PageStandIns, name: string): readonly JsonValue[] {
	return page.log.calls.flatMap(({ contract, method, params, args }) =>
		contract === "pi.preferences.mine" && method === "set" && params.key === name
			? [(args as { readonly value: JsonValue }).value]
			: [],
	);
}

let page: PageStandIns | undefined;
beforeEach(() => {
	Object.defineProperty(navigator, "platform", { value: "Win32", configurable: true });
});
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

describe("the chrome's commands", () => {
	it("Theme shows the themes, the current one checked, and a pick writes the person's Theme", async () => {
		page = await chromeStandIns({ address: AT_C, commands: true }, context);
		await openMenu(page);
		await pickRow(page, "Theme");
		await waitFor(() => assert.deepEqual(rows(), ["System", "Light", "Dark"]));
		assert.deepEqual(checked(), ["System"]);
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "da");
		await waitFor(() => assert.deepEqual(rows(), ["Dark"], "the query narrows it"));
		await pickRow(page, "Dark");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!, Theme.name), ["dark"]));
	});

	it("Language shows the browser's and the offered languages, and a pick writes the person's Language", async () => {
		page = await chromeStandIns({ address: AT_C, commands: true }, context);
		await openMenu(page);
		await pickRow(page, "Language");
		await waitFor(() => assert.equal(rows().at(0), "Browser language"));
		assert.deepEqual(checked(), ["Browser language"]);
		await pickRow(page, "English");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page!, Language.name), ["en"]));
	});

	it("Open your settings opens the person's own modal route over the page, Home goes home, and Sign out is offered", async () => {
		page = await chromeStandIns({ address: AT_C, commands: true }, context);
		// Offered once the page knows who signed in.
		await openMenu(page, "Sign out");
		await pickRow(page, "Open your settings");
		await waitFor(() => assert.equal(page!.history.url, `${AT_C}&modal=pi.chrome.me`));
		await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null, "the modal route drawn"));
		await openMenu(page);
		await pickRow(page, "Home");
		// Home, the app drawing it written in place (`?app=`) once the page decided it; a page step leaves the modal route.
		await waitFor(() =>
			assert.ok(page!.history.url.startsWith("/?") || page!.history.url === "/", page!.history.url),
		);
		assert.ok(!page.history.url.includes("modal="), page.history.url);
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "the modal route closed"));
	});

	it("offers no Sign out where the page's host keeps its sign-in", async () => {
		page = await chromeStandIns({ address: AT_C, commands: true, facets: [HOST_KEEPS] }, context);
		// Your settings is offered once the page knows who signed in, as Sign out would be.
		await openMenu(page, "Open your settings");
		assert.ok(!rows().includes("Sign out"), rows().join(", "));
	});

	it("Switch app lists the switcher's apps, and a pick moves to the shown target in that app", async () => {
		page = await chromeStandIns({ address: AT_C, commands: true }, context);
		await openMenu(page, "Switch app…");
		await pickRow(page, "Switch app…");
		await waitFor(() => assert.deepEqual(rows(), ["Global", "App", "Nested"], "the listed ones, in plugin order"));
		await pickRow(page, "Nested");
		await waitFor(menuClosed);
		await waitFor(() => assert.ok(page!.history.url.endsWith(`/${C}?app=p4-test-app.nested`), page!.history.url));
	});

	it("Switch app at home moves home in the app picked", async () => {
		page = await chromeStandIns({ address: "/?app=p4-test-app.app", commands: true }, context);
		await openMenu(page, "Switch app…");
		await pickRow(page, "Switch app…");
		await pickRow(page, "Global");
		await waitFor(() => assert.equal(page!.history.url, "/?app=p4-test-app.global"));
	});
});
