// What still draws while the next address loads (target §21; `drawnPage`, `useDrawnPage`, `PageView`'s `current`), in
// a browser in the real frame, desktop and phone, on the app links probe (`test/plugins/app-link-probe/`) and a user
// plugin's app `other.app` written into the Pi's plugin root and applied while A's page waits for its `Locate`. It
// follows the live registry, for the chrome's parts too (`useDrawingApp`, through `test/plugins/drawing-monitor`): an
// app registered meanwhile names its app in the kept page's links and opens alike; one whose plugin is removed is drawn
// and bound no more; one whose plugin is reloaded draws its new registration, never the old, and never corrects the
// next page's address for a piece or a bar it changed, at any level of its piece (a view it hosts too); its own address
// is corrected once drawn for it again, on Back; its tiles keep its path; a refused open ends the app bound; a move
// inside one app keeps `useAppLinks`' identity. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, PHONE } from "@earendil-works/p4/v1/testing";
import { at, gatedFrames, gateFrames, PAINTED, pathTo, recordFrames, releaseFrames } from "./page-tools.ts";
import { paging } from "./test-app-page.ts";

const PROBE = "p4-app-link-probe.app";

/** The things layer's `Locate`, as a hold frame names its contract. */
const LOCATE = "pi.things.locate";

/** The probe drawn, the workspace `away` typed in for its open buttons, its links and buttons shown. */
async function shown(page: OpenedPage, away: string): Promise<void> {
	await page.browser.wait(`document.querySelector("[data-link-probe]") !== null`);
	await page.browser.type("[data-link-probe-away]", away);
	await page.browser.click("[data-link-probe-show]");
	await page.browser.wait(`document.querySelectorAll("[data-link-probe-row]").length === 50`);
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

/**
 * The app `other.app` as a user plugin hosting a view of the test app: `version` on its root (`data-other`), a piece of
 * one segment of its own, then the hosted view `p4-test-app.<child>` at its focus with `route.inner`, its changes
 * through the app's `route`; a link to A (`[data-go]`) and the chrome's app tiles.
 */
function hosting(version: string, child: string): string {
	return `import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { appView, HostedView, useAppLinks, useLinkHref } from "@earendil-works/p4/v1/web";
import { AppTiles } from "@earendil-works/p4/v1/web/chrome";
const other = plugin("other");
const messages = other.messages({ en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, {
		app: other.app("app"), title: messages.message("title"), Icon: () => null, View: Other,
		route: { parse: (piece) => ({ value: piece[0], inner: piece.slice(1) }), format: (value) => (value ? [value] : []) },
	});
});
function Other({ path, focus, route }) {
	const linkTo = useAppLinks();
	const href = useLinkHref();
	const a = path[1];
	const to = linkTo({ target: { kind: "workspace", workspace: a.workspace }, path: path.slice(0, 2).map((row) => row.workspace), opensWith: a.opensWith });
	const onPiece = (inner, how) => (how === "push" ? route.go(route.value, inner) : route.replace(route.value, inner));
	return (
		<div data-other="${version}">
			{to === undefined ? null : <a data-go="" href={href(to)}>A</a>}
			<HostedView target={focus} view="p4-test-app.${child}" piece={route.inner} onPiece={onPiece} />
			<AppTiles />
		</div>
	);
}`;
}

/** The test plugins beside the probe: the monitor writing what the chrome's parts read on the document. */
const WATCHED = ["test/plugins/drawing-monitor", "test/plugins/app-link-probe"];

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

		// One level down: the kept app hosts a view through `HostedView` with its `route.inner`, and its reload hosts
		// one that reads no piece. The hosted view's correction comes up through the app's `replace`: it never rewrites
		// the next page's entry either, and C's own address is corrected when C is drawn for it again.
		for (const changed of [true, false]) {
			it(`never moves the next page's address for a kept app's hosted view reloaded (${changed ? "its piece unreadable" : "the same view"})`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C }) => {
						const file = join(page.server.userRoot, "other.web.tsx");
						const load = async (version: string, child: string) => {
							await writeFile(file, hosting(version, child));
							await page.server.apply(context);
						};
						await mkdir(page.server.userRoot, { recursive: true });
						await load("1", "items");
						const start = pathTo([pi, A, C], "/-/details/p1?app=other.app");
						const destination = pathTo([pi, A], "?app=p4-test-app.app");
						const tile = `document.querySelector('[data-app-tile="p4-test-app.global"]')?.getAttribute("href")`;
						const tileTo = pathTo([pi, A, C], "?app=p4-test-app.global");
						await recordFrames(page);
						await page.open(start);
						await page.browser.wait(
							`document.documentElement.dataset.drawing === "other.app" && document.querySelector('[data-other="1"] [data-go]') !== null && document.querySelector("[data-items]")?.dataset.focused === "p1" && ${tile} === ${JSON.stringify(tileTo)}`,
						);
						await gateFrames(page, LOCATE);
						await page.browser.click("[data-go]");
						await at(page, destination);
						await gatedFrames(page);
						await page.browser.evaluate(PAINTED);
						assert.equal(await page.browser.evaluate(tile), tileTo, "the kept app's tiles keep C's path");
						await load("2", changed ? "wide" : "items");
						const child = changed ? "wide" : "items";
						await page.browser.wait(
							`document.documentElement.dataset.registrations === "2" && document.querySelector('[data-other="2"] [data-${child}]') !== null`,
						);
						await page.browser.evaluate(PAINTED);
						assert.equal(await page.browser.evaluate(tile), tileTo, "and after its reload");
						assert.equal(
							await page.browser.evaluate("location.pathname + location.search"),
							destination,
							"the kept app's reload doesn't correct the next page's address",
						);
						await releaseFrames(page);
						await page.browser.wait(`document.querySelector("[data-app]") !== null`);
						await at(page, destination);
						// Back to C: p1, which the hosted view now reads not, dropped only now.
						await page.browser.back();
						await at(page, changed ? pathTo([pi, A, C], "/-/details?app=other.app") : start);
						await page.browser.forward();
						await at(page, destination);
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
