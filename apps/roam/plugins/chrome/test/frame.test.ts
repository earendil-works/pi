// The frame (`frame.tsx`) in a browser: the page host asked once, the bar around the main area, the view keeping its
// place; a view, the chrome's own pages and an app whose view failed inset, an app and a whole-page view
// to the window's edges, at both widths (an unknown path the chrome's own, home without an app saying there is nothing
// yet, the default app held once from the page's start, which pages are inset: `frame.stand-ins.test.tsx`,
// ERNDL-1768; the page's holds across navigations: `corner-button.stand-ins.test.tsx`, `hold-boundary.test.ts`). The
// page's view host is bound to the chrome's own pages too: at an unknown path, the person's own modal route opens over
// it in place (no load), an open from there pushes the target's arrival address, Back returns to the unknown path with
// the modal route while its read is out (the late answer moves nothing), and a refusal shows Not available at the
// arrival address; one owner binds it, so another reader of the page, mounted or gone, changes nothing. A thing's
// Settings face, a page no app draws, draws its own head and way up, the bar naming nothing: its Rename row starts the
// edit of the name in its head, at both widths. In an app (ERNDL-1209) the bar, the desktop's and the phone's, keeps to
// the titlebar area: at its top, its height but at least a touch target's, its content inside it and centred in it,
// marked for dragging; a whole-page view's area starts at the area's top; in a browser the bar is full width at its own
// height. The main area's scrolling (ERNDL-1186): `frame-scroll*.test.ts`. A page hold's title-bar item
// (`test/plugins/bar-hold`) shows in the bar's row on a page with room for it and, the last item, folds into ⋯ first on
// a crowded bar, shown there when ⋯ opens, at both widths.
// Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import {
	gatedFrames,
	gateFrames,
	heldFrames,
	recordFrames,
	releaseFrames,
	sentFrames,
} from "../../../test/page-tools.ts";
import { TagKind } from "../../../test/plugins/chrome-kinds/contract.ts";
import { TestFilledApp, TestKioskApp } from "../../../test/plugins/test-app/contract.ts";
import { setTitlebarArea, titlebarAreas, token } from "../../../test/titlebar-area.ts";
import { eventually } from "../../../test/until.ts";
import { at, chromePage, PAINTED, pathTo, personOf } from "./chrome-page.ts";

describe("the frame", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`shows a page hold's title-bar item on every page, folding it into ⋯ first on a crowded bar (${width})`, async () => {
			await chromePage(
				"anna",
				async (page) => {
					const { browser } = page;
					const visible = (selector: string) =>
						`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;
					// A page with room for it: an unknown path, drawn by the chrome itself.
					await page.open("/elsewhere");
					await browser.wait(visible('[data-title-bar-slot="items"] [data-bar-hold]'));
					// The global app's piece whose items crowd the bar: the hold's, the last in tree order, folds first.
					await page.open("/-/bar?app=roam-test-app.global");
					await browser.wait(visible("[data-title-bar-more]"));
					await browser.wait(`document.querySelector("[data-bar-hold]") !== null`);
					assert.equal(await browser.evaluate(visible("[data-bar-hold]")), false, "folded");
					await browser.click("[data-title-bar-more]");
					await browser.wait(visible("[data-title-bar-panel] [data-bar-hold]"));
					assert.deepEqual(browser.errors, []);
				},
				{ viewport, plugins: ["test/plugins/bar-hold"] },
			);
		});

		it(`draws a thing's Settings face with its own head and way up, the bar naming nothing; its Rename row starts the edit in its head (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, tree, writes) => {
					const place = ids.workspace(await writes.workspace("Place", tree.pi));
					await writes.role(personOf(tree, "anna"), "editor", { workspace: place });
					const tag = await writes.thing("Red", { kind: TagKind.name, workspace: place });
					await page.open(pathTo([tree.pi, place], `/t/${tag}/settings`));
					const head = "[data-frame] > main [data-things-head]";
					await page.browser.wait(`document.querySelector("${head} [data-things-name]")?.textContent === "Red"`);
					await page.browser.wait(
						`document.querySelector('[data-frame] > main [data-things-settings-up="${place}"]')?.checkVisibility() === true`,
					);
					assert.equal(
						await page.browser.evaluate(
							`document.querySelector("[data-title-bar] :is([data-things-name], [data-things-rename])") === null`,
						),
						true,
						"the bar names no page",
					);
					const field = `${head} [data-things-rename]`;
					await page.browser.click("[data-things-manage] [data-things-rename-start]");
					await page.browser.wait(`document.activeElement?.matches(${JSON.stringify(field)}) === true`);
					assert.equal(
						await page.browser.evaluate(`document.querySelector(${JSON.stringify(field)}).value`),
						"Red",
					);
					await page.browser.escape();
					await page.browser.wait(`document.querySelector(${JSON.stringify(field)}) === null`);
				},
				{ viewport, plugins: ["test/plugins/chrome-kinds"] },
			);
		});
	}

	// b1311's real-frame screenshots, ERNDL-1271 round 2: main-area views sat flush against the window's edge.
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`insets a view, the chrome's own page and an app whose view failed, a whole-page view and an app not at all (${width})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const padding = `(() => {
						const main = getComputedStyle(document.querySelector("[data-frame] > main"));
						return {
							inline: main.paddingInlineStart,
							end: main.paddingInlineEnd,
							block: main.paddingBlockStart,
						};
					})()`;
					// The phone's tighter bar must not pull the page towards the window edges.
					const inset = async (what: string) => {
						const insetPx = await token(page.browser, "--semantic-dimension-space-padding-x-large");
						const main = await page.browser.evaluate<{ inline: string; end: string; block: string }>(padding);
						assert.equal(main.inline, `${insetPx}px`, what);
						assert.equal(main.end, main.inline, what);
						assert.notEqual(main.block, "0px", `${what}: ${JSON.stringify(main)}`);
					};
					await page.open(`/w/${pi}/${A}?view=roam-test-app.wide`);
					await page.browser.wait(`document.querySelector("[data-wide]") !== null`);
					await inset("a view");
					await page.open("/elsewhere");
					await page.browser.wait(NOT_FOUND);
					await inset("the chrome's own page");
					await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
					await page.browser.wait(`document.querySelector("[data-whole]") !== null`);
					const whole = await page.browser.evaluate<{ inline: string; block: string }>(padding);
					assert.deepEqual([whole.inline, whole.block], ["0px", "0px"]);
					// The app draws the main area to its edges and insets what it draws itself.
					await page.open(`/?app=${TestFilledApp}`);
					await page.browser.wait(`document.querySelector("[data-title-bar] [data-filled-bar]") !== null`);
					const app = await page.browser.evaluate<{ inline: string; end: string; block: string }>(padding);
					assert.deepEqual(
						[app.inline, app.end, app.block],
						["0px", "0px", "0px"],
						"an app drawn to the main area's edges",
					);
					// Its view failed: the failure is said inset, as a view's.
					await page.open(`/-/throws?app=${TestFilledApp}`);
					await page.browser.wait(`document.querySelector("[data-view-error]") !== null`);
					await inset("an app whose view failed");
					const errors = page.browser.errors.splice(0);
					assert.ok(
						errors.every(
							(error) =>
								error.includes(`${TestFilledApp} threw`) || error.includes("chrome: the page's view failed"),
						),
						errors.join("\n"),
					);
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
					await page.open(`/w/${pi}/${A}?view=roam-test-app.wide`);
					await browser.wait(`document.querySelector("[data-wide]") !== null && (${chrome})`);
				},
				{ viewport },
			);
		});
	}
});

describe("the frame in an app's window (ERNDL-1209)", { skip: BROWSER_SKIP }, () => {
	for (const [size, viewport, plugins] of [
		["desktop", DESKTOP, []],
		["phone", PHONE, []],
		["phone-host", PHONE, ["test/plugins/framing-host"]],
	] as const) {
		it(`keeps its bar in the titlebar area, otherwise full width at its own height (${size})`, async () => {
			await chromePage(
				"anna",
				async (page, { pi, A }) => {
					const { browser } = page;
					const width = viewport.width;
					// The bar's start: the Pi mark to Home in a browser tab (`HOME`), the screen's first item (`FIRST`) in a
					// host, which draws its own Home button; its end: the account.
					const start = size === "phone-host" ? FIRST : HOME;
					await page.open(`/?app=${TestFilledApp}`);
					await browser.wait(`document.querySelector("[data-top-bar] [data-account]") !== null`);
					await browser.wait(`document.querySelector("[data-top-bar] [data-filled-bar]") !== null`);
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
					// Only a standalone phone gets the tighter row and smaller edge padding.
					const standalone = size === "phone";
					const padding = await token(
						browser,
						standalone
							? "--semantic-dimension-space-padding-x-small"
							: "--semantic-dimension-space-padding-x-large",
					);
					const own = await browser.box("[data-top-bar]");
					const height = standalone ? 52 : await token(browser, "--semantic-dimension-size-top-navigation");
					assert.deepEqual([own.y, own.width, own.height], [0, width, height]);
					assert.equal((await browser.box(start)).x, padding);
					assert.equal(await end("[data-top-bar] [data-account]"), width - padding);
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
						assert.equal((await browser.box(start)).x, Math.max(padding, area.x), where);
						assert.equal(
							await end("[data-top-bar] [data-account]"),
							Math.min(width - padding, area.x + area.width),
							where,
						);
						// The content in the bar's middle, which is the area's row where the area is high enough.
						for (const selector of [start, "[data-top-bar] [data-account]"]) {
							const off = Math.abs((await middle(selector)) - (bar.y + bar.height / 2));
							assert.ok(off <= 2, `${where}: ${selector}`);
						}
					}
					await setTitlebarArea(browser, titlebarAreas(width)[0]);
					await browser.screenshot(join(SHOTS, `40-titlebar-area-${size}.png`));
					await setTitlebarArea(browser, undefined);
					assert.deepEqual(await browser.box("[data-top-bar]"), own);
					// A whole-page view's area starts at the area's top.
					await page.open(`/w/${pi}/${A}?view=roam-test-app.whole`);
					await browser.wait(`document.querySelector("[data-whole]") !== null`);
					for (const area of titlebarAreas(width)) {
						await setTitlebarArea(browser, area);
						assert.equal((await browser.box('[data-frame][data-area="page"] > main')).y, area.y);
					}
				},
				{ viewport, plugins },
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

	// Astra, round 2: on the chrome's own page nothing bound the page's host to the screen, so Back lost to the late
	// answer.
	it("an open from an unknown path arriving, Back returns to it: the arrival's late answer moves nothing", async () => {
		await chromePage(
			"anna",
			async (page, { N }) => {
				await recordFrames(page);
				await page.open("/no-such-screen");
				await page.browser.wait(NOT_FOUND);
				// The person's own modal route over the unknown path: followed in place, the document kept.
				await page.browser.evaluate("void (window.sameDocument = true)");
				await page.browser.click("[data-account]");
				await at(page, OVER_UNKNOWN);
				await page.browser.wait(ME);
				assert.equal(await page.browser.evaluate("window.sameDocument === true"), true, "no load");
				await gateFrames(page, "pi.things.locate");
				await open(page, N);
				await gatedFrames(page);
				const [pending] = await heldFrames(page);
				if (pending?.kind !== "hold") throw new Error("the gate holds no Locate hold first");
				// The open pushed the arrival address; Back returns to the unknown path while its Locate is held back.
				await page.browser.back();
				await at(page, OVER_UNKNOWN);
				await page.browser.wait(ME);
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
				assert.equal(await page.browser.evaluate("location.pathname + location.search"), OVER_UNKNOWN);
			},
			{ plugins: ["test/plugins/page-opener"] },
		);
	});

	// Astra, round 2: a refusal on the chrome's own page showed nothing.
	it("shows an open's refusal from an unknown path as Not available at the arrival address, Back returning", async () => {
		await chromePage(
			"anna",
			async (page) => {
				await page.open("/no-such-screen");
				await page.browser.wait(NOT_FOUND);
				const before = await page.browser.history();
				await open(page, "missing-id");
				await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
				await at(page, "/at/w/missing-id");
				assert.equal((await page.browser.history()).urls.length, before.urls.length + 1, "one step");
				await page.browser.back();
				await page.browser.wait(NOT_FOUND);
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
				await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
				await page.browser.wait(`document.documentElement.dataset.pageReader === "app"`);
				await opening(page, secret);
				await page.browser.wait(NOT_AVAILABLE);
				await page.browser.wait(`document.documentElement.dataset.pageReader === "unavailable"`);
				await page.open(pathTo([pi, A, C], "?app=roam-test-app.app"));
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

/** The person's own modal route, drawn. */
const ME = `document.querySelector("[data-me]") !== null`;

/** The person's own modal route over an unknown path. */
const OVER_UNKNOWN = "/no-such-screen?modal=pi.chrome.me";

/** The title bar's first item, at the bar's start. */
const FIRST = "[data-top-bar] [data-title-bar-item]";

/** The Pi mark to Home at the bar's start in a browser tab. */
const HOME = "[data-top-bar] [data-title-bar-home]";

const NOT_AVAILABLE = `document.querySelector("[data-things-not-available]") !== null`;

const NOT_FOUND = `document.querySelector("[data-note='notFound']") !== null`;
