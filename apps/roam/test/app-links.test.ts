// Links to a target by its ids alone (target §21, "The address", "Back, reload, links"; `useLinks`), in a browser on
// the links probe (`test/plugins/app-link-probe/`) over the test app's tree, desktop and phone. A link reads nothing:
// 50 rows of links and 50 open buttons send no hold, and a render again sends none; each `href` is the target's arrival
// address (`/at/w/<ws>…`) naming what the link asks, from its first render. Followed, the page holds the target's
// `Locate` once and replaces the arrival address in place with the full address the rule of arrivals picks: one push,
// one replace, one `Locate` across the replace, Back one step; each destination lands where it asks (a workspace's own
// app, a piece in the drawing app, its Settings piece, an app or a view outright, the target's defaults). A copied
// arrival address opened in a new document (a reload, a new tab, a paste) lands where the click does, also under a
// framing host's link base; a denied one shows Not available at its own address, Back returning. Clicks on one
// unresolved target share its one `Locate`; Back during the read leaves the page where Back went; a target on the shown
// path opens at once with no read; the drawing app keeps its links while another address loads. A Settings address is
// the generic face, whatever the path's app. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { BROWSER_SKIP, DESKTOP, type OpenedPage, PHONE } from "@earendil-works/pi-roam/v1/testing";
import {
	at,
	gatedFrames,
	gateFrames,
	heldFrames,
	historyMoves,
	PAINTED,
	pathTo,
	recordFrames,
	recordHistory,
	releaseFrames,
	sentFrames,
	sentHolds,
} from "./page-tools.ts";
import { hrefIs } from "./plugins/framing-host/href-is.ts";
import { LINK_BASE } from "./plugins/framing-host/link-base.ts";
import { paging } from "./test-app-page.ts";
import { eventually } from "./until.ts";

const PROBE = "roam-app-link-probe.app";

const PLUGINS = ["test/plugins/app-link-probe"];

/** The things layer's `Locate`, as a hold frame names its contract. */
const LOCATE = "pi.things.locate";

/** How many rows of links and open buttons the probe draws. */
const ROWS = 50;

/** The `href` the probe's link `selector` carries. */
function hrefOf(page: OpenedPage, selector: string): Promise<string | null> {
	return page.browser.evaluate(`document.querySelector(${JSON.stringify(selector)})?.getAttribute("href") ?? null`);
}

/** The probe drawn, the workspace `away` typed in for its away link and open buttons, its links and buttons shown. */
async function shown(page: OpenedPage, away: string): Promise<void> {
	await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
	await page.browser.type("[data-link-probe-away]", away);
	await page.browser.click("[data-link-probe-show]");
	await page.browser.wait(`document.querySelectorAll("[data-link-probe-row]").length === ${ROWS}`);
}

/** The `Locate` holds `frames` holds for workspace `workspace`. */
function locatesOf(frames: Awaited<ReturnType<typeof sentFrames>>, workspace: string) {
	return frames.filter(
		(frame) => frame.kind === "hold" && frame.contract === LOCATE && frame.params.includes(workspace),
	);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`links by a target's ids (${form})`, { skip: BROWSER_SKIP }, () => {
		it("render 50 rows of links and 50 open buttons with no hold, and again with none", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
					// Anna can't edit Global's defaults. Once that answer comes, the commands ask where she can
					// edit some, even if the probe is drawn already (`open-request-waves.test.ts`, `annasLoad`).
					const before = await eventually(
						() => sentHolds(page),
						(holds) =>
							holds.some(
								({ contract, params }) =>
									contract === "pi.things.role-places" && params.includes('"makes":"pi.sessions.defaults"'),
							),
					);
					await shown(page, N);
					await page.browser.click("[data-link-probe-bump]");
					await page.browser.wait(`document.querySelector("[data-link-probe]").dataset.linkProbeBumps === "1"`);
					assert.deepEqual(
						(await sentHolds(page)).slice(before.length),
						[],
						"the links and their renders send no hold",
					);
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("name a target by its ids alone with what the link asks, from their first render", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await page.browser.wait(
						`document.querySelector("[data-link-probe]")?.dataset.linkProbeFirst !== undefined`,
					);
					assert.equal(
						await page.browser.evaluate(`document.querySelector("[data-link-probe]").dataset.linkProbeFirst`),
						`/at/w/${C}?from=${PROBE}`,
						"the first render's link is the final one",
					);
					await shown(page, N);
					const hrefs = {
						pi: await hrefOf(page, `[data-link-probe-path="${pi}"]`),
						A: await hrefOf(page, `[data-link-probe-path="${A}"]`),
						piece: await hrefOf(page, "[data-link-probe-piece]"),
						settings: await hrefOf(page, "[data-link-probe-settings]"),
						default: await hrefOf(page, "[data-link-probe-default]"),
						app: await hrefOf(page, "[data-link-probe-app]"),
						view: await hrefOf(page, "[data-link-probe-view]"),
						row: await hrefOf(page, `[data-link-probe-row="7"]`),
					};
					assert.deepEqual(hrefs, {
						pi: `/at/w/${pi}?from=${PROBE}`,
						A: `/at/w/${A}?from=${PROBE}`,
						piece: `/at/w/${C}/-/inside?app=${PROBE}`,
						settings: `/at/w/${C}/settings?from=${PROBE}`,
						default: `/at/w/${C}`,
						app: `/at/w/${C}?app=roam-test-app.app`,
						view: `/at/w/${C}?view=roam-test-app.wide`,
						row: `/at/w/${C}/t/t7?from=${PROBE}`,
					});
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("land at the full address in place: one push, one replace, one Locate across it, Back one step", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordHistory(page);
					await recordFrames(page);
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await shown(page, N);
					const moves = (await historyMoves(page)).length;
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-path="${A}"]`);
					await at(page, `/at/w/${A}?from=${PROBE}`);
					await gatedFrames(page);
					assert.equal(locatesOf(await heldFrames(page), A).length, 1, "the arrival holds A's Locate");
					await releaseFrames(page);
					// A opens with the test app: its own app, by the link's rule.
					await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
					await page.browser.wait(`document.querySelector("[data-app]") !== null`);
					assert.deepEqual((await historyMoves(page)).slice(moves), ["pushState", "replaceState"]);
					const frames = await sentFrames(page);
					const [locate, ...more] = locatesOf(frames, A);
					assert.equal(more.length, 0, "one Locate across the replace");
					assert.ok(locate?.kind === "hold");
					assert.ok(
						!frames.some((frame) => frame.kind === "release" && frame.id === locate.id),
						"the Locate stays held at the full address",
					);
					await page.browser.back();
					await at(page, start);
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("land where each link asks", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					const cases: readonly (readonly [string, string])[] = [
						// The drawing app's piece pins it.
						["[data-link-probe-piece]", pathTo([pi, A, C], `/-/inside?app=${PROBE}`)],
						// The drawing app declares its Settings piece: the face in it.
						["[data-link-probe-settings]", pathTo([pi, A, C], `/-/~settings?app=${PROBE}`)],
						// The target's defaults: the path's app (A opens with the test app).
						["[data-link-probe-default]", pathTo([pi, A, C], "?app=roam-test-app.app")],
						["[data-link-probe-app]", pathTo([pi, A, C], "?app=roam-test-app.app")],
						["[data-link-probe-view]", pathTo([pi, A, C], "?view=roam-test-app.wide")],
						// N opens with the nested app: its own.
						["[data-link-probe-away-link]", pathTo([pi, A, N], "?app=roam-test-app.nested")],
						// C opens with nothing of its own: the drawing app stays.
						[`[data-link-probe-path="${C}"]`, start],
					];
					for (const [link, lands] of cases) {
						await page.open(start);
						await shown(page, N);
						await page.browser.click(link);
						await at(page, lands);
					}
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("opened in a new document (a reload, a new tab, a paste), land where the click does", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					const piece = (await hrefOf(page, "[data-link-probe-piece]"))!;
					const away = (await hrefOf(page, "[data-link-probe-away-link]"))!;
					await page.open(piece);
					await at(page, pathTo([pi, A, C], `/-/inside?app=${PROBE}`));
					await page.browser.wait(
						`document.querySelector("[data-link-probe]")?.dataset.linkProbePieceNow === "inside"`,
					);
					await page.open(away);
					await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
					// The full address it landed at is the screen: a reload stays.
					await page.browser.reload();
					await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("under a framing host's link base, name the base and land in place", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					await hrefIs(
						() => hrefOf(page, "[data-link-probe-away-link]"),
						`${LINK_BASE}/at/w/${N}?from=${PROBE}`,
						"the away link under the base",
					);
					await page.browser.click("[data-link-probe-away-link]");
					await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
				},
				{ plugins: [...PLUGINS, "test/plugins/framing-host"], viewport },
			);
		});

		it("show Not available at a denied arrival address; Back returns", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, secret }) => {
					await recordHistory(page);
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await shown(page, secret);
					const moves = (await historyMoves(page)).length;
					await page.browser.click("[data-link-probe-away-link]");
					await at(page, `/at/w/${secret}?from=${PROBE}`);
					await page.browser.wait(`document.querySelector("[data-things-not-available]") !== null`);
					await page.browser.evaluate(PAINTED);
					assert.deepEqual((await historyMoves(page)).slice(moves), ["pushState"], "the arrival stays as it is");
					await page.browser.back();
					await at(page, start);
					await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("share one Locate among clicks on one unresolved target", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, N);
					const entries = (await page.browser.history()).urls.length;
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-open="0"]`);
					await gatedFrames(page);
					for (let click = 1; click < ROWS; click++) await page.browser.click(`[data-link-probe-open="${click}"]`);
					const held = await heldFrames(page);
					assert.equal(locatesOf(held, N).length, 1, "one Locate waits for every click");
					assert.equal(held.filter((frame) => frame.kind === "release").length, 0, "no Locate held anew");
					await releaseFrames(page);
					await at(page, pathTo([pi, A, N], "?app=roam-test-app.nested"));
					assert.equal((await page.browser.history()).urls.length, entries + 1, "one step");
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("leave the page where Back went when the read answers after it", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, N }) => {
					await recordFrames(page);
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await shown(page, N);
					await gateFrames(page, LOCATE);
					await page.browser.click("[data-link-probe-away-link]");
					await at(page, `/at/w/${N}?from=${PROBE}`);
					await gatedFrames(page);
					await page.browser.back();
					await at(page, start);
					await releaseFrames(page);
					await page.browser.evaluate(PAINTED);
					await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
					assert.equal(await page.browser.evaluate("location.pathname + location.search"), start);
					const urls = (await page.browser.history()).urls;
					assert.ok(!urls.some((url) => url.includes(`/w/${pi}/${A}/${N}`)), "the late answer rewrote no entry");
				},
				{ plugins: PLUGINS, viewport },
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
					// A, above C, opens with the test app: the full address at once, no arrival address.
					await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
					await releaseFrames(page);
					await page.browser.wait(`document.querySelector("[data-app]") !== null`);
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("keep the drawing app's links while another address loads", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					await recordFrames(page);
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await shown(page, C);
					const link = `document.querySelector('[data-link-probe-path="${C}"]').getAttribute("href")`;
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-path="${A}"]`);
					await at(page, `/at/w/${A}?from=${PROBE}`);
					await gatedFrames(page);
					await page.browser.evaluate(PAINTED);
					assert.equal(
						await page.browser.evaluate(
							`document.querySelector("[data-link-probe]") !== null && document.querySelector("[data-app]") === null`,
						),
						true,
						"the probe still draws",
					);
					assert.equal(await page.browser.evaluate(link), `/at/w/${C}?from=${PROBE}`);
					await releaseFrames(page);
					await at(page, pathTo([pi, A], "?app=roam-test-app.app"));
				},
				{ plugins: PLUGINS, viewport },
			);
		});

		it("show a Settings address as the generic face, whatever the path's app", async () => {
			await paging(
				"anna",
				async (page, { pi, A, N }) => {
					// N opens with the nested app, which declares its Settings piece: the address stays the generic face.
					const face = pathTo([pi, A, N], "/settings");
					await page.open(face);
					await page.browser.wait(`document.querySelector('[data-things-settings="workspace"]') !== null`);
					await page.browser.evaluate(PAINTED);
					assert.equal(await page.browser.evaluate("location.pathname + location.search"), face);
				},
				{ plugins: PLUGINS, viewport },
			);
		});
	});
}
