// The phone's bar (`phone-bar.tsx`) in a browser: the owner's name as its place (Home at home) with a chevron, the View
// button only when the View sheet has something (a slot mounted or a View menu), the account as an icon opening the
// account sheet (its own page, Sign out), no connection chip while connected; every button a touch target of at least
// 44 px, and the sheets' entries too; a long name truncates within the bar, whole as the place's text, and the page
// never scrolls sideways. An open View sheet closes through the history owner when the page's view changes in place
// (the home view it showed uninstalled; whether the one left fills This tab or not), no sheet entry stranded, Forward
// reopening nothing and Back going where it went before, light and dark. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type OpenedPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";
import { at, child, chromePage, locate, ownerPage, press, sits } from "./chrome-page.ts";

/** Resolves once the page has painted its next frame. */
const PAINTED = "new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))";

/** A home view of the user root's (`other.home`), a plugin of one file: one more home view, installed by an apply. */
const OTHER_HOME = `import { defineFacet, defineMessages, Translations } from "@earendil-works/p4/v1";
import { homeView } from "@earendil-works/p4/v1/web";
const messages = defineMessages("other", { en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	homeView(self, { view: "other.home", title: messages.message("title"), View: () => <p data-other="" /> });
});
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
		async (ctx) => (await ctx.get(ThingsStore, {})).setHomeView({ view: "other.home" }, ctx),
		context,
	);
	return async () => {
		await rm(file);
		await page.server.apply(context);
	};
}

/** The elements `selector` names whose box is under 44 px either way: a touch target too small. */
const SMALL_TARGETS = (selector: string) => `[...document.querySelectorAll(${JSON.stringify(selector)})]
	.map((element) => [element.textContent || element.getAttribute("aria-label"), element.getBoundingClientRect()])
	.filter(([, box]) => box.width < 44 || box.height < 44)
	.map(([name, box]) => name + ": " + Math.round(box.width) + "x" + Math.round(box.height))`;

describe("the phone's bar", { skip: BROWSER_SKIP }, () => {
	it("names the owner, shows the View button only with something to show, icons for the rest", async () => {
		await chromePage(
			"anna",
			async (page, { A, C }) => {
				await page.open(`/w/${A}/${C}?view=test-app.app`);
				await page.browser.wait(`document.querySelector("[data-place]")?.textContent === "Child"`);
				await page.browser.wait(`document.querySelector("[data-view-button]") !== null`);
				await page.browser.wait(`document.querySelector("[data-connection]") === null`);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-account-menu]").getAttribute("aria-label")`),
					"Account",
				);
				// Mario on his phone, ERNDL-1271: 24 px icons, a place read as a link, the account a desktop popup.
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-place] svg") !== null`), true);
				assert.deepEqual(await page.browser.evaluate(SMALL_TARGETS("[data-top-bar] button")), []);
				await page.browser.click("[data-account-menu]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame] [data-account-me]") !== null`);
				assert.deepEqual(
					await page.browser.evaluate(
						SMALL_TARGETS("[data-sheet-frame] a, [data-sheet-frame] [data-account-sign-out]"),
					),
					[],
				);
				await page.browser.click("[data-sheet-close]");
				await page.browser.wait(`document.querySelector("[data-sheet-frame]") === null`);
				await locate(
					page,
					A,
					{ person: "kim" },
					{
						kind: "ready",
						placement: "people",
						path: [],
						row: {
							party: { kind: "person", person: "kim" },
							key: "person:kim",
							label: "Kim",
							sort: "kim",
							from: { kind: "here" },
							hidden: false,
						},
					},
				);
				await page.open(`/w/${A}/p/kim`);
				await page.browser.wait(`document.querySelector("[data-person='kim']") !== null`);
				assert.equal(await page.browser.evaluate(`document.querySelector("[data-view-button]") === null`), true);
			},
			{ viewport: PHONE },
		);
	});

	// Astra, ERNDL-1271 round 1, must 5: a 184-character name widened the page to 1934 px.
	it("truncates a long name within the bar, keeping it whole as the place's name", async () => {
		await chromePage(
			"anna",
			async (page, { A }) => {
				const name = "Work".repeat(46);
				await locate(page, A, {}, sits([child(A, name, "test-app.app")]));
				await page.open(`/w/${A}?view=test-app.wide`);
				await page.browser.wait(`document.querySelector("[data-place]")?.textContent === ${JSON.stringify(name)}`);
				const sizes = await page.browser.evaluate<{
					placeEnd: number;
					viewStart: number;
					width: number;
					scrollWidth: number;
				}>(`(() => {
					const place = document.querySelector("[data-place]").getBoundingClientRect();
					const view = document.querySelector("[data-view-button]").getBoundingClientRect();
					const page = document.documentElement;
					return { placeEnd: place.right, viewStart: view.left, width: page.clientWidth, scrollWidth: page.scrollWidth };
				})()`);
				assert.ok(sizes.placeEnd <= sizes.viewStart, JSON.stringify(sizes));
				assert.equal(sizes.scrollWidth, sizes.width, JSON.stringify(sizes));
			},
			{ viewport: PHONE },
		);
	});

	// Astra, rw-1254h round 1, must 1 (D687): the empty View sheet stayed open over the new home after an uninstall.
	for (const [survivor, plugin, shows] of [
		["no slot", "test/plugins/test-home", "/?view=test-home.launcher"],
		["a slot", "test/plugins/test-app", "/?view=test-app.home"],
	] as const) {
		for (const colorScheme of ["light", "dark"] as const) {
			it(`closes an open View sheet when its view changes in place, no entry stranded (survivor with ${survivor}, ${colorScheme})`, async () => {
				await ownerPage([plugin], { viewport: PHONE, colorScheme }, async (page) => {
					const uninstall = await otherHomeAsDefault(page);
					await page.open("/");
					await at(page, "/?view=other.home");
					// Connected, so the bar's buttons no longer move (the connection chip shows only until then).
					await page.browser.wait(
						`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
					);
					const start = (await page.browser.history()).index;
					await press(page, "[data-view-button]");
					await page.browser.wait(`document.querySelector("[data-view-sheet] [data-view-choice]") !== null`);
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
	for (const colorScheme of ["light", "dark"] as const) {
		it(`closes a View sheet still opening when its view changes in place (${colorScheme})`, async () => {
			await ownerPage(["test/plugins/test-home"], { viewport: PHONE, colorScheme }, async (page) => {
				const { browser } = page;
				const uninstall = await otherHomeAsDefault(page);
				await page.open("/");
				await at(page, "/?view=other.home");
				await browser.wait(
					`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
				);
				const start = (await browser.history()).index;
				await browser.evaluate(PAINTED);
				// Painted what it shows, so the open's push runs at once; then the history owner shows the opening sheet
				// only once a frame paints its entry: hold the frames there.
				await browser.evaluate(`(() => {
					const frame = window.requestAnimationFrame.bind(window);
					const held = [];
					window.requestAnimationFrame = (callback) => held.push(callback);
					window.resumeFrames = () => {
						window.requestAnimationFrame = frame;
						for (const callback of held) frame(callback);
					};
				})()`);
				await press(page, "[data-view-button]");
				await browser.wait(
					`history.state?.p4sheet !== undefined && document.querySelector("[data-view-sheet]") === null`,
				);
				await uninstall();
				await browser.wait(
					`document.querySelector("[data-other]") === null && document.querySelector("[data-view-button]") === null`,
				);
				// Whether the sheet ever shows from here on: it must not, not even before it closes.
				await browser.evaluate(`(() => {
					window.sheetShown = false;
					new MutationObserver(() => {
						if (document.querySelector("[data-view-sheet]") !== null) window.sheetShown = true;
					}).observe(document.body, { childList: true, subtree: true });
				})()`);
				await browser.evaluate("window.resumeFrames()");
				await at(page, "/?view=test-home.launcher");
				await browser.wait(
					`document.querySelector("[data-launcher]") !== null && history.state?.p4sheet === undefined`,
				);
				for (let frame = 0; frame < 4; frame++) await browser.evaluate(PAINTED);
				assert.deepEqual(
					[
						await browser.evaluate("window.sheetShown"),
						await browser.evaluate(`document.querySelector("[data-view-sheet]") === null`),
						(await browser.history()).index,
					],
					[false, true, start],
				);
				assert.deepEqual(
					[
						await browser.evaluate(`document.querySelector("[data-view-sheet]") === null`),
						(await browser.history()).index,
					],
					[true, start],
				);
			});
		});
	}
	// Astra, rw-1254h round 2: the View sheet's request ends with it, so a later change leaves the other sheets alone.
	it("leaves the places sheet open when the view changes after the View sheet ended", async () => {
		await ownerPage(["test/plugins/test-home"], { viewport: PHONE }, async (page) => {
			const { browser } = page;
			const uninstall = await otherHomeAsDefault(page);
			await page.open("/");
			await at(page, "/?view=other.home");
			await browser.wait(
				`document.querySelector("[data-other]") !== null && document.querySelector("[data-connection]") === null`,
			);
			await press(page, "[data-view-button]");
			await browser.wait(`document.querySelector("[data-view-sheet]") !== null`);
			await browser.back();
			await browser.wait(
				`document.querySelector("[data-view-sheet]") === null && history.state?.p4sheet === undefined`,
			);
			await press(page, "[data-place]");
			await browser.wait(`document.querySelector("[data-places-sheet]") !== null`);
			await uninstall();
			await at(page, "/?view=test-home.launcher");
			await browser.wait(`document.querySelector("[data-launcher]") !== null`);
			for (let frame = 0; frame < 4; frame++) await browser.evaluate(PAINTED);
			assert.deepEqual(
				await browser.evaluate(
					`[document.querySelector("[data-places-sheet]") !== null, history.state?.p4sheet !== undefined]`,
				),
				[true, true],
			);
		});
	});
});
