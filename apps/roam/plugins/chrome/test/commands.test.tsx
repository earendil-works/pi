// The chrome's commands (`commands.tsx`) in a page of its own (`chrome-world.tsx`, the commands plugin loaded), run
// from the command menu: Theme shows a page of System, Light and Dark, the current one checked (drawn with an icon),
// the query narrowing it, a pick writing the person's Theme; Language a page of the browser's language and each offered
// one, a pick writing the person's Language; Open your settings opens the person's own modal route over the page shown,
// Home goes home (a page step, leaving the modal route behind); Sign out is offered to a person, but not where the
// page's host keeps its sign-in; Switch app (the
// frame's) a page of the apps the switcher lists, a pick moving to the shown target in that app, or home in it where
// the page shows none (at home). The platform is Windows here, so `mod` is Ctrl.
// roam-test: plugins test/plugins/test-app test/plugins/test-home test/plugins/chrome-kinds

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { JsonValue } from "@earendil-works/pi-roam/v1";
import type { ComponentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { menuClosed, openMenu, pickRow, menuRows as rows } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { present } from "../../../test/world-page.tsx";
import { Language } from "../language-preference.ts";
import { Theme } from "../preferences.ts";
import { chromePage, HOST_KEEPS, here, type Tree } from "./chrome-world.tsx";

/** `C` in the test app. */
const atC = ({ PI, A, C }: Tree) => `/w/${PI}/${A}/${C}?app=roam-test-app.app`;

/** The rows drawn with an icon: on a page of choices, the checked one. */
function checked(): readonly string[] {
	return Array.from(document.querySelectorAll("[data-command-menu] [data-command-row]"))
		.filter((row) => row.querySelector("svg") !== null)
		.map((row) => String(row.getAttribute("data-command-row")));
}

/** The values the page's preference sets wrote for `name`, in order. */
function written(page: ComponentPage, name: string): readonly JsonValue[] {
	return page.calls.log.flatMap(({ contract, method, params, args }) =>
		contract === "pi.preferences.mine" && method === "set" && (params as { readonly key: string }).key === name
			? args.map((written) => (written as { readonly value: JsonValue }).value)
			: [],
	);
}

/** The chrome's page with the command menu, all it asked for there: a command that comes late moves the menu's rows. */
async function opened(options: Omit<Parameters<typeof chromePage>[0], "commands">) {
	const made = await chromePage({ ...options, commands: true });
	await present("[data-app]");
	await made.page.loaded();
	return made;
}

describe("the chrome's commands", () => {
	onPlatform("Win32");

	it("Theme shows the themes, the current one checked, and a pick writes the person's Theme", async () => {
		const { page } = await opened({ address: atC });
		await openMenu(page);
		await pickRow(page, "Theme");
		await waitFor(() => assert.deepEqual(rows(), ["System", "Light", "Dark"]));
		assert.deepEqual(checked(), ["System"]);
		await page.user.type(document.querySelector<HTMLElement>("[data-command-menu] input")!, "da");
		await waitFor(() => assert.deepEqual(rows(), ["Dark"], "the query narrows it"));
		await pickRow(page, "Dark");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page, Theme.name), ["dark"]));
		await waitFor(() => assert.equal(document.documentElement.dataset.colorScheme, "dark", "the page dark"));
	});

	it("Language shows the browser's and the offered languages, and a pick writes the person's Language", async () => {
		const { page } = await opened({ address: atC });
		await openMenu(page);
		await pickRow(page, "Language");
		await waitFor(() => assert.equal(rows().at(0), "Browser language"));
		assert.deepEqual(checked(), ["Browser language"]);
		await pickRow(page, "English");
		await waitFor(menuClosed);
		await waitFor(() => assert.deepEqual(written(page, Language.name), ["en"]));
	});

	it("Open your settings opens the person's own modal route over the page, Home goes home, and Sign out is offered", async () => {
		const { page, tree } = await opened({ address: atC });
		// Offered once the page knows who signed in.
		await openMenu(page, "Sign out");
		await pickRow(page, "Open your settings");
		await waitFor(() => assert.equal(here(), `${atC(tree)}&modal=pi.chrome.me`));
		await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null, "the modal route drawn"));
		await openMenu(page);
		await pickRow(page, "Home");
		// Home, the app drawing it written in place (`?app=`) once the page decided it; a page step leaves the modal route.
		await waitFor(() => assert.ok(here().startsWith("/?") || here() === "/", here()));
		assert.ok(!here().includes("modal="), here());
		await waitFor(() => assert.ok(document.querySelector("[data-me]") === null, "the modal route closed"));
	});

	it("offers no Sign out where the page's host keeps its sign-in", async () => {
		const { page } = await opened({ address: atC, facets: [HOST_KEEPS] });
		// Your settings is offered once the page knows who signed in, as Sign out would be.
		await openMenu(page, "Open your settings");
		assert.ok(!rows().includes("Sign out"), rows().join(", "));
	});

	it("Switch app lists the switcher's apps, and a pick moves to the shown target in that app", async () => {
		const {
			page,
			tree: { C },
		} = await opened({ address: atC });
		await openMenu(page, "Switch app…");
		await pickRow(page, "Switch app…");
		await waitFor(() => assert.deepEqual(rows(), ["Global", "App", "Nested"], "the listed ones, in plugin order"));
		await pickRow(page, "Nested");
		await waitFor(menuClosed);
		await waitFor(() => assert.ok(here().endsWith(`/${C}?app=roam-test-app.nested`), here()));
	});

	it("Switch app at home moves home in the app picked", async () => {
		const { page } = await opened({ address: "/?app=roam-test-app.app" });
		await openMenu(page, "Switch app…");
		await pickRow(page, "Switch app…");
		await pickRow(page, "Global");
		await waitFor(() => assert.equal(here(), "/?app=roam-test-app.global"));
	});
});
