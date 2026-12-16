// The Plugins page's switch (`plugins-page.tsx`, `pi.control.plugins`' `switch()`) in a browser on p4's real server: a
// plugin of the user root, in the Yours group, turned off from its row (its server code leaves: its command is gone)
// and on again; its ⋯ is a target apart from the switch, the row at least 48 px tall on a phone, and opens the plugin's
// view without switching it (Back: the list, the switch still on). Phone and desktop. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE, type TestServer } from "@earendil-works/p4/v1/testing";

/** The Plugins page: the chrome's Plugins app. */
const PLUGINS_PAGE = "/?app=pi.chrome.plugins";

/** The fixture's switch (its row's hooks are on it). */
const SWITCH = `document.querySelector('[data-chrome-plugin="acme-polls"]')`;

/** The fixture's ⋯. */
const MORE = `document.querySelector('[data-chrome-plugin-more="acme-polls"]')`;

describe("the Plugins page's switch", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`turns a plugin off and on from its row, its ⋯ apart (${viewport.phone ? "phone" : "desktop"})`, async () => {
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
				const boxes = (await page.browser.evaluate(`(() => {
					const row = ${SWITCH}.closest("label").getBoundingClientRect();
					const more = ${MORE}.getBoundingClientRect();
					return { rowEnd: row.right, moreStart: more.left, moreHeight: more.height, rowHeight: row.height };
				})()`)) as { rowEnd: number; moreStart: number; moreHeight: number; rowHeight: number };
				assert.ok(boxes.rowEnd <= boxes.moreStart, `the ⋯ apart from the switch's row: ${JSON.stringify(boxes)}`);
				if (viewport.phone)
					assert.ok(boxes.rowHeight >= 48, `the row's target on a phone: ${JSON.stringify(boxes)}`);
				await page.browser.evaluate(`${MORE}.click()`);
				await page.browser.wait(`document.querySelector('[data-chrome-plugin-view="acme-polls"]') !== null`);
				await page.browser.evaluate("history.back()");
				// Back on the list: the switch still on, the ⋯ having switched nothing.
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
		`import { contribute, defineFacet, plugin } from "@earendil-works/p4/v1";
import { ServerCommands } from "@earendil-works/p4/v1/server";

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
