// The main area's browser tests (`entry-*.test.ts`, `frame-scroll*.test.ts`): the tall view's pages
// (`test/plugins/tall-view`: 40 px rows under a sticky head), a workspace's Settings face as the page they pass through
// (drawn in the main area, its address never corrected), the steps through the page's history, the main area's position
// and the rows a view draws, a Back with steps run in the page as the view is drawn (`backTo`), and the page's focus.

import { type Browser, DESKTOP, type OpenedPage, PHONE, type Viewport } from "@earendil-works/pi-roam/v1/testing";
import { at, chromePage, pathTo } from "./chrome-page.ts";

/** The frame's main area. */
export const MAIN = `document.querySelector("[data-frame] > main")`;

/** The plugins of a tall view's page. */
export const PLUGINS = ["test/plugins/tall-view"];

/** The page's looks a rule holds at both of. */
export const LOOKS = [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const;

/** The tall view's address on the workspace at `path`. */
export const tall = (path: readonly string[]) => pathTo(path, "?view=roam-test-tall-view.tall");

/**
 * The Settings face of the workspace at `path`: a page drawn in the main area by no app, its address never corrected,
 * which the main area's tests pass through.
 */
export const settingsOf = (path: readonly string[]) => pathTo(path, "/settings");

/** Whether the Settings face is drawn. */
export const SETTINGS_DRAWN = `document.querySelector("[data-things-settings]") !== null`;

/** A page of the tall view `view` (`test/plugins/tall-view`) on A, drawn whole; `fn` gets its browser. */
export async function tallPage(
	viewport: Viewport,
	view: string,
	fn: (browser: Browser) => Promise<void>,
): Promise<void> {
	await chromePage(
		"anna",
		async (page, { pi, A }) => {
			await page.open(pathTo([pi, A], `?view=${view}`));
			await page.browser.wait(`document.querySelector("[data-tall-row='99']") !== null`);
			await fn(page.browser);
		},
		{ viewport, plugins: PLUGINS },
	);
}

/** Waits until the tall view of `workspace` shows its row `row`. */
export function drawn(browser: Browser, workspace: string, row = 99): Promise<void> {
	return browser.wait(`document.querySelector('[data-tall="${workspace}"] [data-tall-row="${row}"]') !== null`);
}

/** The main area's position now. */
export function position(browser: Browser): Promise<number> {
	return browser.evaluate<number>(`${MAIN}.scrollTop`);
}

/** The script that goes to `path` through the page's history owner (a push), as a link does (with `LISTENING`). */
export const goTo = (path: string) =>
	`dispatchEvent(new CustomEvent("tall-view.go", { detail: ${JSON.stringify(path)} }))`;

/** The script that goes to `path` in place of where the page is (a replace, `redirect`), with `LISTENING`. */
export const redirectTo = (path: string) =>
	`dispatchEvent(new CustomEvent("tall-view.redirect", { detail: ${JSON.stringify(path)} }))`;

/** Whether the view's plugin listens for its `tall-view.go` and `tall-view.redirect`. */
export const LISTENING = `document.documentElement.dataset.tallGo !== undefined`;

/** Goes to `path` (a push) and waits until the page's address is there. */
export async function go(page: OpenedPage, path: string): Promise<void> {
	await page.browser.wait(LISTENING);
	await page.browser.evaluate(goTo(path));
	await at(page, path);
}

/** Scrolls the main area to `top`. */
export function scroll(browser: Browser, top: number): Promise<void> {
	return browser.evaluate(`void (${MAIN}.scrollTop = ${top})`);
}

/** Sets the rows a tall view draws when it mounts (`undefined`: its 100). */
export function rowsAtMount(browser: Browser, rows: number | undefined): Promise<void> {
	return browser.evaluate(
		rows === undefined
			? "void delete document.documentElement.dataset.tallRows"
			: `void (document.documentElement.dataset.tallRows = "${rows}")`,
	);
}

/**
 * Has the mounted tall view draw 100 rows, and waits until a size observer of the test's own saw them, so the
 * frame's observers, made before it and told first, have run too.
 */
export async function grow(browser: Browser, workspace: string): Promise<void> {
	await browser.evaluate(`(() => {
		const view = document.querySelector('[data-tall="${workspace}"]');
		window.grown = false;
		new ResizeObserver((entries, observer) => {
			if (entries.at(-1).contentRect.height < 4000) return;
			window.grown = true;
			observer.disconnect();
		}).observe(view);
		dispatchEvent(new CustomEvent("tall-view.rows", { detail: 100 }));
	})()`);
	await browser.wait("window.grown === true");
}

/**
 * Leaves the tall view of the workspace at `path` at `top` for that workspace's Settings face (a page drawn in the main
 * area, its address never corrected), goes Back to it drawn with `rows` rows, too few
 * to reach `top`, and runs `then` (an async function's body) in the page as the view is drawn, with no round trip in
 * between: the restore waits for content only `QUIET_MS` (`restore.ts`), which a test's round trips could pass. `then`
 * has `main`, `view()`, `observed(element)` (once a size observer of its own saw `element`, by default the view: the
 * restore's, made before it and told first, saw it too), `appeared(selector)`, `rows(count)` (the view draws `count`
 * rows, observed), `goTo(path)` and `redirectTo(path)`; `beforeBack` runs in the page right before it goes Back.
 * Answers what `then` returns. The quiet time stays the one deadline these cases keep (an exception to testing.md rule
 * 3, accepted in review round 9): their steps take a few ms in the page (`rows(100)` measured at 8 ms) against its 500
 * ms; its own rules run with fake timers (`restore.test.ts`). The answer is read from the page once `then` is over, not
 * awaited through DevTools: Chromium drops the answer to an awaited evaluation whose promise settles in the task of a
 * navigation within the document (`Promise was collected`, measured in a fresh page under load in 4 of 10 cases whose
 * `then` ends with `goTo`; none once it settles a task later), though the page ran every step.
 */
export async function backTo<T = unknown>(
	page: OpenedPage,
	path: readonly string[],
	top: number,
	rows: number,
	then: string,
	beforeBack = "",
): Promise<T> {
	const { browser } = page;
	const workspace = path.at(-1)!;
	await page.open(tall(path));
	await drawn(browser, workspace);
	await scroll(browser, top);
	await go(page, settingsOf(path));
	await rowsAtMount(browser, rows);
	await browser.evaluate(`void (window.backToOutcome = undefined, (async () => {
		const main = ${MAIN};
		const view = () => document.querySelector('[data-tall="${workspace}"]');
		const observed = (element = view()) =>
			new Promise((done) => {
				const observer = new ResizeObserver(() => {
					observer.disconnect();
					done();
				});
				observer.observe(element);
			});
		const appeared = (selector) =>
			new Promise((done) => {
				if (document.querySelector(selector) !== null) return done();
				const watch = new MutationObserver(() => {
					if (document.querySelector(selector) === null) return;
					watch.disconnect();
					done();
				});
				watch.observe(document.body, { childList: true, subtree: true, attributes: true });
			});
		const rows = async (count) => {
			await appeared('[data-tall="${workspace}"][data-tall-listening]');
			dispatchEvent(new CustomEvent("tall-view.rows", { detail: count }));
			await appeared('[data-tall-row="' + (count - 1) + '"]');
			await observed();
		};
		const goTo = (path) => dispatchEvent(new CustomEvent("tall-view.go", { detail: path }));
		const redirectTo = (path) => dispatchEvent(new CustomEvent("tall-view.redirect", { detail: path }));
		const arrived = appeared('[data-tall="${workspace}"] [data-tall-row="${rows - 1}"]');
		${beforeBack}
		history.back();
		await arrived;
		${then}
	})().then(
		(value) => { window.backToOutcome = { value }; },
		(error) => { window.backToOutcome = { error: String(error?.stack ?? error) }; },
	))`);
	await browser.wait("window.backToOutcome !== undefined");
	const outcome = await browser.evaluate<{ readonly value?: T; readonly error?: string }>("window.backToOutcome");
	if (outcome.error !== undefined) throw new Error(`Browser: ${outcome.error}`);
	return outcome.value as T;
}
