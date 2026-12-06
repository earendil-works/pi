// The owner's Plugins tab (plugins-tab.tsx) on p4's real `@earendil-works/p4-control.plugins`: the Plugins node and tab
// for the owner only; the top bar's Plugins chip opens the tab (a history step, Back returns); each plugin's state,
// Apply, and a failed build's lines with the chip's "Apply failed" above every tab; anyone else gets "Not available"
// and never holds the object.

import assert from "node:assert/strict";
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP } from "@earendil-works/p4/v1/testing";
import { recordFrames, sentHolds } from "../../things/test/page-world.ts";
import { adminPage, at, gone, press, shows } from "./admin-page.ts";

/** A web facet that builds. */
const WEB_OK = 'import { defineFacet } from "@earendil-works/p4/v1";\nexport default defineFacet(() => {});\n';

/** The probe plugin's state as the tab words it. */
const PROBE_STATE = `document.querySelector("[data-admin-plugin='probe']")?.innerText ?? ""`;

describe("the Plugins tab", { skip: BROWSER_SKIP }, () => {
	it("opens from the chip for the owner: states, Apply, a failed build's lines, Back returning (desktop)", async () => {
		await adminPage(
			"anna",
			{ viewport: DESKTOP },
			async (page, world) => {
				await page.open(`/w/${world.pi}/${world.family}?app=@earendil-works/p4-admin.app`);
				await shows(page, "[data-admin-plugins-node]");
				await mkdir(page.server.userRoot, { recursive: true });
				await writeFile(join(page.server.userRoot, "probe.web.tsx"), WEB_OK);
				await page.server.apply(context);
				await writeFile(join(page.server.userRoot, "probe.web.tsx"), `${WEB_OK}// edited\n`);
				await press(page, "[data-plugins-link]");
				await at(page, "/-/plugins?app=@earendil-works/p4-admin.app");
				await page.browser.wait(`${PROBE_STATE}.includes("changed")`);
				await press(page, "[data-admin-apply]");
				await page.browser.wait(`${PROBE_STATE}.includes("loaded")`);
				await shows(page, "[data-admin-last-apply]");
				await writeFile(join(page.server.userRoot, "probe.web.tsx"), "export const broken = ;\n");
				await page.browser.wait(`${PROBE_STATE}.includes("changed")`);
				await press(page, "[data-admin-apply]");
				await page.browser.wait(`${PROBE_STATE}.includes("failed")`);
				await shows(page, "[data-admin-failing]");
				// The error above every tab for the owner: the top bar's chip (Opus, ERNDL-1274 round 1, should 6).
				await page.browser.wait(`document.querySelector("[data-plugins-chip]")?.textContent === "Apply failed"`);
				assert.match(
					await page.browser.evaluate<string>(`document.querySelector("[data-admin-failing]").innerText`),
					/probe/,
				);
				await page.browser.back();
				await at(
					page,
					`/w/${world.pi}/${world.family}/-/w.${world.family}~settings?app=@earendil-works/p4-admin.app`,
				);
			},
			"plugins-owner-desktop",
		);
	});

	it("is no one's but an owner's: no node, Not available, @earendil-works/p4-control.plugins never held (desktop)", async () => {
		await adminPage("leo", { viewport: DESKTOP }, async (page, world) => {
			await recordFrames(page);
			await page.open("/-/plugins?app=@earendil-works/p4-admin.app");
			await shows(page, "[data-admin-not-available]");
			await shows(page, `[data-admin-node='${world.family}']`);
			assert.ok(await gone(page, "[data-admin-plugins-node]"));
			assert.ok(
				!(await sentHolds(page)).some(({ contract }) => contract === "@earendil-works/p4-control.plugins"),
				"a non-owner never holds @earendil-works/p4-control.plugins",
			);
		});
	});
});
