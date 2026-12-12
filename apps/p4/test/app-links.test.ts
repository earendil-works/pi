// An app's links on the page (target §21, "An app's links"; `useAppLinks`, `useOpenAppLink`), in a browser on the app
// links probe (`test/plugins/app-link-probe/`) over the test app's tree, desktop and phone. No link reads while it
// renders, so no page floods the server: 50 rows of links and 50 open buttons send no hold, and a render again sends
// none. A link names the app drawing the page, or the app a place's own Opens with names; one carrying a piece stays in
// the drawing app. A target known by id alone opens at the click with one `Locate`: 50 clicks on it while that read is
// held back share it, and the move goes to its own app once; a target on the shown path moves at once, with no read.
// The app's links name it from its first render, and give no link while a workspace's own Opens with isn't known.
// While another address loads (its `Locate` held back), the app still drawn keeps its links and opens from its own
// path in its own app; a joined open refused stays on its entry, Back and Forward not bringing the refusal back. What
// still draws follows the live registry, in the real frame and for the chrome's parts alike (`useDrawingApp`): an app
// registered meanwhile names its app in the kept page's links and opens alike; one whose plugin is removed is drawn and
// bound no more; one whose plugin is reloaded draws its new registration, never the old, and never corrects the next
// page's address for a piece or a bar it changed (its own address is, once current again, on Back); a refused open ends
// the app bound; a move inside one app keeps `useAppLinks`' identity. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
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

		it("never give a wrong link in their first render: the app drawing them, or none yet", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C }) => {
					const start = pathTo([pi, A, C], `?app=${PROBE}`);
					await page.open(start);
					await page.browser.wait(
						`document.querySelector("[data-link-probe]")?.dataset.linkProbeFirst !== undefined`,
					);
					// The apps load in a list's first render: no link then, or the right one, never one naming no app.
					const first = await page.browser.evaluate<string>(
						`document.querySelector("[data-link-probe]").dataset.linkProbeFirst`,
					);
					assert.ok(first === "" || first === start, `the first link: ${first}`);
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

/** The app `other.app` as a user plugin (one file in the Pi's plugin root): links to each workspace on its path and to
 * the sibling `SIBLING`, its `useAppLinks` and `Apps` registry as its first render had them compared with each render's,
 * and its registration's version (`VERSION`) on its root. */
const OTHER = `import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { Apps, appView, useAppLinks, useLinkHref, useRegistry } from "@earendil-works/p4/v1/web";
import { useLayoutEffect, useRef } from "react";
const other = plugin("other");
const messages = other.messages({ en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: other.app("app"), title: messages.message("title"), Icon: () => null, View: Other });
});
function Other({ path }) {
	const linkTo = useAppLinks();
	const href = useLinkHref();
	const apps = useRegistry(Apps);
	const first = useRef(undefined);
	const known = useRef(undefined);
	const root = useRef(null);
	useLayoutEffect(() => {
		if (apps === undefined) return;
		known.current ??= apps;
		first.current ??= linkTo;
		root.current.dataset.registry = String(known.current === apps);
		root.current.dataset.same = String(first.current === linkTo);
	}, [linkTo, apps]);
	const ids = path.map((row) => row.workspace);
	const at = (to) => (to === undefined ? undefined : href(to));
	return (
		<div data-other={ids.at(-1)} data-other-version="VERSION" ref={root}>
			<a data-sibling="" href={at(linkTo({ target: { kind: "workspace", workspace: "SIBLING" }, path: [...ids.slice(0, -1), "SIBLING"], opensWith: null }))}>sibling</a>
			{path.map((row, i) => <a key={row.workspace} data-go={row.workspace} href={at(linkTo({ target: { kind: "workspace", workspace: row.workspace }, path: ids.slice(0, i + 1), opensWith: row.opensWith }))}>{row.name}</a>)}
		</div>
	);
}`;

/**
 * The app `other.app` as a user plugin for its reloads: `version` on its root (`data-other`), drawing the page's top bar
 * itself where `own`, a piece of one segment where `route` (none of its own without), and a link to A (`[data-go]`).
 */
function reloadable(version: string, own: boolean, route: boolean): string {
	return `import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { appView, useAppLinks, useLinkHref } from "@earendil-works/p4/v1/web";
const other = plugin("other");
const messages = other.messages({ en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		app: other.app("app"), title: messages.message("title"), Icon: () => null, View: Other,
		${own ? `frame: "own",` : ""}
		${route ? "route: { parse: (piece) => ({ value: piece[0], inner: piece.slice(1) }), format: (value) => (value ? [value] : []) }," : ""}
	});
});
function Other({ path }) {
	const linkTo = useAppLinks();
	const href = useLinkHref();
	const a = path[1];
	const to = linkTo({ target: { kind: "workspace", workspace: a.workspace }, path: path.slice(0, 2).map((row) => row.workspace), opensWith: a.opensWith });
	return <div data-other="${version}">{to === undefined ? null : <a data-go="" href={href(to)}>A</a>}</div>;
}`;
}

/** The test plugins beside the probe: the monitor writing what the chrome's parts read on the document. */
const WATCHED = ["test/plugins/drawing-monitor", ...PLUGINS];

/** Writes `other.app` (`sibling` its sibling link's workspace, `version` its registration's) and applies it. */
async function installOther(page: OpenedPage, sibling: string, version: string): Promise<string> {
	const file = join(page.server.userRoot, "other.web.tsx");
	await mkdir(page.server.userRoot, { recursive: true });
	await writeFile(file, OTHER.replaceAll("SIBLING", sibling).replaceAll("VERSION", version));
	await page.server.apply(context);
	return file;
}

/** The document's mark `name` (`data-<name>`), as the drawing monitor writes it. */
function mark(page: OpenedPage, name: string): Promise<string | undefined> {
	return page.browser.evaluate(`document.documentElement.dataset[${JSON.stringify(name)}]`);
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`what still draws, in the real frame (${form})`, { skip: BROWSER_SKIP }, () => {
		it("ends the app bound once an open is refused", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, secret }) => {
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await page.browser.wait(`document.documentElement.dataset.drawing === "${PROBE}"`);
					await shown(page, secret);
					await page.browser.click(`[data-link-probe-open="0"]`);
					await page.browser.wait(
						`document.querySelector("[data-things-not-available]") !== null && document.querySelector("[data-link-probe]") === null`,
					);
					await page.browser.evaluate(PAINTED);
					assert.equal(await mark(page, "drawing"), "none", "no app bound while Not available shows");
				},
				{ plugins: WATCHED, viewport, chrome: true },
			);
		});

		it("names an app registered while a page is kept in that page's links and opens alike", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, O }, writes) => {
					await writes.store((store, ctx) =>
						store.setOpensWith({ workspace: A, opensWith: { kind: "app", app: ids.view("other.app") } }, ctx),
					);
					await recordFrames(page);
					await page.open(pathTo([pi, A, C], `?app=${PROBE}`));
					await shown(page, C);
					const link = `document.querySelector('[data-link-probe-path="${A}"]')?.getAttribute("href")`;
					// A opens with an app no plugin registers yet: its link stays in the probe.
					await page.browser.wait(`${link} === ${JSON.stringify(pathTo([pi, A], `?app=${PROBE}`))}`);
					await gateFrames(page, LOCATE);
					await page.browser.click(`[data-link-probe-path="${pi}"]`);
					await at(page, pathTo([pi], `?app=${PROBE}`));
					await gatedFrames(page);
					await installOther(page, O, "1");
					await page.browser.wait(`document.documentElement.dataset.registered === "true"`);
					await page.browser.evaluate(PAINTED);
					assert.equal(await mark(page, "drawing"), PROBE, "the probe still drawn");
					const current = pathTo([pi, A], "?app=other.app");
					assert.equal(await page.browser.evaluate(link), current, "the link names the app registered now");
					// A, above C on the path the probe still draws: opened at once, as its link names it.
					await page.browser.click("[data-link-probe-open-up]");
					await at(page, current);
					await releaseFrames(page);
				},
				{ plugins: WATCHED, viewport, chrome: true },
			);
		});

		for (const change of ["removed", "reloaded"] as const) {
			it(`draws an app whose plugin is ${change} while the next address loads ${change === "removed" ? "no more" : "in its new registration, never the old"}`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C, O }) => {
						const file = await installOther(page, O, "1");
						await recordFrames(page);
						await page.open(pathTo([pi, A, C], "?app=other.app"));
						await page.browser.wait(
							`document.documentElement.dataset.drawing === "other.app" && document.querySelector('[data-other-version="1"]') !== null`,
						);
						// A opens with the test app: its page waits for its Locate while Other is still drawn.
						await gateFrames(page, LOCATE);
						await page.browser.click(`[data-go="${A}"]`);
						await at(page, pathTo([pi, A], "?app=p4-test-app.app"));
						await gatedFrames(page);
						await page.browser.evaluate(PAINTED);
						assert.equal(await mark(page, "drawing"), "other.app");
						if (change === "removed") {
							await rm(file);
							await page.server.apply(context);
							await page.browser.wait(`document.documentElement.dataset.registered === "false"`);
							await page.browser.evaluate(PAINTED);
							assert.equal(await mark(page, "drawing"), "none", "no app bound");
							assert.equal(
								await page.browser.evaluate(`document.querySelector("[data-other]") === null`),
								true,
								"an app no plugin registers draws nothing",
							);
						} else {
							await installOther(page, O, "2");
							await page.browser.wait(`document.documentElement.dataset.registrations === "2"`);
							await page.browser.evaluate(PAINTED);
							assert.equal(
								await page.browser.evaluate(`document.querySelector('[data-other-version="1"]') === null`),
								true,
								"the old registration draws no more",
							);
							await page.browser.wait(`document.querySelector('[data-other-version="2"]') !== null`);
							assert.equal(await mark(page, "drawing"), "other.app");
						}
						await releaseFrames(page);
						await page.browser.wait(`document.querySelector("[data-app]") !== null`);
					},
					{ plugins: WATCHED, viewport, chrome: true },
				);
			});
		}

		// A reload of the app still drawn, its piece or its bar changed: it draws as its new registration says, and the
		// address, the next page's by now, is never corrected for it; the kept page's own address is, once it is current.
		for (const change of ["piece", "bar", "removed"] as const) {
			it(`never moves the next page's address for a kept app reloaded (${change})`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C }) => {
						const file = join(page.server.userRoot, "other.web.tsx");
						const load = async (version: string, own: boolean, route: boolean) => {
							await writeFile(file, reloadable(version, own, route));
							await page.server.apply(context);
						};
						await mkdir(page.server.userRoot, { recursive: true });
						await load("1", true, true);
						const start = pathTo([pi, A, C], "/-/details?app=other.app");
						const destination = pathTo([pi, A], "?app=p4-test-app.app");
						await recordFrames(page);
						await page.open(start);
						await page.browser.wait(
							`document.documentElement.dataset.drawing === "other.app" && document.querySelector('[data-other="1"] [data-go]') !== null`,
						);
						const bar = `[document.querySelector("[data-frame]").dataset.bar ?? "none", document.querySelector("[data-top-bar]")?.dataset.topBar ?? "none"]`;
						assert.deepEqual(await page.browser.evaluate(bar), ["own", "none"]);
						// A's page waits for its Locate while Other still draws C.
						await gateFrames(page, LOCATE);
						await page.browser.click("[data-go]");
						await at(page, destination);
						await gatedFrames(page);
						await page.browser.evaluate(PAINTED);
						if (change === "removed") {
							await rm(file);
							await page.server.apply(context);
							await page.browser.wait(`document.documentElement.dataset.registered === "false"`);
							await page.browser.evaluate(PAINTED);
							assert.deepEqual(await page.browser.evaluate(bar), ["none", "none"]);
							assert.equal(await mark(page, "drawing"), "none");
						} else {
							// Its own bar gone either way; "piece": no route of its own any more, so `details` is none of its.
							await load("2", false, change === "bar");
							await page.browser.wait(
								`document.documentElement.dataset.registrations === "2" && document.querySelector('[data-other="2"]') !== null`,
							);
							await page.browser.evaluate(PAINTED);
							assert.deepEqual(await page.browser.evaluate(bar), ["none", viewport.phone ? "phone" : "desktop"]);
						}
						assert.equal(
							await page.browser.evaluate("location.pathname + location.search"),
							destination,
							"the kept app's reload doesn't correct the next page's address",
						);
						await releaseFrames(page);
						await page.browser.wait(`document.querySelector("[data-app]") !== null`);
						await at(page, destination);
						if (change !== "removed") {
							// Back to C: corrected only now, its own address current ("piece": the start, in place).
							await page.browser.back();
							await at(page, change === "bar" ? start : pathTo([pi, A, C], "?app=other.app"));
							await page.browser.wait(`document.querySelector('[data-other="2"]') !== null`);
							await page.browser.forward();
							await at(page, destination);
						}
					},
					{ plugins: ["test/plugins/drawing-monitor"], viewport, chrome: true },
				);
			});
		}

		it("keeps useAppLinks' identity across a move inside one app", async () => {
			await paging(
				"anna",
				async (page, { pi, A, C, O }) => {
					await installOther(page, O, "1");
					await page.open(pathTo([pi, A, C], "?app=other.app"));
					await page.browser.wait(
						`document.documentElement.dataset.drawing === "other.app" && document.querySelector("[data-other]")?.dataset.same === "true"`,
					);
					await page.browser.evaluate(`void (window.mounted = document.querySelector("[data-other]"))`);
					await page.browser.click("[data-sibling]");
					await at(page, pathTo([pi, A, O], "?app=other.app"));
					await page.browser.wait(
						`document.querySelector("[data-other]")?.dataset.other === ${JSON.stringify(O)}`,
					);
					await page.browser.evaluate(PAINTED);
					const other = `document.querySelector("[data-other]")`;
					assert.equal(await page.browser.evaluate(`${other} === window.mounted`), true, "the same app, mounted");
					assert.equal(await page.browser.evaluate(`${other}.dataset.registry`), "true", "the same registry");
					assert.equal(await page.browser.evaluate(`${other}.dataset.same`), "true", "the same links function");
				},
				{ plugins: WATCHED, viewport, chrome: true },
			);
		});
	});
}
