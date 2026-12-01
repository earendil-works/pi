// The owner's Plugins chip (`plugins-chip.tsx`) in a browser, on p4's real `control.plugins`: a loaded plugin of the
// user root edited shows "1 plugin changed" to the owner, an apply that builds it clears the chip, a failed build shows
// "Apply failed"; a person who isn't an owner sees no chip. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, openPage } from "@earendil-works/p4/v1/testing";
import { ThingsStore } from "../../things/contract.server.ts";

/** A web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

const CHIP = `document.querySelector("[data-plugins-chip]")`;

/** The lists' fixtures: the switcher's roots list is served (the World serves it in a Pi). */
const FIXTURES = "test/plugins/things-fixtures";

describe("the Plugins chip", { skip: BROWSER_SKIP }, () => {
	it("shows the owner what changed and what failed, and goes once applied", async () => {
		const page = await openPage(
			{
				plugins: [FIXTURES],
				as: async (server, ctx) => {
					const owner = await server.host.root(
						async (rctx) => (await rctx.get(ThingsStore, {})).machineOwner({}, rctx),
						ctx,
					);
					return { kind: "person", id: owner.person, name: owner.name };
				},
				viewport: DESKTOP,
			},
			context,
		);
		try {
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			assert.equal(await page.browser.evaluate(`${CHIP} === null`), true);
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
			// A new plugin is a change of the set, which the next apply loads: no plugin changed yet.
			await page.server.apply(context);
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP} === null`);
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
			await page.browser.wait(`${CHIP}?.textContent === "1 plugin changed"`);
			await page.server.apply(context);
			await page.browser.wait(`${CHIP}?.textContent === "Apply failed"`);
			assert.equal(await page.browser.evaluate(`${CHIP}.getAttribute("role")`), "status");
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
		}
	});

	it("is not shown to a person who isn't an owner", async () => {
		const page = await openPage(
			{ plugins: [FIXTURES], as: { kind: "person", id: "kim", name: "kim" }, viewport: DESKTOP },
			context,
		);
		try {
			await mkdir(page.server.userRoot, { recursive: true });
			await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
			await page.open("/");
			await page.browser.wait(`document.querySelector("[data-account-menu]") !== null`);
			await page.browser.wait(`document.querySelector("[data-note='nothingToShow']") !== null`);
			assert.equal(await page.browser.evaluate(`${CHIP} === null`), true);
			assert.deepEqual(page.browser.errors, []);
		} finally {
			await page.close(context);
		}
	});
});
