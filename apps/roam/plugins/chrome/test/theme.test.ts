// The real theme control (the person's own modal route's Preferences section, over home: a kit's `PickRow`, its values
// in a small sheet on a phone): device appearance, saved overrides and updates across a person's sign-ins; the control's run at a
// phone's width with the computed colour scheme and a real reload (the desktop's, in component tests:
// `theme.component.test.tsx`).

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type PersonId, SIGN_IN_STORAGE } from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import { BROWSER_SKIP, Browser, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { Theme } from "../preferences.ts";
import { REMEMBERED_THEME } from "../remembered-theme.ts";
import { chromePage, meOver } from "./chrome-page.ts";

/** The person's own modal route at its Preferences section, the theme's control there, over home. */
const THEME = meOver("/", "preferences");

const trigger = `[data-preference-choice="${Theme.name}"]`;
const html = "document.documentElement";

/** The value the theme's row shows (its end's first part). */
const shown = `document.querySelector(${JSON.stringify(trigger)})?.lastElementChild?.firstElementChild?.textContent`;

/** The theme this browser keeps for its next start, written once the person's preference answered. */
const kept = `localStorage.getItem(${JSON.stringify(REMEMBERED_THEME)})`;

/**
 * Picks `value` from the theme's control's list, closed again. The control shows before the preference answered, and a
 * pick made then is refused.
 */
async function pick(page: OpenedPage, value: "system" | "light" | "dark") {
	await page.browser.wait(`${kept} !== null`);
	await page.browser.click(trigger);
	await page.browser.click(`[data-pick-option="${value}"]`);
	await page.browser.wait(`document.querySelector("[data-pick-option]") === null`);
}

async function signIn(browser: Browser, page: OpenedPage, person: PersonId, name: string) {
	const origin = `http://127.0.0.1:${page.server.port}`;
	const signIn = await page.server.host.root(
		async (ctx) =>
			(await ctx.get(SignIns, {})).issue(
				{ person, name, provider: "test", subject: person, label: "browser test", kind: "browser" },
				ctx,
			),
		context,
	);
	await browser.open(`${origin}/_pi-roam/signed-in`);
	await browser.evaluate(`localStorage.setItem(${JSON.stringify(SIGN_IN_STORAGE)}, ${JSON.stringify(signIn.token)})`);
	await browser.open(`${origin}${meOver("/", "sign-ins")}`);
	await browser.wait('document.querySelector("[data-this-browser]") !== null');
}

describe("personal theme", { skip: BROWSER_SKIP }, () => {
	it("defaults to System, saves overrides and returns to the device theme (phone)", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open(THEME);
				const { browser } = page;
				await browser.wait(`${shown} === "System"`);
				assert.equal(await browser.evaluate(`${html}.dataset.colorScheme === undefined`), true);
				await browser.evaluate("window.sameDocument = true");
				await pick(page, "dark");
				await browser.wait(
					`${html}.dataset.colorScheme === "dark" && getComputedStyle(${html}).colorScheme === "dark"`,
				);
				await browser.colorScheme("light");
				assert.equal(await browser.evaluate(`getComputedStyle(${html}).colorScheme`), "dark");
				await browser.colorScheme("dark");
				await pick(page, "light");
				await browser.wait(
					`${html}.dataset.colorScheme === "light" && getComputedStyle(${html}).colorScheme === "light" && window.sameDocument === true`,
				);
				await browser.reload();
				await browser.wait(`${html}.dataset.colorScheme === "light" && ${shown} === "Light"`);
				await pick(page, "system");
				await browser.wait(`${html}.dataset.colorScheme === undefined && ${shown} === "System"`);
			},
			{ viewport: PHONE, colorScheme: "light" },
		);
	});

	it("remembers the theme for the next start, and the person's preference replaces a stale one", async () => {
		await chromePage(
			"anna",
			async (page) => {
				const { browser } = page;
				await page.open(THEME);
				await pick(page, "dark");
				await browser.wait(`${kept} === "dark"`);
				await pick(page, "system");
				await browser.wait(`${kept} === "system" && ${html}.dataset.colorScheme === undefined`);
				// Another sign-in's choice on this browser: drawn at the start, replaced once the preference answers.
				await browser.evaluate(`localStorage.setItem(${JSON.stringify(REMEMBERED_THEME)}, "dark")`);
				await browser.reload();
				await browser.wait(`document.querySelector(${JSON.stringify(trigger)}) !== null`);
				await browser.wait(`${kept} === "system" && ${html}.dataset.colorScheme === undefined`);
			},
			{ colorScheme: "light" },
		);
	});

	it("updates another open sign-in of the same person, not another person", async () => {
		await chromePage("anna", async (page, { person }) => {
			const otherSignIn = await Browser.start();
			try {
				const kim = await Browser.start();
				try {
					await signIn(otherSignIn, page, person.anna, "Anna");
					await signIn(kim, page, person.kim, "Kim");
					// Appearance must follow the preference even outside the editor's page.
					await otherSignIn.open(`http://127.0.0.1:${page.server.port}/`);
					await otherSignIn.wait('document.querySelector("[data-frame]") !== null');
					await otherSignIn.evaluate("window.sameDocument = true");
					await page.open(THEME);
					await page.browser.wait(`document.querySelector(${JSON.stringify(trigger)}) !== null`);
					await pick(page, "dark");
					await otherSignIn.wait(`${html}.dataset.colorScheme === "dark" && window.sameDocument === true`);
					assert.equal(await kim.evaluate(`${html}.dataset.colorScheme === undefined`), true);
					assert.deepEqual([...otherSignIn.errors, ...kim.errors], []);
				} finally {
					await kim.close();
				}
			} finally {
				await otherSignIn.close();
			}
		});
	});
});
