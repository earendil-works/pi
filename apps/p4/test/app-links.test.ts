// An app's links on the page (target §21, "An app's links"; `useAppLinks`, `useOpenAppLink`), in a browser on the app
// links probe (`test/plugins/app-link-probe/`) over the test app's tree, desktop and phone. No link reads while it
// renders, so no page floods the server: 50 rows of links and 50 open buttons send no hold, and a render again sends
// none. A link names the app drawing the page, or the app a place's own Opens with names; one carrying a piece stays in
// the drawing app. A target known by id alone opens at the click with one `Locate`: 50 clicks on it while that read is
// held back share it, and the move goes to its own app once; a target on the shown path moves at once, with no read.
// The app's links name it from its first render, and give no link while a workspace's own Opens with isn't known.
// While another address loads (its `Locate` held back), the app still drawn keeps its links and opens from its own
// path in its own app; a joined open refused stays on its entry, Back and Forward not bringing the refusal back. The
// guides give the switcher's `?app=` its lifetime. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN` (but the
// guides' case).

import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import {
	at,
	gatedFrames,
	gateFrames,
	heldFrames,
	PAINTED,
	pathTo,
	recordFrames,
	releaseFrames,
	sentHolds,
} from "./page-tools.ts";
import { paging } from "./test-app-page.ts";

const PROBE = "p4-app-link-probe.app";

const PLUGINS = ["test/plugins/app-link-probe"];

/** The things layer's `Locate`, as a hold frame names its contract. */
const LOCATE = "pi.things.locate";

/** How many rows of links and open buttons the probe draws. */
const ROWS = 50;

/** The `href` the probe's link `selector` carries. */
function hrefOf(page: OpenedPage, selector: string): Promise<string | null> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)})?.getAttribute("href") ?? null`);
}

/** The probe drawn, the workspace `away` typed in for its open buttons, its links and buttons shown. */
async function shown(page: OpenedPage, away: string): Promise<void> {
	await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
	await page.browser.type("[data-link-probe-away]", away);
	await page.browser.click("[data-link-probe-show]");
	await page.browser.wait(`document.querySelectorAll("[data-link-probe-row]").length === ${ROWS}`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`an app's links (${form})`, { skip: BROWSER_SKIP }, () => {
		it("render 50 rows of links and 50 open buttons with no hold, and again with none", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
					const before = (await sentHolds(page)).length;
					await shown(page, N);
					await page.browser.click("[data-link-probe-bump]");
					await page.browser.wait(`document.querySelector("[data-link-probe]").dataset.linkProbeBumps === "1"`);
					assert.deepEqual((await sentHolds(page)).slice(before), [], "the links and their renders send no hold");
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("name the app drawing the page, a place's own app, and the drawing app with a piece", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					// Pi and C open with nothing of their own: the drawing app stays. A opens with the test app.
					assert.equal(await hrefOf(page, `[data-link-probe-path="${pi}"]`), pathTo([pi], `?app=${PROBE}`));
					assert.equal(
						await hrefOf(page, `[data-link-probe-path="${A}"]`),
						pathTo([pi, A], "?app=p4-test-app.app"),
					);
					assert.equal(await hrefOf(page, `[data-link-probe-path="${C}"]`), pathTo([pi, A, C], `?app=${PROBE}`));
					assert.equal(
						await hrefOf(page, "[data-link-probe-piece]"),
						pathTo([pi, A, C], `/-/inside?app=${PROBE}`),
					);
					assert.equal(await hrefOf(page, `[data-link-probe-row="7"]`), pathTo([pi, A, C], `/t/t7?app=${PROBE}`));
					// A link is followed in place, to the address it names.
					await page.browser.click(`[data-link-probe-path="${A}"]`);
					await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("open a target known by id alone with one Locate at the click, 50 clicks sharing it", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-open="0"]`);
					await gatedFrames(page);
					for (let click = 1; click < ROWS; click++) await page.browser.click(`[data-link-probe-open="${click}"]`);
					// Every frame after the first held hold waits behind it: a click that dropped and held anew would show here.
					const held = await heldFrames(page);
					const locates = held.filter((frame) => frame.kind === "hold" && frame.contract === LOCATE);
					assert.equal(locates.length, 1, "one Locate waits for every click");
					assert.equal(
						held.filter((frame) => frame.kind === "release").length,
						0,
						"no Locate dropped and held anew",
					);
					// Nothing moved while the path is out: the move waits for its read.
					assert.equal(
						await page.browser.evaluate("location.pathname + location.search"),
						pathTo([pi, A, C], `?app=${PROBE}`),
					);
					const entries = (await page.browser.history()).urls.length;
					await releaseFrames(page);
					// N opens with the nested app: the link's rule takes its own app.
					await at(page, pathTo([pi, A, N], "?app=p4-test-app.nested"));
					assert.equal((await page.browser.history()).urls.length, entries + 1, "one move");
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("name the app drawing them from its first render", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await page.browser.wait(
						`document.querySelector("[data-link-probe]")?.dataset.linkProbeFirst !== undefined`,
					);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-link-probe]").dataset.linkProbeFirst`),
						start,
					);
				},
				{ plugins: PLUGINS, viewport, chrome: true },
			);
		});

		it("give no link while a workspace's own Opens with isn't known", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, C);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-link-probe-unknown]").tagName`),
						"SPAN",
					);
					assert.equal(await hrefOf(page, "[data-link-probe-unknown]"), null);
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		for (const check of ["links", "opens"] as const) {
			it(`keep the drawing app's ${check} while another address loads`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C }) => {
						await recordFrames(page);
						const start = pathTo([pi, A, C], `?app=${PROBE}`);
						await page.open(start);
						await shown(page, C);
						const link = `document.querySelector('[data-link-probe-path="${C}"]').getAttribute("href")`;
						assert.equal(await page.browser.evaluate(link), start);
						// A's page waits for its Locate: the address is A's, the probe is still what the page draws.
						await gateFrames(page, LOCATE);
						await page.browser.click(`[data-link-probe-path="${A}"]`);
						await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
						await gatedFrames(page);
						await page.browser.evaluate(PAINTED);
						const [pending] = await heldFrames(page);
						assert.ok(pending?.kind === "hold" && pending.contract === LOCATE && pending.params.includes(A));
						assert.equal(
							await page.browser.evaluate(
								`document.querySelector("[data-link-probe]") !== null && document.querySelector("[data-app]") === null`,
							),
							true,
						);
						if (check === "links") assert.equal(await page.browser.evaluate(link), start);
						else {
							// C, on the path the probe still draws: back to it in the probe, at once.
							await page.browser.click(`[data-link-probe-open="0"]`);
							await at(page, start);
						}
						await releaseFrames(page);
					},
					{ plugins: PLUGINS, viewport, chrome: true },
				);
			});
		}

		it("keep a joined open refused on its entry; Back and Forward bring no refusal back", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, secret }) => {
					await recordFrames(page);
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await shown(page, secret);
					await page.browser.click(`[data-link-probe-path="${A}"]`);
					await page.browser.wait(`document.querySelector("[data-app]") !== null`);
					await page.browser.back();
					await at(page, start);
					await shown(page, secret);
					const before = await page.browser.history();
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-open="0"]`);
					await gatedFrames(page);
					await page.browser.click(`[data-link-probe-open="1"]`);
					const held = await heldFrames(page);
					assert.equal(held.filter((frame) => frame.kind === "hold" && frame.contract === LOCATE).length, 1);
					await releaseFrames(page);
					await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
					assert.deepEqual((await page.browser.history()).urls, before.urls);
					await page.browser.forward();
					await page.browser.wait(`document.querySelector("[data-app]") !== null`);
					await page.browser.back();
					await at(page, start);
					await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
				},
				{ plugins: PLUGINS, viewport, chrome: true },
			);
		});

		it("open a target on the shown path at once, with no read", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					// Every frame held back from now: a move that waited for a read would never land.
					await gateFrames(page, "");
					await page.browser.click("[data-link-probe-open-up]");
					// A, above C, opens with the test app.
					await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
					await releaseFrames(page);
					await page.browser.wait(`document.querySelector("[data-app]") !== null`);
				},
				{ plugins: PLUGINS, viewport },
			);
		});
	});
}

describe("the guides", () => {
	it("give the switcher's ?app= its lifetime: until a move reaches a workspace opening with another app", async () => {
		const stale: string[] = [];
		for (const name of ["page", "apps", "recipes"]) {
			const text = await readFile(new URL(`../docs/${name}.md`, import.meta.url), "utf8");
			for (const line of text.split("\n"))
				if (/until the next move|for that page only: the switcher's pick/.test(line))
					stale.push(`${name}.md: ${line}`);
		}
		assert.deepEqual(stale, []);
	});
});
