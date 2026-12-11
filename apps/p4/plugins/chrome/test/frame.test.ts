// The frame (`frame.tsx`) in a browser: the page host asked once, the bar around the main area, the view keeping its
// place, inset as the bar is (a whole-page view and an app drawing its own bar to the window's edges), at both widths;
// `/me` and an unknown path the chrome's own; home without an app says there is nothing yet, its address as it is; the
// things plugin's page hold of the install's default app is held from the page's start, whatever the address (the
// page's holds across navigations: `workspace-switcher.test.ts`, `hold-boundary.test.ts`). The page's view host is
// bound to the chrome's own pages too: a page-level open pending on `/me` is dropped at Back, and its refusal shows
// there until the next move; one owner binds it, so another reader of the page, mounted or gone, changes nothing. In an
// app (ERNDL-1209) the bar, the desktop's and the phone's, keeps to the titlebar area: at its top, its height but at
// least a touch target's, its content inside it and centred in it, marked for dragging; a whole-page view's area starts
// at the area's top; in a browser the bar is full width at its own height. An app drawing its own bar that hides the
// chrome shows none of the chrome's parts it placed. The main area's scrolling (ERNDL-1186): `frame-scroll*.test.ts`.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage, PHONE, SHOTS } from "@earendil-works/p4/v1/testing";
import { TestKioskApp, TestOwnKioskApp } from "../../../test/plugins/test-app/contract.ts";
import { WITHOUT_APPS } from "../../../test/support.ts";
import { eventually } from "../../../test/until.ts";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "../../things/test/page-world.ts";
import { at, chromePage, PAINTED, pathTo } from "./chrome-page.ts";
import { setTitlebarArea, titlebarAreas, token } from "./titlebar-area.ts";

describe("the frame", { skip: BROWSER_SKIP }, () => {
	it("shows the bar around the page's view", async () => {
		await chromePage("anna", async (page, { pi, A, C }) => {
			await page.open(`/w/${pi}/${A}/${C}?app=p4-test-app.app`);
			await page.browser.wait(`document.querySelector("[data-top-bar]") !== null`);
			await page.browser.wait(`document.querySelector("[data-app] [data-items]") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "app");
		});
	});

	it("draws /me and an unknown path itself", async () => {
		await chromePage("anna", async (page) => {
			await page.open("/me");
			await page.browser.wait(`document.querySelector("[data-me]") !== null`);
			await page.open("/me/elsewhere");
			await page.browser.wait(`document.querySelector("[data-note='notFound']") !== null`);
			await at(page, "/me/elsewhere");
		});
	});

	it("holds the install's default app from the page's start, whatever the address", async () => {
		await chromePage("anna", async (page, { pi, A }) => {
			await recordFrames(page);
			await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
			await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
			const holds = (await sentHolds(page)).filter(({ contract }) => contract === "pi.things.default-app");
			assert.equal(holds.length, 1);
		});
	});

	it("says there is nothing yet at home when no app is registered", async () => {
		const page = await openPage(
			{
				plugins: [],
				// No app registered: the built-in apps left out.
				leaveOut: WITHOUT_APPS,
				as: { kind: "person", person: ids.person("anna"), name: "anna" },
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`document.querySelector("[data-frame]").dataset.frame`), "nothing");
			// No app to pin: the address stays as it is.
			assert.equal(await page.browser.evaluate("location.pathname + location.search"), "/");
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});

	// b1311's real-frame screenshots, ERNDL-1271 round 2: main-area views sat flush against the window's edge.
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`insets a main-area view as the bar is, a whole-page view and an app drawing its own bar not at all (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const padding = `(() => {
						const main = getComputedStyle(document.querySelector("[data-frame] > main"));
						const bar = document.querySelector("[data-top-bar]");
						return {
							inline: main.paddingInlineStart,
							end: main.paddingInlineEnd,
							block: main.paddingBlockStart,
							bar: bar === null ? null : getComputedStyle(bar).paddingInlineStart,
						};
					})()`;
					await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
					await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
					const main = await page.browser.evaluate<{ inline: string; end: string; block: string; bar: string }>(
						padding,
					);
					assert.equal(main.inline, main.bar, JSON.stringify(main));
					assert.equal(main.end, main.bar, JSON.stringify(main));
					assert.notEqual(main.inline, "0px", JSON.stringify(main));
					assert.notEqual(main.block, "0px", JSON.stringify(main));
					await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
					await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
					const whole = await page.browser.evaluate<{ inline: string; block: string }>(padding);
					assert.deepEqual([whole.inline, whole.block], ["0px", "0px"]);
					// No bar of the chrome's to inset it as: the app insets what it draws.
					await page.open("/?app=p4-test-app.own-bar");
					await page.browser.wait(`document.querySelector("[data-own-bar] [data-switcher]") !== null`);
					const own = await page.browser.evaluate<{ inline: string; end: string; block: string }>(padding);
					assert.deepEqual([own.inline, own.end, own.block], ["0px", "0px", "0px"], "an app's own bar");
				},
				{ viewport },
			);
		});
	}

	// An app deciding on the chrome (`chrome: "app"`, the game lab's: hidden for a child, shown for a parent).
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`keeps the chrome hidden around an app deciding on it until it says, then as it says (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }, writes) => {
					const { browser } = page;
					const chrome = `document.querySelector("[data-top-bar], [data-corner-button]") !== null`;
					const drawn = (piece: string) =>
						browser.wait(
							`document.querySelector("[data-app='${TestKioskApp}']")?.dataset.tab === ${JSON.stringify(piece)}`,
						);
					// Every document of the page notes whether the chrome was ever in it.
					await browser.call("Page.addScriptToEvaluateOnNewDocument", {
						source: `window.sawChrome = false; new MutationObserver(() => {
							if (${chrome}) window.sawChrome = true;
						}).observe(document, { childList: true, subtree: true });`,
					});
					await writes.store((s, ctx) =>
						s.setOpensWith({ workspace: A, opensWith: { kind: "app", app: TestKioskApp } }, ctx),
					);
					// Not said yet: the whole page is the app's, and the chrome never showed.
					await page.open(`/w/${pi}/${A}/-/silent`);
					await drawn("silent");
					assert.equal(await browser.evaluate(`document.querySelector("[data-frame]").dataset.area`), "page");
					assert.equal(await browser.evaluate(chrome), false);
					// Said hidden at the first load: never a frame with the chrome.
					await page.open(`/w/${pi}/${A}/-/hidden`);
					await drawn("hidden");
					await browser.evaluate(PAINTED);
					assert.equal(await browser.evaluate("window.sawChrome"), false);
					await browser.screenshot(join(SHOTS, `chrome-app-hidden-${width}.png`));
					// Said shown: the chrome comes, live, and goes again when the app says so.
					await browser.evaluate(
						`navigation.navigate(location.pathname.replace("/-/hidden", "/-/shown") + location.search)`,
					);
					await drawn("shown");
					await browser.wait(chrome);
					await browser.screenshot(join(SHOTS, `chrome-app-shown-${width}.png`));
					await browser.evaluate(
						`navigation.navigate(location.pathname.replace("/-/shown", "/-/hidden") + location.search)`,
					);
					await drawn("hidden");
					await browser.wait(`!(${chrome})`);
					// Said shown at the first load: the chrome from the first frame the app is in.
					await page.open(`/w/${pi}/${A}/-/shown`);
					await drawn("shown");
					assert.equal(await browser.evaluate(chrome), true);
					// A page no app with the option draws keeps the chrome as always.
					await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
					await browser.wait(`document.querySelector("[data-wide]") !== null && (${chrome})`);
				},
				{ viewport },
			);
		});
	}
});

describe("the frame around an app drawing its own bar", { skip: BROWSER_SKIP }, () => {
	// An app drawing its own bar that also decides on the chrome: hidden, the chrome's parts it places show nothing.
	for (const viewport of [DESKTOP, PHONE]) {
		it(`draws nothing of the chrome where the app placed it while the app hides the chrome (${viewport.phone ? "phone" : "desktop"})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					const drawn = (piece: string) =>
						browser.wait(
							`document.querySelector("[data-app='${TestOwnKioskApp}']")?.dataset.tab === ${JSON.stringify(piece)}`,
						);
					const placed = `document.querySelector("[data-own-bar] :is([data-app-switcher], [data-account-menu], [data-chrome-menu], [data-connection], [data-plugins-chip])") !== null`;
					await page.open(`/-/shown?app=${TestOwnKioskApp}`);
					await drawn("shown");
					await browser.wait(`document.querySelector("[data-own-bar] [data-switcher]") !== null`);
					await browser.evaluate(`navigation.navigate("/-/hidden?app=${TestOwnKioskApp}")`);
					await drawn("hidden");
					await browser.wait(`!(${placed})`);
					assert.equal(
						await browser.evaluate(
							`document.querySelector("[data-top-bar], [data-titlebar-strip], [data-corner-button]") === null`,
						),
						true,
						"no chrome while the app hides it",
					);
				},
				{ viewport },
			);
		});
	}
});

describe("the frame in an app's window (ERNDL-1209)", { skip: BROWSER_SKIP }, () => {
	for (const [size, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`keeps its bar in the titlebar area, and in a browser full width at its own height (${size})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					const width = viewport.width;
					await page.open(`/w/${pi}/${A}?view=p4-test-app.wide`);
					await browser.wait(`document.querySelector("[data-top-bar] [data-account-menu]") !== null`);
					const middle = async (selector: string) => {
						const box = await browser.box(selector);
						return box.y + box.height / 2;
					};
					const end = async (selector: string) => {
						const box = await browser.box(selector);
						return box.x + box.width;
					};
					// A touch target's height: 44 px, the phone bar's 48 px buttons (Elanor's x-large size) keep it at 48.
					const least = viewport.phone ? await token(browser, "--semantic-dimension-size-x-large") : 44;
					const padding = await token(browser, "--semantic-dimension-space-padding-x-large");
					// A browser: no area. The top navigation's own height, full width, the bar's own padding at both edges.
					const own = await browser.box("[data-top-bar]");
					assert.deepEqual(
						[own.y, own.width, own.height],
						[0, width, await token(browser, "--semantic-dimension-size-top-navigation")],
					);
					assert.equal((await browser.box("[data-top-bar] [data-switcher-pi]")).x, padding);
					assert.equal(await end("[data-top-bar] [data-account-menu]"), width - padding);
					assert.equal(
						await browser.evaluate(
							`getComputedStyle(document.querySelector("[data-top-bar]"))
								.getPropertyValue("--app-region").trim()`,
						),
						"drag",
						"the window drags from the bar's empty parts",
					);
					for (const area of titlebarAreas(width)) {
						const where = `area ${JSON.stringify(area)}`;
						await setTitlebarArea(browser, area);
						// At the area's top, the area's height but at least the least height; the main area below it.
						const bar = await browser.box("[data-top-bar]");
						assert.deepEqual([bar.y, bar.height], [area.y, Math.max(area.height, least)], where);
						assert.equal((await browser.box("[data-frame] > main")).y, bar.y + bar.height, where);
						// The content inside the area: the bar's own padding only where the area reaches the window's edge.
						assert.equal(
							(await browser.box("[data-top-bar] [data-switcher-pi]")).x,
							Math.max(padding, area.x),
							where,
						);
						assert.equal(
							await end("[data-top-bar] [data-account-menu]"),
							Math.min(width - padding, area.x + area.width),
							where,
						);
						// The content in the bar's middle, which is the area's row where the area is high enough.
						for (const selector of ["[data-top-bar] [data-switcher-pi]", "[data-top-bar] [data-account-menu]"]) {
							const off = Math.abs((await middle(selector)) - (bar.y + bar.height / 2));
							assert.ok(off <= 2, `${where}: ${selector}`);
						}
					}
					await setTitlebarArea(browser, titlebarAreas(width)[0]);
					await browser.screenshot(join(SHOTS, `40-titlebar-area-${size}.png`));
					await setTitlebarArea(browser, undefined);
					assert.deepEqual(await browser.box("[data-top-bar]"), own);
					// A whole-page view's area starts at the area's top.
					await page.open(`/w/${pi}/${A}?view=p4-test-app.whole`);
					await browser.wait(`document.querySelector("[data-whole]") !== null`);
					for (const area of titlebarAreas(width)) {
						await setTitlebarArea(browser, area);
						assert.equal((await browser.box('[data-frame][data-area="page"] > main')).y, area.y);
					}
				},
				{ viewport },
			);
		});
	}
});

describe("the page's view host on the chrome's own pages", { skip: BROWSER_SKIP }, () => {
	/** Waits for the page opener (`test/plugins/page-opener`) and has it open `workspace` through the page's host. */
	async function open(page: OpenedPage, workspace: string): Promise<void> {
		await page.browser.wait(`document.documentElement.dataset.pageOpener !== undefined`);
		await page.browser.evaluate(
			`window.dispatchEvent(new CustomEvent("page-opener.open", { detail: ${JSON.stringify(workspace)} }))`,
		);
	}

	// Astra, round 2: on `/me` nothing bound the page's host to the screen, so Back lost to the late answer.
	it("drops a page-level open pending on /me at Back to another chrome page: its late answer moves nothing", async () => {
		await chromePage(
			"anna",
			async (page, { N }) => {
				await recordFrames(page);
				await page.open("/no-such-screen");
				await page.browser.wait(NOT_FOUND);
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-me]");
				await page.browser.wait(ME);
				await gateFrames(page, "pi.things.locate");
				await open(page, N);
				await gatedFrames(page);
				const [pending] = await heldFrames(page);
				if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
				await page.browser.back();
				await page.browser.wait(NOT_FOUND);
				await releaseFrames(page);
				await eventually(
					() => sentFrames(page),
					(frames) => frames.some((frame) => frame.kind === "release" && frame.id === pending.id),
				).catch(() => {
					throw new Error("the dropped open's Locate was never released");
				});
				// Two frames: whatever the answer would have done is done.
				await page.browser.evaluate(
					"new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done)))",
				);
				assert.equal(await page.browser.evaluate("location.pathname"), "/no-such-screen");
			},
			{ plugins: ["test/plugins/page-opener"] },
		);
	});

	// Astra, round 2: a refusal on `/me` showed nothing.
	it("shows a page-level open's refusal on /me as Not available in place, until the next move", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/me");
				await page.browser.wait(ME);
				const before = await page.browser.history();
				await open(page, "missing-id");
				await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
				await at(page, "/me");
				assert.deepEqual((await page.browser.history()).urls, before.urls);
				// The next move (Me again: no new entry, the entry renewed, a new screen) shows the page.
				await page.browser.click("[data-account-menu]");
				await page.browser.click("[data-account-me]");
				await page.browser.wait(ME);
				assert.equal(
					await page.browser.evaluate(`document.querySelector("[data-things-not-available]") === null`),
					true,
				);
			},
			{ plugins: ["test/plugins/page-opener"] },
		);
	});
});

describe("the page's view host and the page's readers", { skip: BROWSER_SKIP }, () => {
	/** Has the test app's opening probe open `id` through the page's view host. */
	async function opening(page: OpenedPage, id: string): Promise<void> {
		await page.browser.evaluate(`document.querySelector("[data-open-id]").value = ""`);
		await page.browser.type("[data-open-id]", id);
		await page.browser.click("[data-open-target]");
	}

	// Opus, round 3, S1: a second `usePageView()` caller bound the host; unmounted, it left the host bound to nothing.
	it("a second usePageView caller neither binds nor unbinds the page's view host, and reads its refusal", async () => {
		await chromePage(
			"anna",
			async (page, { pi, A, C, secret }) => {
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`document.documentElement.dataset.pageReader === "app"`);
				await opening(page, secret);
				await page.browser.wait(NOT_AVAILABLE);
				await page.browser.wait(`document.documentElement.dataset.pageReader === "denied"`);
				await page.open(pathTo([pi, A, C], "?app=p4-test-app.app"));
				await page.browser.wait(`document.documentElement.dataset.pageReader === "app"`);
				await page.browser.evaluate(`window.dispatchEvent(new Event("page-reader.hide"))`);
				await page.browser.wait(`document.documentElement.dataset.pageReader === undefined`);
				await opening(page, secret);
				await page.browser.wait(NOT_AVAILABLE);
			},
			{ plugins: ["test/plugins/page-reader"] },
		);
	});
});

const ME = `document.querySelector("[data-me]") !== null`;

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

const NOT_FOUND = `document.querySelector("[data-note='notFound']") !== null`;
