// The owner's plugin commands (`plugins-commands.tsx`) in a page of its own on the real server, run from the command menu
// (the commands plugin loaded): Plugins opens the Plugins page; Apply plugin changes is offered only while the chip says
// plugins changed, and runs the Plugins page's call; Restart server isn't offered where no supervisor runs the server; a
// person who isn't an owner is offered none of them. The platform is Windows here, so `mod` is Ctrl. Under a supervisor:
// `plugins-restart-command.test.tsx`.
// roam-test: server plugins/chrome/test/plugins-root.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { waitFor } from "@testing-library/dom";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { onPlatform } from "../../../test/platform.ts";
import { here, present } from "../../../test/world-page.tsx";
import { PLUGINS_PAGE } from "../plugins-chip.tsx";
import { nothingToApply, rootFiles } from "./plugins-case.node.ts";
import { commandsPage } from "./plugins-commands-page.tsx";

describe("the owner's plugin commands", () => {
	onPlatform("Win32");

	it("opens the Plugins page; offers no Apply with nothing to apply, no Restart unsupervised", async () => {
		const page = await commandsPage();
		await page.loaded();
		await nothingToApply();
		await waitFor(() => assert.ok(document.querySelector('[data-plugins-chip="changed"]') === null));
		await openMenu(page, "Plugins");
		assert.ok(!menuRows().includes("Apply plugin changes"), menuRows().join(", "));
		assert.ok(!menuRows().includes("Restart server"), menuRows().join(", "));
		await pickRow(page, "Plugins");
		await waitFor(() => assert.ok(here().endsWith(PLUGINS_PAGE), here()));
	});

	it("applies while plugins changed", async () => {
		const page = await commandsPage();
		await rootFiles({
			"polls/server.ts":
				'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => void 0);\n',
		});
		await present('[data-plugins-chip="changed"]');
		const apply = page.calls.hold(ControlPlugins, "apply");
		await openMenu(page, "Apply plugin changes");
		await pickRow(page, "Apply plugin changes");
		await waitFor(menuClosed);
		assert.deepEqual((await apply.made).args[0], {});
		apply.refuse(new Error("not in this test"));
	});

	it("offers a person who isn't an owner none of them", async () => {
		const page = await commandsPage(false);
		await openMenu(page, "Sign out");
		for (const title of ["Plugins", "Apply plugin changes", "Restart server"])
			assert.ok(!menuRows().includes(title), menuRows().join(", "));
	});
});
