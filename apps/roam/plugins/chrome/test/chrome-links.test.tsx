// The chrome's destinations that are places are links: the corner menu's Home, apps and the person's own modal route are
// link items, the account is a link to that modal route over the page shown, and Pi's "This Pi → Plugins" row is a link
// (Ctrl or middle click opens them elsewhere, Copy link copies them), not buttons that move the page.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { waitFor } from "@testing-library/dom";
import { present } from "../../../test/world-page.tsx";
import { BarAccount } from "../account.tsx";
import { DesktopCorner } from "../corner-button.tsx";
import { PluginsSettingRow } from "../plugins-page.tsx";

/** The address an element links to, or `undefined` when it is no link. */
const linkOf = (selector: string) => {
	const found = document.querySelector(selector);
	return found?.closest("a")?.getAttribute("href") ?? undefined;
};

describe("the chrome's links", () => {
	// Page audit: these were menu items and a row whose click moved the page in this tab: no link to copy or open apart.
	it("draws the corner's Home, the account's own page and the Plugins row as links", async () => {
		const page = await componentPage({ as: "owner", builtIns: ["things"] });
		page.render(
			<>
				<DesktopCorner page={{ kind: "nothing" }} />
				<BarAccount />
				<PluginsSettingRow />
			</>,
		);
		await waitFor(() => assert.equal(linkOf("[data-chrome-plugins-row]")?.includes("app=pi.chrome.plugins"), true));
		await page.loaded();
		await page.user.click(await present('[data-corner-button="desktop"]'));
		await waitFor(() => assert.equal(linkOf("[data-corner-popup] [data-switcher-home]"), "/"));
		assert.equal(linkOf("[data-corner-popup] [data-account-me]"), "/?modal=pi.chrome.me");
		await page.user.keyboard("{Escape}");
		await waitFor(() => assert.equal(linkOf("[data-account]"), "/?modal=pi.chrome.me"));
	});
});
