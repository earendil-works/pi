// The Plugins page's switch (`plugins-page.tsx`, `pi.control.plugins`' `switch()`) in a browser on Pi Roam's real
// server: a plugin of the user root, in the Yours group, turned off from its switch (its server code leaves: its
// command is gone) and on again; the row is a link apart from the switch, at least 48 px tall on a phone, opening the
// plugin's view without switching it (Back: the list, the switch still on). Phone and desktop. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (switching off a plugin with its page open)

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, type TestServer } from "@earendil-works/pi-roam/v1/testing";

/** The Plugins page: the chrome's Plugins app. */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** The fixture's switch (its row's hooks are on it). */
const SWITCH = `document.querySelector('[data-chrome-plugin="acme-polls"]')`;

/** The fixture's row: a link to its view. */
const ROW = `document.querySelector('[data-chrome-plugin="acme-polls"]').closest("li").querySelector("a")`;

describe("the Plugins page's switch", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`turns a plugin off and on from its switch, its row opening its view (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			try {
				await plugin(page.server);
				await page.server.apply(context);
				await page.open(PLUGINS_PAGE);
				await page.browser.wait(`${SWITCH}?.getAttribute("aria-checked") === "true"`);
				assert.equal(
					await page.browser.evaluate(
						`${SWITCH}.closest("[data-chrome-plugins-group]").dataset.chromePluginsGroup`,
					),
					"yours",
				);
				assert.equal(
					await page.browser.evaluate(`${SWITCH}.closest("a") === null`),
					true,
					"the switch apart from the link",
				);
				if (viewport.phone) {
					const height = await page.browser.evaluate<number>(`${ROW}.getBoundingClientRect().height`);
					assert.ok(height >= 48, `the row's target on a phone: ${height} px`);
				}
				await page.browser.evaluate(`${ROW}.click()`);
				await page.browser.wait(`document.querySelector('[data-chrome-plugin-view="acme-polls"]') !== null`);
				await page.browser.evaluate("history.back()");
				// Back on the list: the switch still on, the row's press having switched nothing.
				await page.browser.wait(`${SWITCH}?.getAttribute("aria-checked") === "true"`);
				await page.browser.evaluate(`${SWITCH}.click()`);
				await page.browser.wait(
					`${SWITCH}?.getAttribute("aria-checked") === "false" && !${SWITCH}.closest("li").textContent.includes("Turning")`,
				);
				assert.equal(await runs(page.server), false, "its server code left");
				await page.browser.evaluate(`${SWITCH}.click()`);
				await page.browser.wait(
					`${SWITCH}?.getAttribute("aria-checked") === "true" && !${SWITCH}.closest("li").textContent.includes("Turning")`,
				);
				assert.equal(await runs(page.server), true, "its server code runs again");
				assert.deepEqual(page.browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});

/** Writes the plugin `acme.polls` in the user root's folder `acme-polls`: its server serves the command `polls-ping`. */
async function plugin(server: TestServer): Promise<void> {
	const dir = join(server.userRoot, "acme-polls");
	await mkdir(dir, { recursive: true });
	await writeFile(
		join(dir, "plugin.json"),
		JSON.stringify({ name: "acme.polls", version: "1.0.0", title: "Polls", description: "Quick polls." }),
	);
	await writeFile(
		join(dir, "server.ts"),
		`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("acme.polls").id("ping"), (self) => {
		self.contribute(ServerCommands, { name: "polls-ping", run: async () => "pong" });
	});
});
`,
	);
}

/** Whether the fixture runs on the server: its command is served. */
async function runs(server: TestServer): Promise<boolean> {
	return (await server.host.registry(ServerCommands, context)).value.has("polls-ping");
}
