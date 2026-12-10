// A workspace's Settings face groups its rows (`workspace-settings.tsx`, target §20 "Workspace Settings") in a
// browser, at both widths: kinds implementing an interface with a heading are one group under it (the add sheet's
// rule), "Machines N" for This device and boxes of a test machine kind at Pi, opening the list of all of them (each with
// its kind), a pick opening the thing's sheet; a single one below shows itself, under Here and under From <place>.
// Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { BROWSER_SKIP, SHOTS, type Viewport } from "@earendil-works/p4/v1/testing";
import { EditBox } from "../../../test/plugins/box-machine/contract.ts";
import { pageWorld } from "./page-world.ts";
import { press } from "./share-page.ts";

/** The widths the face is checked at: a phone and a desktop. */
const PHONE: Viewport = { width: 400, height: 860, phone: true };
const DESKTOP: Viewport = { width: 1300, height: 900, phone: false };

/** The machines' group row. */
const MACHINES = `[data-things-interface-group="${MachineV1.name}"]`;

for (const [form, viewport] of [
	["desktop", DESKTOP],
	["phone", PHONE],
] as const) {
	describe(`a workspace's Settings groups by interface (${form})`, { skip: BROWSER_SKIP }, () => {
		it("shows This device and two boxes as Machines 3, listing all three; one box below shows itself", async () => {
			const w = await pageWorld({
				as: "owner",
				viewport,
				plugins: ["test/plugins/things-probe", "test/plugins/box-machine"],
			});
			try {
				for (const name of ["Box A", "Box B"]) await w.thing(name, { kind: EditBox.name, workspace: w.pi });
				const lone = await w.thing("Team box", { kind: EditBox.name });
				await w.probe("settings", { w: w.pi });
				await w.shows(`[data-things-here] ${MACHINES}`);
				assert.equal(
					await w.page.browser.evaluate<string>(`document.querySelector(${JSON.stringify(MACHINES)}).innerText`),
					"Machines\n3",
					"one group for the interface: its heading as is, the count as the row's value",
				);
				assert.ok(await w.gone(`[data-things-kind-group="${EditBox.name}"]`), "no group of the kind of its own");
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-${viewport.width}.png`);
				await press(w, MACHINES);
				await w.shows(`[data-things-kind-list="${MachineV1.name}"] [data-things-kind-item]`);
				assert.equal(
					await w.page.browser.evaluate<number>(`document.querySelectorAll("[data-things-kind-item]").length`),
					3,
					"the list holds every machine",
				);
				// Each row once: This device's kind is "This device", its name too, so no kind at its end.
				const items = await w.page.browser.evaluate<string[]>(
					`[...document.querySelectorAll("[data-things-kind-item]")].map((e) => e.innerText.replace(/\\s+/g, " ").trim())`,
				);
				assert.ok(
					items.includes("This device"),
					`a name that is its kind's title shows once: ${JSON.stringify(items)}`,
				);
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-list-${viewport.width}.png`);
				// Team: its own box shows itself; Pi's three come down as one group.
				await w.probe("settings", { w: w.team });
				await w.shows(`[data-things-here] [data-things-row="${lone}"]`);
				await w.shows(`[data-things-from="${w.pi}"] ${MACHINES}`);
				await w.page.browser.screenshot(`${SHOTS}/settings-machines-team-${viewport.width}.png`);
				assert.deepEqual(w.page.browser.errors, []);
			} finally {
				await w.close();
			}
		});
	});
}
