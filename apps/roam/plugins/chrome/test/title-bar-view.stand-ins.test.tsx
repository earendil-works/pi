// The title bar (`title-bar-view.tsx`, `phone-bar.tsx`) and the account (`account.tsx`) on page stand-ins
// (`chrome-stand-ins.tsx`; the browser's `title-bar-view.test.ts`, `phone-bar.test.ts` and `account.test.ts`,
// ERNDL-1768): the bar the same for an app and a page no app draws, on a desktop and a phone: the account at its end, no
// app switcher, no command menu's button, no connection status while connected; the account is a link named by the
// person and what it opens, their own modal route over the page shown. A plugin's `TitleBarView` with `replaces`,
// rendering the built-in one over a model of its own: an item left out by its id, another at the bar's end in the
// account's place, on a desktop and a phone.
import assert from "node:assert/strict";
import { afterEach, describe, it } from "node:test";
import {
	type ConnectionState,
	BACKGROUND_CONTEXT as context,
	contribute,
	defineFacet,
} from "@earendil-works/pi-roam/v1";
import { DESKTOP, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { type PageStandIns, standInValue } from "@earendil-works/pi-roam/v1/testing/page";
import { CloudOffIcon, CloudSyncIcon, PageConnection } from "@earendil-works/pi-roam/v1/web";
import { waitFor } from "@testing-library/dom";
import { renderToStaticMarkup } from "react-dom/server";
import titleBarReplaced from "../../../test/plugins/chrome-title-bar-replaced/web.tsx";
import { A, chromeStandIns, HOST_KEEPS, PI } from "./chrome-stand-ins.tsx";

/** The text of what `selector` matches (none: `undefined`). */
const text = (selector: string) => document.querySelector(selector)?.textContent ?? undefined;

/** How many elements match `selector`. */
const count = (selector: string) => document.querySelectorAll(selector).length;

let page: PageStandIns | undefined;
afterEach(async () => {
	const done = page;
	page = undefined;
	if (done === undefined) return;
	try {
		assert.deepEqual(done.errors, []);
	} finally {
		await done.close(context);
	}
});

describe("the top bar on stand-ins", () => {
	it("keeps a native window without a link base out of the standalone phone layout", async () => {
		page = await chromeStandIns({ address: "/", viewport: PHONE, facets: [HOST_KEEPS] }, context);
		await waitFor(() => assert.equal(count('[data-top-bar="phone"] [data-account]'), 1));
		assert.equal(count("[data-framed-bar], [data-standalone-phone-bar]"), 0);
		assert.equal(count("[data-account] svg"), 1);
	});

	for (const viewport of [DESKTOP, PHONE])
		for (const [what, address, drawn] of [
			["an app", "/?app=roam-test-app.global", "[data-app='roam-test-app.global']"],
			["a page no app draws", `/w/${PI}/${A}?view=roam-test-app.wide`, "[data-wide]"],
		] as const)
			it(`holds the account at its end, no switcher, no command menu's button, no connection status while connected, for ${what} (${viewport.phone ? "phone" : "desktop"})`, async () => {
				// The commands plugin loaded, so its button could be drawn wherever someone placed it.
				page = await chromeStandIns({ address, viewport, commands: true }, context);
				await waitFor(() => assert.ok(document.querySelector(drawn) !== null, what));
				await waitFor(() =>
					assert.equal(count('[data-title-bar-slot="end"] [data-account]'), 1, "the account at the end"),
				);
				assert.equal(text("[data-account]"), viewport.phone ? "A" : "Anna");
				assert.equal(count('[data-account] [data-person-initial][aria-hidden="true"]'), viewport.phone ? 1 : 0);
				assert.equal(count("[data-title-bar] [data-command-menu-button]"), 0, "no command menu's button");
				assert.equal(count("[data-app-switcher], [data-switcher], [data-switcher-pi]"), 0, "no app switcher, no π");
				assert.equal(count("[data-connection]"), 0, "connected: no status");
			});
});

describe("the connection on stand-ins", () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`updates one polite, non-interactive status with the matching icon (${viewport.phone ? "phone" : "desktop"})`, async () => {
			// The registry takes its first contribution by plugin name (`a-…` sorts before the base's `pi`), ahead of the
			// page's always-connected stand-in.
			const state = standInValue<ConnectionState>("connected");
			const facet = defineFacet((host) =>
				contribute(host, "a-test-connection.state", (self) => {
					self.contribute(PageConnection, state.watch(self));
				}),
			);
			page = await chromeStandIns(
				{ address: "/", viewport, facets: [{ name: "a-test-connection", facet }] },
				context,
			);
			const status = await waitFor(() => {
				const output = document.querySelector<HTMLElement>(
					'[data-title-bar-slot="end"] output[aria-live="polite"]:empty',
				);
				assert.ok(output !== null, "an empty live region before disconnect");
				return output;
			});
			for (const [value, Icon, label] of [
				["connecting", CloudSyncIcon, "Connecting…"],
				["waiting", CloudOffIcon, "Offline"],
			] as const) {
				state.set(value);
				const actual: HTMLElement = await page.screen.findByRole("status", { name: label });
				assert.ok(actual === status, "the same live region announces each change");
				assert.equal(status.getAttribute("aria-live"), "polite");
				assert.equal(status.dataset.connection, value);
				assert.equal(status.textContent, label);
				assert.equal(status.querySelector("svg")?.outerHTML, renderToStaticMarkup(<Icon />));
				assert.equal(status.tabIndex, -1);
				assert.ok(status.closest("a,button,[role=button],[role=link]") === null);
			}
			state.set("connected");
			await waitFor(() => assert.ok(status.matches(":empty:not([data-connection],[aria-label])")));
			assert.ok(status.isConnected);
		});
	}
});

describe("the account on stand-ins", () => {
	it("names the person and opens their own modal route", async () => {
		page = await chromeStandIns({ address: "/?app=roam-test-app.global" }, context);
		const account = await waitFor(() => {
			const found = document.querySelector<HTMLElement>("[data-account]");
			assert.ok(found !== null, "the account");
			return found;
		});
		assert.equal(account.tagName, "A", "a link");
		assert.equal(account.getAttribute("aria-label"), "Anna, your settings", "named");
		await page.user.click(account);
		await waitFor(() =>
			assert.equal(page!.history.url, "/?app=roam-test-app.global&modal=pi.chrome.me", "their own page, over home"),
		);
		await waitFor(() => assert.ok(document.querySelector("[data-me]") !== null, "drawn"));
	});
});

describe("a redesigned title bar", () => {
	let page: PageStandIns | undefined;
	afterEach(() => page?.close(context));

	for (const viewport of [DESKTOP, PHONE]) {
		const form = viewport.phone ? "phone" : "desktop";
		it(`places the items by their ids: one left out, one at the end in the account's place (${form})`, async () => {
			page = await chromeStandIns(
				{
					address: `/w/${PI}/${A}`,
					viewport,
					facets: [{ name: "chrome-title-bar-replaced", facet: titleBarReplaced }],
				},
				context,
			);
			await waitFor(() =>
				assert.ok(document.querySelector('[data-title-bar-slot="end"] [data-test-end]') !== null, "at the end"),
			);
			await waitFor(() =>
				assert.ok(
					document.querySelector('[data-title-bar-slot="items"] [data-test-kept]') !== null,
					"kept in the row",
				),
			);
			assert.ok(document.querySelector("[data-test-dropped]") === null, "left out");
			assert.ok(document.querySelector("[data-account]") === null, "no account");
			assert.ok(document.querySelector('[data-title-bar-slot="title"]') === null, "no title's place");
			assert.deepEqual(page.errors, []);
		});
	}
});
