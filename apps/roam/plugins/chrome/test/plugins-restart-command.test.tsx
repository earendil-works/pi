// The owner's command Restart server (`plugins-commands.tsx`) in a page of its own on a real server under a supervisor:
// offered while the device policy's file has no problem the next start would refuse, it asks in the confirm once the menu
// closed, whose Restart restarts the server. The platform is Windows here, so `mod` is Ctrl. The other commands, and no
// supervisor: `plugins-commands.test.tsx`.
// roam-test: server test/supervised-server.ts

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { ControlPlugins } from "@earendil-works/pi-roam/v1/control";
import { menuClosed, menuRows, openMenu, pickRow } from "../../../test/command-menu.ts";
import { devicePolicy } from "../../../test/component-world.node.ts";
import { onPlatform } from "../../../test/platform.ts";
import { gone, present } from "../../../test/world-page.tsx";
import { checkoutStarts } from "./plugins-case.node.ts";
import { commandsPage } from "./plugins-commands-page.tsx";

describe("the owner's plugin commands", () => {
	onPlatform("Win32");

	it("restarts under a supervisor, asking in the confirm once the menu closed", async () => {
		// The restart is refused where the checkout's packages aren't built: not this case's.
		await checkoutStarts();
		const page = await commandsPage();
		const restarts = () => page.calls.log.filter(({ method }) => method === "restart");
		await openMenu(page, "Restart server");
		await pickRow(page, "Restart server");
		await present("[data-chrome-restart-confirm] [data-things-confirm-go]");
		menuClosed();
		assert.deepEqual(restarts(), [], "nothing restarts before the confirm");
		const restart = page.calls.hold(ControlPlugins, "restart");
		await page.user.click(await present("[data-chrome-restart-confirm] [data-things-confirm-go]"));
		assert.deepEqual((await restart.made).args[0], {});
		restart.release();
		await gone("[data-chrome-restart-confirm]");
		assert.equal(restarts().length, 1);
	});

	// Astra, W1 review: Restart server was offered while the next start would refuse the device policy's file; the chip
	// says a failure first, so the device policy's own state decides.
	it("offers no Restart while the device policy has a problem the next start would refuse", async () => {
		const page = await commandsPage();
		await openMenu(page, "Restart server");
		await page.user.keyboard("{Escape}");
		await gone("[data-command-menu]");
		// Both required and denied: no start takes it.
		await devicePolicy("pi.json", { plugins: { require: ["pi.ssh"], deny: ["pi.ssh"] } });
		await present('[data-plugins-chip="policy"]');
		await openMenu(page, "Plugins");
		assert.ok(!menuRows().includes("Restart server"), menuRows().join(", "));
	});
});
