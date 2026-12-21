// A Pi with only the built-ins the base can't run without (`REQUIRED_BUILT_INS`: no app among them), in Chromium (only
// when asked: `PI_ROAM_BROWSER_TESTS=1` with `CHROMIUM_BIN`), at the desktop's and the phone's widths: the owner link
// `pi-roam` prints signs the browser in for real; the page then has no app to show and says so, offering its owner
// "Open Plugins"; that opens the Plugins page with the plugins' rows, and Back returns to the screen with no app. The
// page reports only the contributions of required plugins to registries of plugins left out. One Pi for the file: the
// cases share nothing but the server, each signing a browser of its own in with a fresh owner link.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, Browser, DESKTOP, PHONE, type TestServer, testServer } from "@earendil-works/pi-roam/v1/testing";
import { onlyBuiltIns, REQUIRED_BUILT_INS } from "../../../test/support.ts";

/** A page expression: whether something matches `selector`. */
const present = (selector: string) => `document.querySelector(${JSON.stringify(selector)}) !== null`;

/**
 * Before the page's scripts: keeps what Chord's page reports of its host (`chord page:` in the console, which names only
 * an object there) as `[kind, registry]` in `__reports`.
 */
const KEEP_REPORTS = `window.__reports = [];
const error = console.error;
console.error = (...args) => {
	if (args[0] === "chord page:" && args[1]?.kind === "host")
		window.__reports.push([args[1].error.kind, args[1].error.registry ?? null]);
	error(...args);
};`;

/**
 * What the page reports with only these plugins: two contributions to registries of plugins left out (the chrome's
 * preference views, control's tool cards), each the optional part of a required plugin, which nobody reads here.
 */
const REPORTS = [
	["registry_undeclared", "pi.preferences.views"],
	["registry_undeclared", "pi.transcript.tool-cards"],
];

/** The screen with no app, with its owner's way to the Plugins page. */
const NO_APP = present("[data-note='nothingToShow'] [data-open-plugins]");

describe("a Pi with only the plugins it can't run without", { skip: BROWSER_SKIP }, () => {
	let server: TestServer;

	before(async () => {
		server = await testServer({ leaveOut: onlyBuiltIns(...REQUIRED_BUILT_INS) }, context);
	});

	after(async () => {
		await server?.close(context);
	});

	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`signs in with the owner link, offers Open Plugins where no app is, opens the Plugins page and Back returns (${form})`, async () => {
			const browser = await Browser.start();
			try {
				await browser.size(viewport);
				await browser.call("Page.addScriptToEvaluateOnNewDocument", { source: KEEP_REPORTS });
				const link = (await (
					await server.host.registry(ServerCommands, context)
				).value
					.get("owner-link")!
					.run(context)) as string;
				await browser.open(link);
				await browser.wait(
					`location.pathname === "/" && localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)}) !== null`,
				);
				await browser.wait(NO_APP);
				await browser.click("[data-open-plugins]");
				await browser.wait(present("[data-chrome-plugins-list] [data-chrome-plugin]"));
				await browser.back();
				await browser.wait(NO_APP);
				// Back loads no document: the reports are the page's first load's, each once.
				const reports = await browser.evaluate<string[][]>("window.__reports");
				assert.deepEqual(reports.toSorted(), REPORTS);
				assert.equal(browser.errors.length, REPORTS.length, "nothing else logged");
			} finally {
				await browser.close();
			}
		});
	}
});
