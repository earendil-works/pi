// A configurable model provider's Settings in a browser (`model-provider-settings.tsx`, `config-sheets.tsx`,
// `model-sheet.tsx`, `key-sheet.tsx`), at the phone's and the desktop's widths, on the real server: Anthropic kept from
// the Pi's models.json with an address and a key command, its Settings face seen by the owner. Its address shows read
// only (its rows as wide as the part's others), its key as from a command in models.json (never the command's text), no Edit as JSON; a model's sheet and the
// headers' sheet each open visible (a bottom drawer on a phone, a modal on a desktop) and Back closes each. What the
// rows decide (who sees what, the calls a change makes) is the page stand-ins' (`config-sheets.test.tsx`). Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime, thingIdFor } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, PHONE, pageWorld } from "@earendil-works/pi-roam/v1/testing";
import { press } from "../../../test/page-tools.ts";
import { builtInModelProviders } from "../contract.ts";

const Anthropic = builtInModelProviders().find(({ name }) => name === "pi.providers.anthropic")!;

/** The key command's text: never on the page. */
const COMMAND = "!cat /run/agenix/anthropic-SENTINEL";

describe("a kept model provider's Settings", { skip: BROWSER_SKIP }, () => {
	for (const viewport of [PHONE, DESKTOP]) {
		const look = viewport.phone ? "phone" : "desktop";
		it(`shows its configuration read only, and Back closes each of its sheets (${look})`, async () => {
			const w = await pageWorld({ plugins: ["test/plugins/things-probe"], as: "owner", viewport });
			try {
				await writeFile(
					join(w.page.server.dataDir, "models.json"),
					JSON.stringify({
						providers: {
							anthropic: {
								baseUrl: "https://proxy.example/anthropic",
								apiKey: COMMAND,
								headers: { "x-team": "core" },
							},
						},
					}),
				);
				const reader = (await w.page.server.host.registry(ServerRuntime, context)).value.config;
				assert.ok((await reader.check(context)).checked, "the keeper reported");
				const thing = thingIdFor(w.pi, Anthropic, "anthropic");
				await w.probe("settings-thing", { w: w.pi, t: thing });
				await press(w, "[data-providers-advanced]");
				await w.page.browser.settled("[data-providers-address]");
				await w.shows('[data-providers-config="read"] [data-providers-address="https://proxy.example/anthropic"]');
				await w.shows('[data-providers-key="config-value"]');
				// The configuration rows as wide as the part's other rows (the key's list).
				assert.equal(
					await w.page.browser.evaluate<boolean>(`(() => {
						const width = (selector) => document.querySelector(selector).closest("ul").getBoundingClientRect().width;
						return width("[data-providers-address]") === width("[data-providers-key]");
					})()`),
					true,
					"the configuration rows fill the part",
				);
				assert.match(await w.page.browser.text("[data-providers-key]"), /From a command \(models\.json\)/);
				assert.ok(await w.gone("[data-providers-json-open]"), "no Edit as JSON for a kept provider");
				assert.equal(
					await w.page.browser.evaluate<boolean>(`document.body.textContent.includes("SENTINEL")`),
					false,
					"never the command's text",
				);
				await press(w, "[data-providers-models-open]");
				for (const [open, inside] of [
					["[data-providers-model]", "[data-providers-model-sheet]"],
					["[data-providers-headers-open]", '[data-providers-header="x-team"]'],
				] as const) {
					const before = (await w.page.browser.history()).index;
					await press(w, open);
					const sheet = "[data-things-row-sheet]";
					await w.page.browser.settled(`${sheet} ${inside}`);
					assert.equal(
						await w.page.browser.evaluate<boolean>(
							`document.querySelector(${JSON.stringify(sheet)}).checkVisibility({ visibilityProperty: true, opacityProperty: true })`,
						),
						true,
						`${open}'s sheet shows`,
					);
					await w.page.browser.back();
					await w.page.browser.wait(`document.querySelector(${JSON.stringify(sheet)}) === null`);
					assert.equal((await w.page.browser.history()).index, before, `${open}'s sheet: Back closes it`);
				}
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
