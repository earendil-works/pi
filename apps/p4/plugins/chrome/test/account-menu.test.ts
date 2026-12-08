// The account menu (`account-menu.tsx`) in a browser: who is signed in, their own page, an owner's Admin only where
// Super Admin is installed, and Sign out, which ends the page's sign-in and shows the page signed out, no error shown
// on the way; a sign-out that fails (the server erring or gone) or that the server refuses (another provider's sign-in)
// shows the chrome's words beside the menu, the page stays signed in, and a second click signs out. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, SIGN_IN_STORAGE } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner } from "@earendil-works/p4/v1/testing";
import {
	at,
	chromePage,
	ERROR_TEXT,
	failSignOut,
	ownerPage,
	restoreSignOut,
	SIGN_OUT_FAILED,
	SIGN_OUT_REFUSED,
} from "./chrome-page.ts";

/** Records in the session's storage whether an error appeared on the page, across the reload a sign-out makes. */
const WATCH_ERRORS = `new MutationObserver(() => {
	if (document.querySelector("[data-chrome-error], [data-view-error]") !== null) sessionStorage.setItem("flashed", "1");
}).observe(document.body, { childList: true, subtree: true })`;

/** The page's token, `null` once forgotten. */
const TOKEN = `localStorage.getItem(${JSON.stringify(SIGN_IN_STORAGE)})`;

describe("the account menu", { skip: BROWSER_SKIP }, () => {
	it("names the person and opens their own page", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.click("[data-account-menu]");
			await page.browser.wait(
				`document.querySelector(":is([data-account-popup], [data-account-sheet])")?.textContent.includes("Signed in as anna")`,
			);
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-me]");
			await at(page, "/me");
		});
	});

	// ERNDL-1550: an owner's Admin opens Super Admin (`home-app.test.ts`), so only where it is registered.
	it("offers an owner no Admin where Super Admin isn't installed", async () => {
		await ownerPage([], { viewport: DESKTOP }, async (page) => {
			await page.open("/");
			await page.browser.click("[data-account-menu]");
			await page.browser.wait(`document.querySelector("[data-account-popup] [data-account-me]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-account-admin]") === null`), true);
		});
	});

	it("signs out: the page shows itself signed out, no error on the way", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.browser.evaluate(WATCH_ERRORS);
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			assert.equal(await page.browser.evaluate(TOKEN), null);
			assert.equal(await page.browser.evaluate(`sessionStorage.getItem("flashed")`), null);
		});
	});

	// Opus and Astra, ERNDL-1271 round 1 (S1, must 2): the failure was the base's English text.
	it("shows a failed sign-out in the chrome's words under Sign out, stays signed in, and signs out on a second click", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await failSignOut(page, 500);
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_FAILED)}`);
			assert.notEqual(await page.browser.evaluate(TOKEN), null);
			assert.equal(await page.browser.evaluate(`document.querySelector(".p4-signed-out") === null`), true);
			// The menu stayed open: Sign out is beside the failure, to try again.
			assert.equal(
				await page.browser.evaluate(
					`document.querySelector(":is([data-account-popup], [data-account-sheet]) [data-chrome-error]") !== null`,
				),
				true,
			);
			await restoreSignOut(page);
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			assert.equal(await page.browser.evaluate(TOKEN), null);
		});
	});

	it("says a sign-in the server won't end can't be ended here, and stays signed in", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await failSignOut(page, 403);
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_REFUSED)}`);
			assert.notEqual(await page.browser.evaluate(TOKEN), null);
		});
	});

	it("says signing out failed while the server is gone", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.server.stop(context);
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`${ERROR_TEXT} === ${JSON.stringify(SIGN_OUT_FAILED)}`);
			assert.notEqual(await page.browser.evaluate(TOKEN), null);
			// The page logs its link's failures while the server is gone.
			page.browser.errors.splice(0);
		});
	});

	// Astra, ERNDL-1271 round 2, must 3: a 115-character name widened the desktop page to 2116 px.
	it("truncates a long name on a desktop, whole as its text, the menu reachable", async () => {
		const name = "W".repeat(115);
		const page = await openPage(
			{ plugins: [], as: { kind: "person", person: ids.person("anna"), name }, viewport: DESKTOP },
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(
				`document.querySelector("[data-account-menu]")?.textContent === ${JSON.stringify(name)}`,
			);
			const sizes = await page.browser.evaluate<{ end: number; width: number; scrollWidth: number }>(`({
				end: document.querySelector("[data-account-menu]").getBoundingClientRect().right,
				width: innerWidth,
				scrollWidth: document.documentElement.scrollWidth,
			})`);
			assert.ok(sizes.end <= sizes.width && sizes.scrollWidth === sizes.width, JSON.stringify(sizes));
			await page.browser.click("[data-account-menu]");
			await page.browser.wait(
				`document.querySelector(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]") !== null`,
			);
		} finally {
			await page.close(context);
		}
	});

	// Astra, ERNDL-1271 round 4: at 768 px beside Apply failed and Connected the failure read "This si…" in the bar.
	it("shows a refusal whole under Sign out at 768 px beside the owner's two chips, again when reopened, the bar none", async () => {
		const page = await openPage(
			{
				plugins: [],
				as: owner,
				viewport: { ...DESKTOP, width: 768 },
			},
			context,
		);
		try {
			// A plugin of the user root whose web facet fails to build: the owner's chip says Apply failed.
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
			await page.server.apply(context);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-plugins-chip]")?.textContent === "Apply failed"`);
			await page.browser.wait(`document.querySelector("[data-connection]")?.textContent === "Connected"`);
			await failSignOut(page, 403);
			await page.browser.click("[data-account-menu]");
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			const READ = `(() => {
				const line = document.querySelector(":is([data-account-popup], [data-account-sheet]) [data-chrome-error]");
				if (line === null) return null;
				const box = line.getBoundingClientRect();
				return {
					text: line.textContent,
					whole: line.scrollWidth <= line.clientWidth && box.left >= 0 && box.right <= innerWidth,
					bar: document.querySelector("[data-top-bar] [data-chrome-error]") === null,
				};
			})()`;
			// The menu places itself again around its new line: within the window, the line whole.
			await page.browser.wait(`${READ}?.text === ${JSON.stringify(SIGN_OUT_REFUSED)} && ${READ}.whole`);
			assert.deepEqual(await page.browser.evaluate(READ), { text: SIGN_OUT_REFUSED, whole: true, bar: true });
			// Closed and reopened, the menu still says why.
			await page.browser.click("[data-account-menu]");
			await page.browser.wait(`document.querySelector(":is([data-account-popup], [data-account-sheet])") === null`);
			await page.browser.click("[data-account-menu]");
			// The menu places itself again around its new line: within the window, the line whole.
			await page.browser.wait(`${READ}?.text === ${JSON.stringify(SIGN_OUT_REFUSED)} && ${READ}.whole`);
			assert.deepEqual(await page.browser.evaluate(READ), { text: SIGN_OUT_REFUSED, whole: true, bar: true });
			await restoreSignOut(page);
			await page.browser.click(":is([data-account-popup], [data-account-sheet]) [data-account-sign-out]");
			await page.browser.wait(`document.querySelector(".p4-signed-out") !== null`);
			// The page logs the failed plugin's build.
			page.browser.errors.splice(0);
		} finally {
			await page.close(context);
		}
	});
});
