// A phone's search limit in the real Settings part: no second sheet, a checked default and a stored pick.
import assert from "node:assert/strict";
import { it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, PHONE, pageWorld, within } from "@earendil-works/pi-roam/v1/testing";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { ContextToolsKind } from "../contract.ts";

it(
	"picks the default search limit without opening a sheet and keeps it on reload (phone)",
	{ skip: BROWSER_SKIP },
	async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: PHONE });
		try {
			const one = await w.page.server.host.get(OneThing, { kind: ContextToolsKind.name }, context);
			const tools = await until(one.thing, (id) => id !== "", within("the seeded context tools", context));
			await w.role(w.party, "editor", { workspace: w.pi });
			await w.probe("settings-thing", { w: w.pi, t: tools });
			const { browser } = w.page;
			const limit = '[data-context-search-limit] [role="combobox"]';
			await browser.click(limit);
			await browser.settled('[data-open] [data-pick-option="10"][aria-selected="true"]');
			assert.equal(await browser.evaluate('document.querySelector("[data-pick-sheet]") === null'), true);
			await browser.click('[data-open] [data-pick-option="20"]');
			await browser.wait(
				`document.querySelector('${limit}').textContent === "20 results" && document.activeElement?.matches('${limit}')`,
			);
			await browser.reload();
			await browser.settled(limit);
			assert.equal(await browser.text(limit), "20 results");
			assert.deepEqual(browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	},
);
