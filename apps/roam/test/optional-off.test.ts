// No optional built-in is silently needed: for each built-in plugin but the six the base can't run without (sign-in,
// chrome, things, host-bridge, control, runner), a Pi with that one left out and every other built-in on starts, and
// its owner's page draws the shell (the title bar with the account), home (the home app's launcher; with Home left out
// the first listed app, Coding) and the Plugins page at the address every way in links to (`PLUGINS_PAGE`). A
// dependency an optional plugin doesn't declare shows here as a page that waits for good. One Pi per case: each leaves
// out another plugin. And each switched off (all but Backup, always on) with `others: "leave"` on one Pi with every
// built-in: the page still draws the shell, home and the Plugins page, neither the server nor the page reports a thing
// (a failure lists the diagnostics met, per plugin), and the owner switches it on again from its row on the Plugins
// page (one Pi is safe: each case leaves every plugin on, as it found them). Skipped without `PI_ROAM_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage, owner } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns, REQUIRED_BUILT_INS } from "./support.ts";

/** Every built-in folder but those the base can't run without. */
const OPTIONAL = onlyBuiltIns(...REQUIRED_BUILT_INS);

/** The Plugins page's address, which every way in links to (the chrome's `PLUGINS_PAGE`). */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** A page expression: whether something matches `selector`. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

describe("each optional built-in left out", { skip: BROWSER_SKIP }, () => {
	for (const left of OPTIONAL) {
		it(`starts without ${left}, the owner's page drawing the shell, home and the Plugins page`, async () => {
			const page = await openPage({ plugins: [], leaveOut: [left], as: owner, viewport: DESKTOP }, context);
			try {
				await shellHomeAndPlugins(page, left);
			} finally {
				await page.close(context);
			}
		});
	}
});

describe("each optional built-in switched off", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;
	before(async () => {
		page = await openPage({ plugins: [], as: owner, viewport: DESKTOP }, context);
	});
	after(() => page?.close(context));

	// Backup is always on: no switch turns it off (`switches-e2e.test.ts`, "Backup always on").
	for (const off of OPTIONAL.filter((folder) => folder !== "backup")) {
		it(`switched off, the owner's page draws the shell, home and the Plugins page; on again from its row: ${off}`, async () => {
			const runtime = (await page.server.host.registry(ServerRuntime, context)).value;
			const name = ids.plugin(`pi.${off}`);
			const met = { server: page.server.errors.length, page: page.browser.errors.length };
			const answer = await runtime.plugins.change(
				{ kind: "switch", request: { plugins: [name], on: false, others: "leave" } },
				context,
			);
			try {
				assert.equal(answer.kind, "delivered", JSON.stringify(answer));
				await shellHomeAndPlugins(page, off);
				const row = `[data-chrome-plugin="${off}"]`;
				await page.browser.wait(present(`${row}[data-chrome-plugin-state="off"]`));
				await page.browser.click(row);
				await page.browser.wait(present(`${row}[data-chrome-plugin-state="loaded"]`));
				assert.equal(runtime.excluded().includes(name), false, "on again");
				// The diagnostics this plugin being off met, listed per plugin: none.
				const diagnostics = {
					server: page.server.errors.slice(met.server),
					page: page.browser.errors.slice(met.page),
				};
				assert.deepEqual(diagnostics, { server: [], page: [] }, `the diagnostics met with ${off} off`);
			} finally {
				if (runtime.excluded().includes(name))
					await runtime.plugins.change({ kind: "switch", request: { plugins: [name], on: true } }, context);
			}
		});
	}
});

/**
 * The owner's page draws the shell (the title bar with the account), home (the home app's launcher; Coding's with
 * `missing` the home plugin) and the Plugins page's list.
 */
async function shellHomeAndPlugins(page: OpenedPage, missing: string): Promise<void> {
	const { browser } = page;
	await page.open("/");
	await browser.wait(present("[data-title-bar] [data-account]"));
	if (missing === "home") {
		// The first listed app takes home.
		await browser.wait(`location.search === "?app=pi.coding.app"`);
	} else {
		// Both the first run and the returning Home (without providers) draw app tiles. Only the latter greets us.
		await browser.wait(present("[data-home-app] [data-app-tile]"));
		assert.equal(await browser.evaluate("location.search"), "?app=pi.home.app");
	}
	// Keep one direct load; for every other plugin follow the address in the running shell.
	if (missing === "backup") await page.open(PLUGINS_PAGE);
	else
		await browser.evaluate(
			`history.pushState({ roamEntry: crypto.randomUUID() }, "", ${JSON.stringify(PLUGINS_PAGE)})`,
		);
	await browser.wait(present("[data-chrome-plugins-list] [data-chrome-plugin]"));
}
