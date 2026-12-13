// What still draws while the next address loads (target §21; `drawnPage`, `useDrawnPage`, `PageView`'s `current`), in
// a browser in the real frame, desktop and phone, on the app links probe (`test/plugins/app-link-probe/`) and a user
// plugin's app `other.app` written into the Pi's plugin root and applied while A's page waits for its `Locate`. It
// follows the live registry, for the chrome's parts too (`useDrawingApp`, through `test/plugins/drawing-monitor`): an
// app registered meanwhile names its app in the kept page's links and opens alike; one whose plugin is removed is drawn
// and bound no more; one whose plugin is reloaded draws its new registration, never the old, and never corrects the
// next page's address for a piece or a bar it changed, at any level of its piece (a view it hosts too); its own address
// is corrected once drawn for it again, on Back, also with the app still mounted (Back before the next page is decided,
// or C readable again after it was denied in place: `PageCurrent`); its pushes go as ever; its tiles keep its path; a
// refused open ends the app bound; a move inside one app keeps `useAppLinks`' identity; a stale link inside one app is
// corrected once, one history write, at the app's level and a hosted route's. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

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
	historyMoves,
	PAINTED,
	pathTo,
	recordFrames,
	recordHistory,
	releaseFrames,
} from "./page-tools.ts";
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
 * The app `other.app` as a user plugin for its reloads: `version` on its root (`data-other`), placing the chrome's items
 * itself where `own`, a piece of one segment where `route` (none of its own without), a link to A (`[data-go]`) and a
 * button pushing its piece `new` (`[data-push]`).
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
function Other({ path, route }) {
	const linkTo = useAppLinks();
	const href = useLinkHref();
	const a = path[1];
	const to = linkTo({ target: { kind: "workspace", workspace: a.workspace }, path: path.slice(0, 2).map((row) => row.workspace), opensWith: a.opensWith });
	return (
		<div data-other="${version}">
			<button data-push="" onClick={() => route.go("new")} type="button">change</button>
			{to === undefined ? null : <a data-go="" href={href(to)}>A</a>}
		</div>
	);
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

		// A reload of the app still drawn, its piece or its frame changed: it draws as its new registration says, and the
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
						// The frame's padding for an app placing the chrome's items, and whether the chrome's own are in the bar.
						const bar = `[document.querySelector("[data-frame]").dataset.bar ?? "none", document.querySelector("[data-title-bar] [data-account-menu]") === null ? "none" : "chrome"]`;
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
							// Its own items gone either way; "piece": no route of its own any more, so `details` is none of its.
							await load("2", false, change === "bar");
							await page.browser.wait(
								`document.documentElement.dataset.registrations === "2" && document.querySelector('[data-other="2"]') !== null`,
							);
							await page.browser.evaluate(PAINTED);
							assert.deepEqual(await page.browser.evaluate(bar), ["none", "chrome"]);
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

/** The test plugins for what a kept page owes its own address: the monitor, the page's kind, an opener of ids. */
const OWED = ["test/plugins/drawing-monitor", "test/plugins/page-reader", "test/plugins/page-opener"];

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`what a page only still drawn owes its own address (${form})`, { skip: BROWSER_SKIP }, () => {
		// Back to C before A's page is decided: C turns current again with the same app mounted, and corrects the piece
		// its reload made unreadable then ("outer": the app's own; "inner": the view it hosts), no remount needed; a push
		// from C while it is only still drawn goes as ever ("push").
		for (const change of ["outer", "inner", "push"] as const) {
			it(`corrects its piece once current again, Back before the next page is decided (${change})`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C }) => {
						const file = join(page.server.userRoot, "other.web.tsx");
						const load = async (version: string) => {
							await writeFile(
								file,
								change === "inner"
									? hosting(version, version === "1" ? "items" : "wide")
									: reloadable(version, false, version === "1" || change === "push"),
							);
							await page.server.apply(context);
						};
						await mkdir(page.server.userRoot, { recursive: true });
						await load("1");
						const start = pathTo(
							[pi, A, C],
							`${change === "inner" ? "/-/details/p1" : "/-/details"}?app=other.app`,
						);
						const destination = pathTo([pi, A], "?app=p4-test-app.app");
						const corrected = pathTo([pi, A, C], `${change === "inner" ? "/-/details" : ""}?app=other.app`);
						await recordFrames(page);
						await page.open(start);
						await page.browser.wait(
							`document.documentElement.dataset.pageReader === "app" && document.querySelector('[data-other="1"] [data-go]') !== null`,
						);
						if (change === "inner")
							await page.browser.wait(`document.querySelector("[data-items]")?.dataset.focused === "p1"`);
						await gateFrames(page, LOCATE);
						await page.browser.click("[data-go]");
						await at(page, destination);
						await gatedFrames(page);
						await page.browser.wait(`document.documentElement.dataset.pageReader === "loading"`);
						if (change === "push") {
							// A click in C, only still drawn: its push goes.
							await page.browser.click("[data-push]");
							await at(page, pathTo([pi, A, C], "/-/new?app=other.app"));
							await releaseFrames(page);
							return;
						}
						await load("2");
						await page.browser.wait(
							`document.documentElement.dataset.registrations === "2" && document.querySelector('[data-other="2"]${change === "inner" ? " [data-wide]" : ""}') !== null`,
						);
						await page.browser.evaluate(PAINTED);
						assert.equal(
							await page.browser.evaluate("location.pathname + location.search"),
							destination,
							"the kept app's reload doesn't correct the next page's address",
						);
						await page.browser.evaluate(`void (window.drawn = document.querySelector('[data-other="2"]'))`);
						// Back while A still waits: C is the address's again, its app the same.
						await page.browser.back();
						await page.browser.wait(`location.pathname.startsWith(${JSON.stringify(pathTo([pi, A, C]))})`);
						await releaseFrames(page);
						await page.browser.wait(
							`document.documentElement.dataset.pageReader === "app" && document.documentElement.dataset.drawing === "other.app" && document.querySelector('[data-other="2"]') !== null`,
						);
						await at(page, corrected);
						assert.equal(
							await page.browser.evaluate(`document.querySelector('[data-other="2"]') === window.drawn`),
							true,
							"the same app, still mounted",
						);
						await page.browser.forward();
						await at(page, destination);
					},
					{ plugins: OWED, viewport, chrome: true },
				);
			});
		}

		// The piece made unreadable while C draws but isn't current ("unreadable": C denied in place, the app staying;
		// "refused": an open refused on C's screen) or while it is ("current"): corrected once C is current.
		for (const change of ["unreadable", "refused", "current"] as const) {
			it(`corrects its piece once current, the app reloaded while C was ${change}`, async () => {
				const who = change === "unreadable" ? "kim" : "anna";
				await paging(
					who,
					async (page, { pi, A, C, person, secret }, writes) => {
						const file = join(page.server.userRoot, "other.web.tsx");
						const load = async (version: string) => {
							await writeFile(file, reloadable(version, false, version === "1"));
							await page.server.apply(context);
						};
						await mkdir(page.server.userRoot, { recursive: true });
						await load("1");
						const start = pathTo([pi, A, C], "/-/details?app=other.app");
						const destination = pathTo([pi, A], "?app=p4-test-app.app");
						const corrected = pathTo([pi, A, C], "?app=other.app");
						const showing = `document.documentElement.dataset.pageReader === "app" && document.documentElement.dataset.drawing === "other.app"`;
						const address = "location.pathname + location.search";
						const party = { kind: "person" as const, person: person[who] };
						await page.open(start);
						await page.browser.wait(
							`${showing} && document.querySelector('[data-other="1"] [data-go]') !== null`,
						);
						await at(page, start);
						if (change === "unreadable") {
							// Kim is in C alone: C turns unreadable with no readable place above it, the app staying on it.
							await writes.role(party, "none", { workspace: C });
							await page.browser.wait(`document.documentElement.dataset.pageReader === "denied"`);
							await page.browser.evaluate(PAINTED);
							assert.equal(await page.browser.evaluate(address), start, "unreadable in place");
							assert.equal(await mark(page, "drawing"), "other.app");
						} else if (change === "refused") {
							await page.browser.click("[data-go]");
							await at(page, destination);
							await page.browser.wait(`document.querySelector("[data-app]") !== null`);
							await page.browser.back();
							await at(page, start);
							await page.browser.wait(
								`${showing} && document.querySelector('[data-other="1"] [data-go]') !== null && document.documentElement.dataset.pageOpener !== undefined`,
							);
							await page.browser.evaluate(
								`void window.dispatchEvent(new CustomEvent("page-opener.open", { detail: ${JSON.stringify(secret)} }))`,
							);
							await page.browser.wait(
								`document.documentElement.dataset.pageReader === "denied" && document.documentElement.dataset.drawing === "none" && document.querySelector("[data-things-not-available]") !== null`,
							);
						}
						await load("2");
						await page.browser.wait(`document.documentElement.dataset.registrations === "2"`);
						await page.browser.evaluate(PAINTED);
						if (change === "unreadable") {
							assert.equal(await page.browser.evaluate(address), start, "an unreadable page corrects nothing");
							await writes.role(party, "editor", { workspace: C });
						} else if (change === "refused") {
							assert.equal(await page.browser.evaluate(address), start, "a refusal leaves the address alone");
							await page.browser.forward();
							await at(page, destination);
							await page.browser.wait(`document.querySelector("[data-app]") !== null`);
							await page.browser.back();
						}
						await page.browser.wait(`${showing} && document.querySelector('[data-other="2"]') !== null`);
						await at(page, corrected);
					},
					{ plugins: OWED, viewport, chrome: true },
				);
			});
		}
	});
}

/**
 * The app `other.app` as a user plugin with a link (`[data-go]`) to `link`: with no piece of its own ("outer"), or one
 * segment of its own and a hosted route over the rest that reads none (`useHostedRoute(undefined, …)`, "nested"), its
 * asks recorded in `window.asks`.
 */
function linking(link: string, level: "outer" | "nested"): string {
	const own =
		level === "outer"
			? ""
			: "route: { parse: (piece) => ({ value: piece[0], inner: piece.slice(1) }), format: (value) => (value ? [value] : []) },";
	const nested =
		level === "outer"
			? ""
			: `const onPiece = (piece, how) => {
		(window.asks ??= []).push([piece, how]);
		if (how === "replace") route.replace(route.value, piece);
		else route.go(route.value, piece);
	};
	useHostedRoute(undefined, route.inner, onPiece);`;
	return `import { defineFacet, plugin, Translations } from "@earendil-works/p4/v1";
import { appView, useHostedRoute } from "@earendil-works/p4/v1/web";
const other = plugin("other");
const messages = other.messages({ en: { title: "Other" } });
export default defineFacet((_host, self) => {
	self.contribute(Translations, messages.translations);
	appView(self, { app: other.app("app"), title: messages.message("title"), Icon: () => null, View: Other, ${own} });
});
function Other({ path, route }) {
	${nested}
	return <div data-other={path.at(-1).workspace}><a data-go="" href="${link}">Go</a></div>;
}`;
}

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a stale link inside one app (${form})`, { skip: BROWSER_SKIP }, () => {
		// A link in C to O with a piece the app reads none of: O's page turns current in the very render its piece turns
		// unreadable, the app the same. One correction, one history write, at either level; none for a piece it reads; none
		// again over Back, Forward and a refused open.
		const cases = [
			["outer", "stale"],
			["outer", "back-before"],
			["outer", "good"],
			["nested", "stale"],
			["nested", "good"],
		] as const;
		for (const [level, change] of cases) {
			it(`corrects the next page's piece once, the app kept mounted (${level}, ${change})`, async () => {
				await paging(
					"anna",
					async (page, { pi, A, C, O, secret }) => {
						const { browser } = page;
						const own = level === "outer" ? "" : "/-/details";
						const start = pathTo([pi, A, C], `${own}?app=other.app`);
						const clean = pathTo([pi, A, O], `${own}?app=other.app`);
						const stale = pathTo([pi, A, O], `${level === "outer" ? "/-/old" : "/-/details/old"}?app=other.app`);
						const to = change === "good" ? clean : stale;
						await mkdir(page.server.userRoot, { recursive: true });
						await writeFile(join(page.server.userRoot, "other.web.tsx"), linking(to, level));
						await page.server.apply(context);
						await recordFrames(page);
						await recordHistory(page);
						await page.open(start);
						const show = async (id: string) => {
							await browser.wait(
								`document.documentElement.dataset.pageReader === "app" && document.querySelector('[data-other="${id}"]') !== null`,
							);
							await browser.evaluate(PAINTED);
						};
						await show(C);
						await browser.evaluate(`void (window.mounted = document.querySelector("[data-other]"))`);
						// The addresses each replace writes.
						await browser.evaluate(
							`void (() => { window.paths = []; const real = history.replaceState.bind(history); history.replaceState = (state, title, url) => { window.paths.push(url); return real(state, title, url); }; })()`,
						);
						const base = (await historyMoves(page)).length;
						const moves = async () => (await historyMoves(page)).slice(base);
						await gateFrames(page, LOCATE);
						await browser.click("[data-go]");
						await at(page, to);
						await gatedFrames(page);
						await browser.wait(`document.documentElement.dataset.pageReader === "loading"`);
						const [hold] = await heldFrames(page);
						assert.ok(hold?.kind === "hold" && hold.contract === LOCATE && hold.params.includes(O));
						assert.deepEqual(await moves(), ["pushState"]);
						if (change === "back-before") {
							await browser.back();
							await at(page, start);
							await releaseFrames(page);
							await show(C);
							assert.deepEqual(await moves(), ["pushState"]);
							await browser.forward();
						} else await releaseFrames(page);
						await at(page, clean);
						await show(O);
						assert.equal(
							await browser.evaluate(`window.mounted === document.querySelector("[data-other]")`),
							true,
							"the same app, still mounted",
						);
						const after = await moves();
						for (let round = 0; round < 2; round++) {
							await browser.back();
							await at(page, start);
							await show(C);
							await browser.forward();
							await at(page, clean);
							await show(O);
						}
						await browser.evaluate(
							`void window.dispatchEvent(new CustomEvent("page-opener.open", { detail: ${JSON.stringify(secret)} }))`,
						);
						await browser.wait(
							`document.documentElement.dataset.pageReader === "denied" && document.documentElement.dataset.drawing === "none"`,
						);
						await browser.back();
						await at(page, start);
						await show(C);
						await browser.forward();
						await at(page, clean);
						await show(O);
						assert.deepEqual(await moves(), after, "no correction again over Back, Forward and a refused open");
						assert.deepEqual(
							after,
							change === "good" ? ["pushState"] : ["pushState", "replaceState"],
							"one correction per unreadable piece",
						);
						if (level === "nested")
							assert.deepEqual(
								await browser.evaluate("[window.paths, window.asks ?? []]"),
								change === "good" ? [[], []] : [[clean], [[[], "replace"]]],
								"one ask from the hosted route, one replace to its start",
							);
					},
					{ plugins: OWED, viewport, chrome: true },
				);
			});
		}
	});
}
