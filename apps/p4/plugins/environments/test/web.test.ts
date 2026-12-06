// The environments plugin's page side (`web.tsx`, `contract.web.ts`) in a browser on the real store, at the phone's and
// the desktop's widths, light and dark: This device shows in What is here with its title and icon; its Settings view's
// Who may labels the interface's ticks, Use and Work; `useMachines` answers the machines the person is let in on
// where they are present, by name, nothing where they are not. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { sourceKey, ThisDevice } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, ids, SHOTS } from "@earendil-works/p4/v1/testing";
import { ComputerIcon } from "@earendil-works/p4/v1/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ProbeBox } from "../../../test/plugins/machines-probe/contract.ts";
import { eventually } from "../../../test/until.ts";
import { LOOKS, type PageWorld, pageWorld } from "../../things/test/page-world.ts";

/** The machine picker's probe plugin (pageWorld's plugins are relative to `apps/p4`). */
const MACHINES_PROBE = "test/plugins/machines-probe";

/** This device's thing in `w`'s store, once the things layer made it. */
function thisDevice(w: PageWorld): Promise<string> {
	const maker = sourceKey({ kind: "plugin", plugin: ids.plugin("@earendil-works/p4-environments") });
	return eventually(
		() =>
			w.store(
				async (store, ctx) =>
					(await store.things.ofMaker.page({ sourceKey: maker, kind: ThisDevice.name }, 1, ctx)).items[0]?.thing ??
					"",
			),
		(thing) => thing !== "",
	);
}

describe("the environments plugin's page side", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}, ${colorScheme}`;
		it(`This device in What is here and its Settings (${look})`, async () => {
			const w = await pageWorld({ role: "owner", viewport, colorScheme });
			try {
				const device = await thisDevice(w);
				await w.probe("what");
				await w.shows(`[data-things-row="${device}"]`);
				const row = await w.page.browser.evaluate(
					`(() => { const row = document.querySelector('[data-things-row="${device}"]'); ` +
						`return { name: row.querySelector("[data-things-open]").textContent, icon: row.querySelector("svg").outerHTML }; })()`,
				);
				assert.deepEqual(row, { name: "This device", icon: renderToStaticMarkup(createElement(ComputerIcon)) });
				await w.probe("settings-thing", { w: w.pi, t: device });
				await w.shows("[data-things-settings]");
				if (viewport.phone) await w.page.browser.click(`[data-things-section-toggle="who-may"]`);
				await w.shows("[data-things-who-may]");
				const text = await w.page.browser.evaluate(`document.querySelector("[data-things-who-may]").textContent`);
				assert.ok(String(text).includes("Use") && String(text).includes("Work here"), String(text));
				await w.page.browser.screenshot(join(SHOTS, `environments-this-device-${look.replace(", ", "-")}.png`));
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("useMachines: the machines where the person is present, nothing where they are not", async () => {
		const w = await pageWorld({ plugins: [MACHINES_PROBE] });
		try {
			const device = await thisDevice(w);
			const elsewhere = await w.workspace("Elsewhere", w.pi);
			await w.probe("machines");
			await w.shows(`[data-machines^="["]`);
			const rows = await w.page.browser.evaluate(`document.querySelector("[data-machines]").dataset.machines`);
			assert.deepEqual(JSON.parse(String(rows)), [
				{ machine: device, name: "This device", usable: true, agentsWork: true },
			]);
			// By name (`compareNames`: folded, the id breaking ties), whatever the ids' order: four boxes around This device.
			for (const name of ["zulu box", "Alpha box", "Ärger box", "mango box"])
				await w.thing(name, { kind: ProbeBox.name, workspace: w.pi });
			await w.shows(`[data-machines*="zulu box"]`);
			const named = await w.page.browser.evaluate(`document.querySelector("[data-machines]").dataset.machines`);
			assert.deepEqual(
				JSON.parse(String(named)).map(({ name }: { name: string }) => name),
				["Alpha box", "Ärger box", "mango box", "This device", "zulu box"],
			);
			await w.probe("machines", { w: elsewhere });
			await w.shows(`[data-machines="none"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
