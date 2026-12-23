// The real personal language row, the browser's language, and updates across sign-ins. The row is in the person's own
// modal route's Preferences section (`LANGUAGE`, over home): a pick, its menu on a desktop, its sheet of choices on a
// phone.
// roam-test: service worker (the page's messages across live updates)

import assert from "node:assert/strict";
import { copyFile, mkdir, rm } from "node:fs/promises";
import { dirname } from "node:path";
import { describe, it } from "node:test";
import {
	BACKGROUND_CONTEXT as context,
	LocaleChoice,
	type PersonId,
	SIGN_IN_STORAGE,
} from "@earendil-works/pi-roam/v1";
import { SignIns } from "@earendil-works/pi-roam/v1/server/sign-in";
import {
	BROWSER_SKIP,
	Browser,
	DESKTOP,
	type OpenedPage,
	openPage,
	owner,
	PHONE,
	person,
	type Viewport,
} from "@earendil-works/pi-roam/v1/testing";
import { meOver } from "../../../test/page-tools.ts";
import { pluginFile } from "../../../test/support.ts";
import { Language } from "../language-preference.ts";

/** The person's own modal route at its Preferences section, the language's control there, over home. */
const LANGUAGE = meOver("/", "preferences");

const trigger = `[data-preference-choice="${Language.name}"]`;
const choice = `document.querySelector(${JSON.stringify(trigger)})`;

/** The language the control shows. */
const shown = `${choice}?.lastElementChild?.firstElementChild?.textContent`;

/** Picks `value` from the language's control's list, closed again. */
async function pick(browser: Browser, value: string) {
	await browser.click(trigger);
	await browser.click(`[data-pick-option="${value}"]`);
	await browser.wait(`document.querySelector("[data-pick-option]") === null`);
}

async function languages(browser: Browser, locale: string) {
	await browser.call("Page.addScriptToEvaluateOnNewDocument", {
		source: `
window.languages = [${JSON.stringify(locale)}];
Object.defineProperty(Navigator.prototype, "languages", { get: () => window.languages });
// Identify the expected reports from the deliberately partial catalog without hiding other errors.
const error = console.error;
console.error = (...args) => error(...args.map(arg =>
	arg?.kind === "messages" && arg.report.kind === "fallback" && arg.report.locale === "de"
		? "[language-fallback] " + arg.report.namespace + "." + arg.report.key
		: arg));
`,
	});
}

async function waitLanguage(browser: Browser, locale: string, label: string) {
	await browser.wait(
		`document.documentElement.lang === ${JSON.stringify(locale)} && ${shown} === ${JSON.stringify(label)}`,
	);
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
	await browser.open(`${origin}${LANGUAGE}`);
	await browser.wait(`${choice} !== null`);
}

function assertNoUnexpectedErrors(browser: Browser) {
	assert.deepEqual(
		browser.errors.filter((line) => !line.startsWith("chord page: [language-fallback] ")),
		[],
	);
}

async function withPage(
	viewport: Viewport,
	run: (page: OpenedPage) => Promise<void>,
	plugins = ["test/plugins/language-probe"],
) {
	// Exercise the language mechanism independently of the production German catalogs.
	const page = await openPage({ plugins, leaveOut: ["translations"], as: owner, viewport }, context);
	try {
		await run(page);
		assertNoUnexpectedErrors(page.browser);
		assert.deepEqual(page.server.errors, []);
	} finally {
		await page.close(context);
	}
}

describe("personal language", { skip: BROWSER_SKIP }, () => {
	for (const [form, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`follows the browser, switches without a reload and resets to the browser (${form})`, async () => {
			await withPage(viewport, async (page) => {
				const { browser } = page;
				await languages(browser, "de-DE");
				await page.open(LANGUAGE);
				await waitLanguage(browser, "de", "Browsersprache");
				// The row's title, in German.
				assert.ok(await browser.evaluate('document.querySelector("[data-me]").textContent.includes("Sprache")'));
				// The probe offers no Theme translation: its row's title still reads in English.
				await browser.wait(
					`document.querySelector('[data-preference-choice="pi.chrome.theme"]')?.textContent?.startsWith("Theme") === true`,
				);
				await browser.evaluate("window.sameDocument = true");
				await pick(browser, "en");
				await waitLanguage(browser, "en", "English");
				assert.ok(await browser.evaluate('document.querySelector("[data-me]").textContent.includes("Language")'));
				assert.equal(await browser.evaluate("window.sameDocument"), true);
				await browser.reload();
				await waitLanguage(browser, "en", "English");
				await pick(browser, "");
				await waitLanguage(browser, "de", "Browsersprache");
				await browser.evaluate('window.languages = ["en-US"]; dispatchEvent(new Event("languagechange"))');
				await waitLanguage(browser, "en", "Browser language");
			});
		});
	}

	it("keeps an unavailable saved language visible and falls back to the browser", async () => {
		await withPage(
			DESKTOP,
			async (page) => {
				await languages(page.browser, "de-DE");
				await page.open(LANGUAGE);
				await waitLanguage(page.browser, "en", "Browser language"); // No German catalog installed.
				await page.server.host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("fr", ctx), context, {
					principal: page.as,
				});
				await page.open(LANGUAGE);
				await waitLanguage(page.browser, "en", "fr (not available)");
				await pick(page.browser, "");
				await waitLanguage(page.browser, "en", "Browser language");
				assert.deepEqual(page.browser.errors, []);
			},
			[],
		);
	});

	it("offers savable locale tags even without a display name, and resolves canonical saved tags", async () => {
		await withPage(DESKTOP, async (page) => {
			const { browser } = page;
			await languages(browser, "en");
			await page.server.host.root(async (ctx) => (await ctx.get(LocaleChoice, {})).choose("DE", ctx), context, {
				principal: page.as,
			});
			await page.open(LANGUAGE);
			await waitLanguage(browser, "de", "Deutsch");
			await browser.click(trigger);
			const option = `document.querySelector('[data-pick-option="de-DE-u-co-phonebk"]')`;
			await browser.wait(`${option} !== null`);
			assert.equal(await browser.evaluate(`${option}.textContent`), "de-DE-u-co-phonebk");
			assert.equal(
				await browser.evaluate(
					`document.querySelector('[data-pick-option="de-Latn-DE-variant1-variant2-variant3"]') === null`,
				),
				true,
			);
		});
	});

	it("keeps a saved choice when a catalog leaves and uses it again when it returns", async () => {
		await withPage(
			DESKTOP,
			async (page) => {
				const { browser, server } = page;
				await languages(browser, "en");
				await page.open(LANGUAGE);
				await waitLanguage(browser, "en", "Browser language");
				await mkdir(server.userRoot, { recursive: true });
				const file = await pluginFile(server.userRoot, "language-probe", "web.ts");
				const source = new URL("../../../test/plugins/language-probe/web.ts", import.meta.url);
				await copyFile(source, file);
				await browser.evaluate(`void (window.before = ${choice})`);
				await server.apply(context);
				// An apply answers before the page has it, which then draws everything anew: a menu open by then closes.
				await browser.wait(`${choice} !== null && ${choice} !== window.before`);
				await pick(browser, "de");
				await waitLanguage(browser, "de", "Deutsch");
				await browser.evaluate("window.sameDocument = true");
				await rm(dirname(file), { recursive: true });
				await server.apply(context);
				await waitLanguage(browser, "en", "de (not available)");
				await copyFile(source, await pluginFile(server.userRoot, "language-probe", "web.ts"));
				await server.apply(context);
				await waitLanguage(browser, "de", "Deutsch");
				assert.equal(await browser.evaluate("window.sameDocument"), true);
			},
			[],
		);
	});

	it("changes another sign-in of the person, not a different person", async () => {
		await withPage(DESKTOP, async (page) => {
			const kimPerson = await person(page.server, { name: "Kim" }, context);
			const other = await Browser.start();
			const kim = await Browser.start();
			try {
				await languages(page.browser, "en");
				await languages(other, "en");
				await languages(kim, "en");
				await signIn(other, page, page.as.person, page.as.name);
				await signIn(kim, page, kimPerson.person, kimPerson.name);
				await page.open(LANGUAGE);
				await waitLanguage(page.browser, "en", "Browser language");
				await waitLanguage(other, "en", "Browser language");
				await waitLanguage(kim, "en", "Browser language");
				// The other sign-in follows the preference even when the editor is not mounted.
				await other.open(`http://127.0.0.1:${page.server.port}/`);
				await other.wait('document.querySelector("[data-frame]") !== null');
				await other.evaluate("window.sameDocument = true");
				await pick(page.browser, "de");
				await waitLanguage(page.browser, "de", "Deutsch");
				await other.wait('document.documentElement.lang === "de" && window.sameDocument === true');
				assert.equal(await kim.evaluate("document.documentElement.lang"), "en");
				await other.open(`http://127.0.0.1:${page.server.port}${LANGUAGE}`);
				await waitLanguage(other, "de", "Deutsch");
				await other.evaluate('window.languages = ["de"]; dispatchEvent(new Event("languagechange"))');
				await pick(other, "");
				await waitLanguage(page.browser, "en", "Browser language");
				await waitLanguage(other, "de", "Browsersprache");
				assertNoUnexpectedErrors(other);
				assert.deepEqual(kim.errors, []);
			} finally {
				await kim.close();
				await other.close();
			}
		});
	});
});
