// The environments plugin's page side (`web.tsx`, `contract.web.ts`) in a browser on the real store: at a phone's
// width, This device, seeded fixed in Pi by the plugin, shows in Pi's Settings (its Here rows) with its title and icon;
// its own Settings face has no Share (a machine is shared through its place: the machines' interface face) and its 🔒
// line under the head; `useMachines` answers the machines the person is let in on where they are present, by name,
// nothing where they are not. The desktop's run of This device, in a page of the component alone: `web.component.test.tsx`. Skipped
// without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BROWSER_SKIP, ids, type PageWorld, PHONE, pageWorld, SHOTS } from "@earendil-works/pi-roam/v1/testing";
import { ComputerIcon } from "@earendil-works/pi-roam/v1/web";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { THINGS_PROBE } from "../../../test/page-tools.ts";
import { ProbeBox } from "../../../test/plugins/machines-probe/contract.ts";
import { eventually } from "../../../test/until.ts";
import { ThisDevice } from "../contract.ts";

/** The machine picker's probe plugin (pageWorld's plugins are relative to `apps/roam`). */
const MACHINES_PROBE = "test/plugins/machines-probe";

/** This device's thing in `w`'s store, once the things layer made it. */
function thisDevice(w: PageWorld): Promise<string> {
	const maker = { kind: "plugin", plugin: ids.plugin("pi.environments") } as const;
	return eventually(
		() => w.store(async (store, ctx) => (await store.madeBy(maker, ThisDevice.name, ctx))[0]?.thing ?? ""),
		(thing) => thing !== "",
	);
}

describe("the environments plugin's page side", { skip: BROWSER_SKIP }, () => {
	it("This device in Pi's Settings and its own (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport: PHONE });
		try {
			const device = await thisDevice(w);
			// Pi's Settings face: its Here rows (one machine: the thing's own row).
			await w.probe("settings", { w: w.pi });
			await w.shows(`[data-things-row="${device}"]`);
			const row = await w.page.browser.evaluate(
				`(() => { const row = document.querySelector('[data-things-row="${device}"]'); ` +
					`return { name: row.querySelector('[class*="label"]').textContent, icon: row.querySelector("svg").outerHTML }; })()`,
			);
			assert.deepEqual(row, { name: "This device", icon: renderToStaticMarkup(createElement(ComputerIcon)) });
			await w.probe("settings-thing", { w: w.pi, t: device });
			await w.shows("[data-things-thing-settings]:not([data-drawing]) [data-things-fixed-line]");
			assert.ok(await w.gone("[data-things-share]"), "no Share on a machine");
			await w.page.browser.screenshot(join(SHOTS, "environments-this-device-phone.png"));
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});

	it("useMachines: the machines where the person is present, nothing where they are not", async () => {
		const w = await pageWorld({ plugins: [MACHINES_PROBE] });
		try {
			const device = await thisDevice(w);
			const elsewhere = await w.workspace("Elsewhere", w.pi);
			await w.probe("machines");
			await w.shows(`[data-machines^="["]`);
			const rows = await w.page.browser.evaluate(`document.querySelector("[data-machines]").dataset.machines`);
			assert.deepEqual(JSON.parse(String(rows)), [
				{
					machine: device,
					name: "This device",
					sortName: "this device",
					access: "use",
					agentsWork: true,
					status: "ready",
				},
			]);
			// By name (folded, the id breaking ties), whatever the ids' order: four boxes around This device.
			for (const name of ["zulu box", "Alpha box", "Ärger box", "mango box"])
				await w.thing(name, { kind: ProbeBox.name, workspace: w.pi });
			// Each made in its own commit: the list once it holds all four.
			await w.page.browser.wait(
				`document.querySelector("[data-machines]")?.dataset.machines.split('"machine"').length === 6`,
			);
			const named = await w.page.browser.evaluate(`document.querySelector("[data-machines]").dataset.machines`);
			assert.deepEqual(
				JSON.parse(String(named)).map(({ name }: { name: string }) => name),
				["Alpha box", "Ärger box", "mango box", "This device", "zulu box"],
			);
			await w.probe("machines", { w: elsewhere });
			await w.shows(`[data-machines="unavailable"]`);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
