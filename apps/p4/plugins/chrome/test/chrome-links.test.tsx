// The chrome's destinations that are places are links, on page stand-ins: the corner menu's Home and apps and the
// account menu's own page are link items, and Pi's "This Pi → Plugins" row is a link (Ctrl or middle click opens them
// elsewhere, Copy link copies them), not buttons that move the page.

import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ids } from "@earendil-works/p4/v1/testing";
import { type PageStandIns, pageStandIns } from "@earendil-works/p4/v1/testing/page";
import { waitFor } from "@testing-library/dom";
import { AccountMenu } from "../account-menu.tsx";
import { DesktopCorner } from "../corner-button.tsx";
import { PluginsSettingRow } from "../plugins-page.tsx";

const pi = ids.workspace("pi");

/** The address an element links to, or `undefined` when it is no link. */
const linkOf = (selector: string) => {
	const found = document.querySelector(selector);
	return found?.closest("a")?.getAttribute("href") ?? undefined;
};

/** Waits for `selector`, then clicks it. */
async function press(page: PageStandIns, selector: string): Promise<void> {
	const found = await waitFor(() => {
		const element = document.querySelector<HTMLElement>(selector);
		assert.ok(element !== null);
		return element;
	});
	await page.user.click(found);
}

describe("the chrome's links", () => {
	let page: PageStandIns;

	beforeEach(async () => {
		page = await pageStandIns(
			{
				as: { person: ids.person("anna"), name: "Anna", owner: true },
				tree: { workspace: pi, kind: ids.kind("pi.things.pi"), name: "Root" },
				builtIns: ["things"],
			},
			context,
		);
	});

	afterEach(async () => {
		await page.close(context);
	});

	// Page audit: these were menu items and a row whose click moved the page in this tab: no link to copy or open apart.
	it("draws the corner's Home, the account's own page and the Plugins row as links", async () => {
		page.render(
			<>
				<DesktopCorner page={{ kind: "nothing" }} />
				<AccountMenu />
				<PluginsSettingRow />
			</>,
		);
		await waitFor(() => assert.equal(linkOf("[data-chrome-plugins-row]")?.includes("~plugins"), true));
		await press(page, '[data-corner-button="desktop"]');
		await waitFor(() => assert.equal(linkOf("[data-corner-popup] [data-switcher-home]"), "/"));
		await page.user.keyboard("{Escape}");
		await press(page, "[data-account-menu]");
		await waitFor(() => assert.equal(linkOf("[data-account-popup] [data-account-me]"), "/me"));
		assert.deepEqual(page.errors, []);
	});
});
