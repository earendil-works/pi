// The phone's bar (`phone-bar.tsx`) in a browser: the app switcher (π and the drawing app's title), the View button
// only when the View sheet has something (a slot mounted), the account as an icon opening the account sheet (its own
// page, Sign out), no connection chip while connected; every button a touch target of at least 44 px (π and the
// switcher's trigger 40 px, a row's height), and the sheets' entries too; a long workspace name is the page's title
// row's, truncated within it, the bar naming only the app, and the page never scrolls sideways. An open View sheet
// closes through the history owner when the page's view changes in place (the global app home showed uninstalled;
// whether the one left fills This tab or not), no sheet entry stranded, Forward reopening nothing and Back going where
// it went before, light and dark. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, type OpenedPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../../src/things/contract.server.ts";
import { HOLD_TRAVERSALS, TRACK_TRAVERSALS, TRAVERSALS_SETTLED } from "../../../test/held-traversals.ts";
import { at, chromePage, ownerPage, press } from "./chrome-page.ts";

/**
 * A global app of the user root's (`other.home`), a plugin of one file: one more app for home, installed by an apply,
 * which puts a marker into the top bar's slot (so the phone's View sheet has "This tab").
 */
const OTHER_HOME = `import {
	defineFacet,
	plugin,
	Translations,
} from "@earendil-works/p4/v1";
import { appView } from "@earendil-works/p4/v1/web";
import { TopBarSlot } from "@earendil-works/p4/v1/web/chrome";

const otherPlugin = plugin("other");
const messages = otherPlugin.messages({ en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: "other.home", title: messages.message("title"), Icon: () => null, View: Other });
});
function Other() {
	return (
		<>
			<p data-other="" />
			<TopBarSlot>
				<p data-other-slot="" />
			</TopBarSlot>
		</>
	);
}
`;

/**
 * Installs \`OTHER_HOME\` and makes it the install's default; answers the call that uninstalls it again (an apply after
 * its file is gone).
 */
async function otherHomeAsDefault(page: OpenedPage): Promise<() => Promise<void>> {
	const file = join(page.server.userRoot, "other.web.tsx");
	await mkdir(page.server.userRoot, { recursive: true });
	await writeFile(file, OTHER_HOME);
	await page.server.apply(context);
	await page.server.host.root(
		async (ctx) => (await ctx.get(ThingsStore, {})).setDefaultApp({ app: ids.view("other.home") }, ctx),
		context,
	);
	return async () => {
		await rm(file);
		await page.server.apply(context);
	};
}

/**
 * The elements `selector` names whose box is under `least` px either way (44: a touch target; 40: a row's height, the
 * switcher's π and trigger as the rail's rows): too small.
 */
const SMALL_TARGETS = (selector: string, least = 44) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
	.map((element) => [element.textContent || element.getAttribute("aria-label"), element.getBoundingClientRect()])
	.filter(([, box]) => box.width < ${least} || box.height < ${least})
	.map(([name, box]) => name + ": " + Math.round(box.width) + "x" + Math.round(box.height))`;

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("names the app, shows the View button only with something to show, icons for the rest", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C }, writes) => {
				await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.global`);
				await page.browser.wait(`document.querySelector("[data-switcher]")?.textContent === "Global"`);
				await page.browser.wait(`document.querySelector("[data-view-button]") !== null`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-account-menu]").getAttribute("aria-label")`),
					"Account",
				);
				// Mario on his phone, ERNDL-1271: 24 px icons, the account a desktop popup.
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] button:not([data-switcher])")),
					[],
				);
				assert.deepEqual(
					await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] [data-switcher], [data-switcher-pi]", 40)),
					[],
				);
				await page.browser.click("[data-account-menu]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame] [data-account-me]") !== null`);
				assert.deepEqual(
					await page.browser.evaluate(
						SMALL_TARGETS("[data-sheet-frame] a, [data-sheet-frame] [data-account-sign-out]"),
					),
					[],
				);
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(
					`document.querySelector("[data-sheet-frame]") === null && history.state?.p4sheet === undefined`,
				);
				const pat = await writes.person("Pat");
				await page.open(`/w/${pi}/${A}/p/${pat}?view=pi.things.person`);
				await page.browser.wait(`document.querySelector("[data-things-person='${pat}']") !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-button]") === null`), true);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 5: a 184-character name widened the page to 1934 px.
	it("keeps a long name to the page's title row, truncated within it, the bar naming only the app", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A }, writes) => {
				const name = "Work".repeat(46);
				await writes.rename(A, name);
				await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
				await page.browser.wait(
					`document.querySelector("[data-target-title]")?.textContent.includes(${JSON.stringify(name)})`,
				);
				assert.equal(await page.browser.text("[data-switcher]"), "Apps");
				const sizes = await page.browser.evaluate<{
					titleEnd: number;
					width: number;
					scrollWidth: number;
				}>(`(() => {
					const title = document.querySelector("[data-target-title]").getBoundingClientRect();
					const page = document.documentElement;
					return { titleEnd: title.right, width: page.clientWidth, scrollWidth: page.scrollWidth };
				})()`);
				assert.ok(sizes.titleEnd <= sizes.width, JSON.stringify(sizes));
				assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
			},
			{ viewport: PHONE },
		);
	});

	// Astra, rw-1254h round 1, must 1: the empty View sheet stayed open over the new home after an uninstall.
	for (const [survivor, plugin, shows] of [
		["no slot", "test/plugins/test-home", "/?app=p4-test-home.launcher"],
		["a slot", "test/plugins/test-app", "/?app=p4-test-app.global"],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			it(`closes an open View sheet when its view changes in place, no entry stranded (survivor with ${survivor}, ${colorScheme})`, async () => {
				await ownerPage([plugin], { viewport: PHONE, colorScheme }, async (page) => {
					const uninstall = await otherHomeAsDefault(page);
					await page.open("/");
					await at(page, "/?app=other.home");
					// Connected, so the bar's buttons no longer move (the connection chip shows only until then).
					await page.browser.wait(
						`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
					);
					const start = (await page.browser.history()).index;
					await press(page, "[data-view-button]");
					await page.browser.wait(`document.querySelector("[data-view-sheet] [data-other-slot]") !== null`);
					await uninstall();
					await at(page, shows);
					await page.browser.wait(
						`document.querySelector("[data-view-sheet]") === null && history.state?.p4sheet === undefined`,
					);
					assert.equal((await page.browser.history()).index, start);
					await page.browser.screenshot(
						`${SHOTS}/view-sheet-closed-${survivor.replace(" ", "-")}-${colorScheme}.png`,
					);
					// Forward lands on the left sheet entry, which goes back again: no sheet reopens.
					await page.browser.forward();
					await page.browser.wait(`history.state?.p4sheet === undefined`);
					assert.equal((await page.browser.history()).index, start);
					assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-sheet]") === null`), true);
					// Back goes where it went before the sheet opened.
					await page.browser.back();
					assert.equal((await page.browser.history()).index, start - 1);
				});
			});
		}
	}
	// Astra, rw-1254h round 2, must: a tap on View just before the Apply opened the sheet after the view had changed.
	// With a slot on the surviving view the bar still offers View there: the sheet still opening never shows on the new
	// view either.
	for (const [survivor, plugin, shows, marker] of [
		["no slot", "test/plugins/test-home", "/?app=p4-test-home.launcher", "[data-launcher]"],
		["a slot", "test/plugins/test-app", "/?app=p4-test-app.global", "[data-app='p4-test-app.global']"],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			it(`closes a View sheet still opening when its view changes in place (survivor with ${survivor}, ${colorScheme})`, async () => {
				await ownerPage([plugin], { viewport: PHONE, colorScheme }, async (page) => {
					const { browser } = page;
					const uninstall = await otherHomeAsDefault(page);
					await page.open("/");
					await at(page, "/?app=other.home");
					await browser.wait(
						`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
					);
					const start = (await browser.history()).index;
					// An open waits to push only behind a close on its way: the account sheet's close, held.
					await press(page, "[data-account-menu]");
					await browser.wait(`document.querySelector("[data-account-sheet]") !== null`);
					await browser.settled("[data-sheet-frame]");
					await browser.evaluate(HOLD_TRAVERSALS);
					await press(page, "[data-sheet-close]");
					await browser.wait(`document.querySelector("[data-account-sheet]") === null`);
					await press(page, "[data-view-button]");
					// Whether the sheet ever shows on the new view: it must not, not even before it closes. The old view
					// stays drawn until the new address is in, which waits behind the held traversal.
					await browser.evaluate(`(() => {
						window.sheetShown = false;
						new MutationObserver(() => {
							if (document.querySelector("[data-other]") === null && document.querySelector("[data-view-sheet]") !== null)
								window.sheetShown = true;
						}).observe(document.body, { childList: true, subtree: true });
					})()`);
					await uninstall();
					await browser.evaluate(TRACK_TRAVERSALS);
					await browser.evaluate("window.releaseTraversals()");
					await at(page, shows);
					await browser.wait(`document.querySelector(${JSON.stringify(marker)}) !== null`);
					await browser.evaluate(TRAVERSALS_SETTLED);
					assert.deepEqual(
						[
							await browser.evaluate("window.sheetShown"),
							await browser.evaluate(`document.querySelector("[data-view-sheet]") === null`),
							await browser.evaluate("history.state?.p4sheet === undefined"),
							(await browser.history()).index,
						],
						[false, true, true, start],
						"the View sheet still opening closed, never shown on the new view",
					);
				});
			});
		}
	}

	// Astra, rw-1254h round 2: the View sheet's request ends with it, so a later change leaves the other sheets alone.
	it("leaves the account sheet open when the view changes after the View sheet ended", async () => {
		await ownerPage(["test/plugins/test-home"], { viewport: PHONE }, async (page) => {
			const { browser } = page;
			const uninstall = await otherHomeAsDefault(page);
			await page.open("/");
			await at(page, "/?app=other.home");
			await browser.wait(
				`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
			);
			await browser.evaluate(TRACK_TRAVERSALS);
			await press(page, "[data-view-button]");
			await browser.wait(`document.querySelector("[data-view-sheet]") !== null`);
			await browser.back();
			await browser.wait(
				`document.querySelector("[data-view-sheet]") === null && history.state?.p4sheet === undefined`,
			);
			await press(page, "[data-account-menu]");
			await browser.wait(`document.querySelector("[data-account-sheet]") !== null`);
			await uninstall();
			await at(page, "/?app=p4-test-home.launcher");
			await browser.wait(`document.querySelector("[data-launcher]") !== null`);
			// A close would be a traversal: every one the page started has settled.
			await browser.evaluate(TRAVERSALS_SETTLED);
			assert.deepEqual(
				await browser.evaluate(
					`[document.querySelector("[data-account-sheet]") !== null, history.state?.p4sheet !== undefined]`,
				),
				[true, true],
			);
		});
	});
});
