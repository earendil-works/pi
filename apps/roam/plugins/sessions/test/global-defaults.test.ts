// Global's defaults commands in a browser on the real server, handled by the sessions plugin's page hold (no session
// view has the focus): Change default location… writes the machine and folder its pages offered. Its defaults' thing is
// held by Pi's id: held by `""`, the kind placed the location at `""` and refused it ("This machine is not available
// here"), which the page stand-ins (`defaults-commands.test.tsx`) can't show.

import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { SessionDefaultsKind } from "@earendil-works/pi-roam/v1/sessions";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, thingsStore, within } from "@earendil-works/pi-roam/v1/testing";
import { homeFolder } from "../../../test/home-folder.ts";
import { piSettings } from "../../../test/page-tools.ts";
import { eventually } from "../../../test/until.ts";

it("Global's Change default location… writes the folder its page offered", { skip: BROWSER_SKIP }, async () => {
	const page = await openPage({ plugins: [], viewport: DESKTOP, as: owner }, context);
	try {
		const { browser, server } = page;
		const folder = await homeFolder(server, "code");
		const principal = await owner(server, context);
		const { pi } = await thingsStore(server.host, context);
		const thing = await server.host.root(async (ctx) => {
			const defaults = await ctx.get(OneThing, { kind: SessionDefaultsKind.name });
			return ids.thing(await until(defaults.thing, (id) => id !== "", within("defaults", ctx)), SessionDefaultsKind);
		}, context);
		await page.open(await piSettings(page));
		await browser.wait('document.querySelector("[data-things-list]") !== null');
		// Open the menu by its shortcut: Cmd+K on Apple devices, Ctrl+K elsewhere.
		const apple = await browser.evaluate<boolean>(`/^(Mac|iPhone|iPad|iPod)/.test(navigator.platform)`);
		const key = { key: "k", code: "KeyK", windowsVirtualKeyCode: 75, modifiers: apple ? 4 : 2 };
		await browser.call("Input.dispatchKeyEvent", { type: "keyDown", ...key });
		await browser.call("Input.dispatchKeyEvent", { type: "keyUp", ...key });
		await browser.type("[data-command-menu] input", "Change default location");
		await browser.click('[data-command-row="Change default location…"]');
		// The location page starts on This device, already picked in the field.
		await browser.wait(
			`Array.from(document.querySelectorAll("[data-command-chip]")).some(chip => chip.textContent === "This device")`,
		);
		await browser.type("[data-command-menu] input", "~/code");
		await browser.click('[data-command-row="Use ~/code"]');
		await server.host.root(
			async (ctx) => {
				const defaults = await ctx.get(SessionDefaultsKind.contract, { workspace: pi, thing });
				// The write's end shows either in the defaults or in the page's failure notice: whichever comes first.
				const result = await eventually(
					async () => {
						const location = defaults.defaults?.value.location;
						return {
							folder: location?.kind === "folder" ? location.location.folder : undefined,
							failure: await browser.evaluate<string | null>(
								'document.querySelector("[data-command-failure]")?.textContent ?? null',
							),
						};
					},
					(seen) => seen.failure !== null || seen.folder === folder,
				);
				assert.equal(result.failure, null, "the write wasn't refused");
				assert.equal(result.folder, folder, "the defaults' folder");
			},
			context,
			{ principal },
		);
		assert.deepEqual(browser.errors, []);
		assert.deepEqual(server.errors, []);
	} finally {
		await page.close(context);
	}
});
