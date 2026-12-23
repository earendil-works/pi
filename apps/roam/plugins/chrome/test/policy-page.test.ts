// The owner's Policy page (`policy-page.tsx`, the Plugins app's `-/policy`) in a browser on Pi Roam's real server, the
// Pi's own pi.json locking Pi's MCP files and naming a kind no plugin registers: This Pi's Policy row on Pi's Settings
// opens it (one push), which shows the lock in force and the entry waiting for its plugin; Back returns to Pi's
// Settings; the deep link lands on it directly. Phone and desktop. With the coding plugin left out, the deep link still
// lands on it (it is the chrome's Plugins app's piece, not the coding app's). Shown, an edit of its lock row applied (a
// copy of the plugin, the row marked), the new code draws the row with the same words. Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the updated policy page script)

import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { BROWSER_SKIP, DESKTOP, openPage, owner, PHONE } from "@earendil-works/pi-roam/v1/testing";
import { applyMarked, piSettings } from "../../../test/page-tools.ts";

/** The Policy page's address. */
const POLICY = "/-/policy?app=pi.chrome.plugins";

/** The Pi's own pi.json: Pi's MCP files locked with its project file off, and a value for a kind nobody registers. */
const PI_JSON = {
	kinds: {
		"pi.mcp.files": { value: { projectFile: false }, lock: true },
		"acme.lamps.dimmer": { value: { level: 3 } },
	},
};

/** The text of what `selector` matches, as a script expression (`""` while nothing matches). */
const text = (selector: string) => `(document.querySelector(${JSON.stringify(selector)})?.textContent ?? "")`;

describe("the owner's Policy page", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [DESKTOP, PHONE]) {
		it(`opens from This Pi, shows the lock and the waiting entry, and Back returns (${viewport.phone ? "phone" : "desktop"})`, async () => {
			const page = await openPage({ plugins: [], as: owner, viewport }, context);
			try {
				// The Pi's own config folder is its data folder in a test server.
				await writeFile(join(page.server.dataDir, "pi.json"), JSON.stringify(PI_JSON), { mode: 0o600 });
				const settings = await piSettings(page);
				await page.open(settings);
				await page.browser.wait(`document.querySelector("[data-chrome-policy-row]") !== null`);
				await page.browser.evaluate(
					`document.querySelector("[data-chrome-policy-row]").closest("a, [data-chrome-policy-row]").click()`,
				);
				await page.browser.wait(`location.pathname + location.search === ${JSON.stringify(POLICY)}`);
				await page.browser.wait(`${text('[data-chrome-policy-lock="pi.mcp.files"]')}.includes("Locked")`);
				await page.browser.wait(
					`${text('[data-chrome-policy-field="acme.lamps.dimmer/level"]')}.includes("Waiting for acme.lamps")`,
				);
				assert.match((await page.browser.evaluate<string>(text("[data-chrome-policy-status]"))) ?? "", /applied/);
				await page.browser.settled("[data-chrome-policy]");
				assert.equal(
					await page.browser.evaluate(`Array.from(document.querySelectorAll("[data-chrome-policy] *")).every(
						element => element.scrollWidth <= element.clientWidth && element.scrollHeight <= element.clientHeight
					)`),
					true,
					"the full source, lock and waiting reason fit without clipping",
				);
				await page.browser.evaluate("history.back()");
				await page.browser.wait(`location.pathname === ${JSON.stringify(settings)}`);
				// A deep link (from `pi-roam config`, an agent) lands on it directly.
				await page.open(POLICY);
				await page.browser.wait(`${text('[data-chrome-policy-lock="pi.mcp.files"]')}.includes("Locked")`);
				assert.deepEqual(page.browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}

	it("is reached by its address with the coding plugin left out (desktop)", async () => {
		const page = await openPage({ plugins: [], leaveOut: ["coding"], as: owner, viewport: DESKTOP }, context);
		try {
			await writeFile(join(page.server.dataDir, "pi.json"), JSON.stringify(PI_JSON), { mode: 0o600 });
			await page.open(POLICY);
			await page.browser.wait(`${text('[data-chrome-policy-lock="pi.mcp.files"]')}.includes("Locked")`);
			await page.browser.wait(
				`${text('[data-chrome-policy-field="acme.lamps.dimmer/level"]')}.includes("Waiting for acme.lamps")`,
			);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("draws the lock row by the new code once an edit of it is applied while it shows (desktop)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-chrome-copy-"));
		const copy = join(dir, "chrome");
		await cp(fileURLToPath(new URL("../", import.meta.url)), copy, {
			recursive: true,
			filter: (path) => basename(path) !== "test",
		});
		const page = await openPage(
			{ plugins: [], shipped: [copy], leaveOut: ["chrome"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			await writeFile(join(page.server.dataDir, "pi.json"), JSON.stringify(PI_JSON), { mode: 0o600 });
			await page.open(POLICY);
			const lock = '[data-chrome-policy-lock="pi.mcp.files"]';
			await page.browser.wait(`${text(lock)}.includes("Locked")`);
			const words = await page.browser.evaluate<string>(text(lock));
			await applyMarked(page, copy, "chrome", "policy-page.tsx", 'data={{ "data-chrome-policy-lock": entry.key }}');
			const marked = `${lock}[data-reloaded="1"]`;
			await page.browser.wait(`document.querySelector(${JSON.stringify(marked)}) !== null`);
			assert.equal(await page.browser.evaluate<string>(text(marked)), words, "the new code's lock row, same words");
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
