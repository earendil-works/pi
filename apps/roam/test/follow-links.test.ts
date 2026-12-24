// The page's one listener for links (`src/api/v1/web/links.ts`), in Chromium (only when asked: `PI_ROAM_BROWSER_TESTS=1`
// with `CHROMIUM_BIN`), on the navigation probe's links (`test/plugins/navigation-probe/`, `?probe=links`) under the framing host
// stand-in's link base (`test/plugins/framing-host`). A plain click on a link to an address of the page's own moves the
// page in place (no load): one on the page's origin, one under the link base (its address the base stripped), Enter on
// a focused link, a click dispatched by script (never asked whether it is trusted), a link targeting `_SELF`, a menu's
// link item that closes the menu on the click, and a link its own handler removed before the listener ran (one move,
// never asked whether the link is still there), each a step; and a link opening a modal route over the page shown, also
// at an address the router does not read (a step). Every other click stays the browser's: one it can't cancel, one with
// a modifier key or the middle button, a link with `target="_blank"` or `_top` or `download`, an editable one, a
// fragment of this page, a link elsewhere or to an address the router does not read (a plugin's route, the base's), and
// a click a handler before it prevented. A last listener on the window reads what the page did with each click on a
// link, then keeps the browser from following it.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, ids, type OpenedPage, openPage } from "@earendil-works/pi-roam/v1/testing";
import { hrefIs } from "./plugins/framing-host/href-is.ts";
import { LINK_BASE } from "./plugins/framing-host/link-base.ts";

/** Where the probe's links are. */
const START = "/w/pi?probe=links";

/**
 * Installs the last listener (on the window, after the document's): each click on a link is kept in `window.__clicks`
 * as whether it was prevented and where the page is then, and its default is prevented; the document is marked, so a
 * load shows. Each navigation's type goes to `window.__navs`.
 */
const RECORD = `(() => {
	window.__document = "first";
	window.__clicks = [];
	window.__navs = [];
	navigation.addEventListener("navigate", (event) => window.__navs.push(event.navigationType));
	addEventListener("click", (event) => {
		if (!event.composedPath().some((target) => target instanceof HTMLAnchorElement)) return;
		window.__clicks.push({ prevented: event.defaultPrevented, at: location.pathname + location.search });
		event.preventDefault();
	});
})()`;

/** What the page did with a click on a link: whether it prevented the browser's following, where it is, no load. */
type Clicked = { readonly prevented: boolean; readonly at: string; readonly document: string };

/** What a click the page leaves to the browser leaves: nothing prevented, the page where it was, no load. */
const LEFT: Clicked = { prevented: false, at: START, document: "first" };

/** A click dispatched by script on the probe's link `link`, which the page follows in place to `at`. */
type Followed = { readonly name: string; readonly link: string; readonly at: string };

const FOLLOWED: readonly Followed[] = [
	// Never asked whether a click is trusted: Base UI clicks a menu item for a key.
	{ name: "follows a click dispatched by script", link: "plain", at: "/?plain=1" },
	{ name: "follows a link whose target is _SELF", link: "self", at: "/?self=1" },
];

/** A click the page leaves to the browser: on the probe's link `link`, dispatched with `init`. */
type LeftAlone = { readonly name: string; readonly link: string; readonly init?: Record<string, unknown> };

const LEFT_ALONE: readonly LeftAlone[] = [
	{ name: "leaves a click with Ctrl to the browser", link: "plain", init: { ctrlKey: true } },
	{ name: "leaves a click with Cmd to the browser", link: "plain", init: { metaKey: true } },
	{ name: "leaves a click with Shift to the browser", link: "plain", init: { shiftKey: true } },
	{ name: "leaves a click with Alt to the browser", link: "plain", init: { altKey: true } },
	{ name: "leaves a click with the middle button to the browser", link: "plain", init: { button: 1 } },
	// The browser follows it after the record: the page loads.
	{ name: "leaves a click it can't cancel to the browser", link: "plain", init: { cancelable: false } },
	{ name: "leaves a link with target _blank to the browser", link: "blank" },
	{ name: "leaves a link with target _top to the browser", link: "top" },
	{ name: "leaves a download link to the browser", link: "download" },
	{ name: "leaves an editable link to the browser", link: "editable" },
	{ name: "leaves a fragment of this page to the browser", link: "hash" },
	{ name: "leaves a link to another origin to the browser", link: "other" },
	{ name: "leaves a link to a plugin's route to the browser", link: "plugin" },
	{ name: "leaves a link to the base's route to the browser", link: "base-route" },
];

describe("the page's links", { skip: BROWSER_SKIP }, () => {
	let page: OpenedPage;

	beforeEach(async () => {
		page = await openPage(
			{
				plugins: ["test/plugins/navigation-probe", "test/plugins/framing-host"],
				leaveOut: ["chrome"],
				as: { kind: "person", person: ids.person("anna"), name: "Anna" },
				viewport: DESKTOP,
			},
			context,
		);
		await page.open(START);
		await page.browser.wait(`document.querySelector("[data-link-menu]") !== null`);
		// Drawn for good: laid out, and the fonts in, so no font arriving later moves a link under a click aimed before.
		await page.browser.evaluate("void document.body.offsetHeight, document.fonts.ready.then(() => true)");
		await page.browser.evaluate(RECORD);
	});

	afterEach(async () => {
		await page?.close(context);
	});

	/** The first click on a link recorded, once it came. */
	const clicked = async (): Promise<Clicked> => {
		await page.browser.wait("window.__clicks.length > 0");
		return page.browser.evaluate<Clicked>("({ ...window.__clicks[0], document: window.__document })");
	};

	/**
	 * Dispatches a click with `init` on the link `link` marks, as Base UI or the DOM does (no real input), and answers
	 * what the page did with it, read in the same task: a click the browser follows may load another page after it.
	 */
	const dispatched = (link: string, init: Record<string, unknown> = {}): Promise<Clicked> =>
		page.browser.evaluate<Clicked>(`(() => {
			window.__clicks = [];
			document.querySelector('[data-link="${link}"]').dispatchEvent(
				new MouseEvent("click", { bubbles: true, cancelable: true, composed: true, button: 0, ...${JSON.stringify(init)} }),
			);
			return { ...window.__clicks[0], document: window.__document };
		})()`);

	it("follows a plain click on a link to the page's own address in place, with no load", async () => {
		await page.browser.click(`[data-link="plain"]`);
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: "/?plain=1", document: "first" },
			"a plain click moves the page in place",
		);
		await page.browser.wait(`document.querySelector('[data-navigation-probe="home"]') !== null`);
		assertClean(page);
	});

	it("follows a link under the link base to the address after the base", async () => {
		const link = `[data-link="based"]`;
		await hrefIs(
			() => page.browser.evaluate<string | null>(`document.querySelector('${link}')?.getAttribute("href") ?? null`),
			`${LINK_BASE}/?based=1`,
			"the link's href under the link base",
		);
		await page.browser.click(link);
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: "/?based=1", document: "first" },
			"a link under the link base goes to its address in place",
		);
		assertClean(page);
	});

	it("follows Enter on a focused link", async () => {
		await page.browser.evaluate(`document.querySelector('[data-link="plain"]').focus()`);
		await page.browser.enter();
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: "/?plain=1", document: "first" },
			"Enter on a link moves the page in place",
		);
		assertClean(page);
	});

	for (const c of FOLLOWED) {
		it(c.name, async () => {
			assert.deepEqual(
				await dispatched(c.link),
				{ prevented: true, at: c.at, document: "first" },
				`${c.name}: what the page did`,
			);
			assertClean(page);
		});
	}

	it("follows a menu's link item that closes the menu on the click", async () => {
		await page.browser.click("[data-link-menu]");
		await page.browser.settled("[data-link-menu-popup]");
		await page.browser.click(`[data-link="menu"]`);
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: "/?menu=1", document: "first" },
			"a menu's link item moves the page in place",
		);
		assertClean(page);
	});

	it("follows a link its own handler removed before the listener ran, once", async () => {
		// Read after the document's listeners: whether the link was still in the document then.
		await page.browser.evaluate(`addEventListener("click", (event) => {
			window.__connected = event.composedPath().find((target) => target instanceof HTMLAnchorElement)?.isConnected;
		})`);
		await page.browser.click(`[data-link="removed"]`);
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: "/?removed=1", document: "first" },
			"a link gone from the document still moves the page in place",
		);
		assert.deepEqual(
			await page.browser.evaluate("[window.__connected, window.__navs]"),
			[false, ["push"]],
			"the link was gone, and the page moved once",
		);
		assertClean(page);
	});

	for (const c of LEFT_ALONE) {
		it(c.name, async () => {
			assert.deepEqual(await dispatched(c.link, c.init), LEFT, `${c.name}: what the page did`);
			assertClean(page);
		});
	}

	it("follows a link to a modal route over the page shown, a step, also at an address the router does not read", async () => {
		for (const at of [START, "/no-such-screen?probe=links"]) {
			if (at !== START) {
				await page.open(at);
				await page.browser.wait(`document.querySelector('[data-link="modal-route"]') !== null`);
				await page.browser.evaluate(RECORD);
			}
			await page.browser.click(`[data-link="modal-route"]`);
			assert.deepEqual(
				await clicked(),
				{ prevented: true, at: `${at}&modal=roam-test-navigation-probe.probe`, document: "first" },
				at,
			);
			assert.deepEqual(await page.browser.evaluate("window.__navs"), ["push"], `${at}: a step`);
		}
		assertClean(page);
	});

	it("leaves a click a handler prevented as it is", async () => {
		await page.browser.click(`[data-link="prevented"]`);
		assert.deepEqual(
			await clicked(),
			{ prevented: true, at: START, document: "first" },
			"a click a handler prevented stays where it is",
		);
		assertClean(page);
	});
});

/** No error on the page or the server. */
function assertClean(page: OpenedPage): void {
	assert.deepEqual(page.browser.errors, []);
	assert.deepEqual(page.server.errors, []);
}
