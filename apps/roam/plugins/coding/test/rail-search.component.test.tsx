// The rail hosts the command menu independently of message search.

import assert from "node:assert/strict";
import { it } from "node:test";
import { componentPage } from "@earendil-works/pi-roam/v1/testing/component";
import { componentOf } from "@earendil-works/pi-roam/v1/web";
import { CommandMenuButton } from "@earendil-works/pi-roam/v1/web/commands";
import { waitFor } from "@testing-library/dom";
import { at, codingPage } from "../../../test/coding-page.tsx";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { absent } from "../../../test/world-page.tsx";
import { SearchSection } from "../rail-search.tsx";

onPlatform("Win32");

it("places the menu button even when no plugin serves the menu opener", async () => {
	const page = await componentPage({
		builtIns: [],
		components: [componentOf(CommandMenuButton, () => <span>Custom search</span>)],
	});
	page.render(<SearchSection />);
	await page.screen.findByText("Custom search");
});

it("without Search, the rail and keyboard still offer commands and sessions across projects", async () => {
	const { page, pi, p3, deployFix } = await codingPage({ builtIns: ["sessions"] }, ({ pi, loose }) => ({
		address: at([pi, loose]),
	}));
	await page.screen.findByRole("button", { name: "Search Pi" });
	await page.loaded();
	await openMenu(page, "New session");
	const commands = menuRows();
	assert.ok(!commands.includes("Search messages…"));
	await page.user.keyboard("{Escape}");
	await waitFor(menuClosed);
	await page.user.click(page.screen.getByRole("button", { name: "Search Pi" }));
	const input = await waitFor(() => {
		const field = document.querySelector<HTMLInputElement>("[data-command-menu] input");
		assert.ok(field && field === document.activeElement);
		return field;
	});
	assert.deepEqual(menuRows(), commands);
	assert.ok(absent("[data-coding-search]"));
	await page.user.type(input, "deploy");
	await waitFor(() => assert.ok(menuRows().includes("Deploy fix")));
	await page.loaded();
	assert.ok(!menuRows().some((title) => title.startsWith("Search messages")));
	assert.ok(absent("[data-command-group], [data-command-more]"));
	const session = document.querySelector('[data-command-row="Deploy fix"]');
	assert.ok(session?.textContent?.includes("p3"));
	assert.ok(session?.querySelector("time") === null, "session titles omit timestamps");
	await pickRow(page, "Deploy fix");
	await waitFor(() => assert.equal(location.pathname, at([pi, p3, deployFix]).split("?")[0]));
});
