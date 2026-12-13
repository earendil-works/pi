// A Radius machine's Settings part (`machine-settings.tsx`) in a browser on the real server, connected to a stand-in
// Radius through the real plugin, its machine made by the sync, at the phone's and the desktop's widths, light and
// dark: the owner sees the status line under the name, the machine (its Radius id and its state at Radius) and removes it from Radius
// after confirming in the one confirm (the sync on, its thing goes too); Anna as a Participant (Use only) sees the
// status line and no part; seen from a place below Pi (read only from above), the owner sees the machine and its state at
// Radius, never Remove from Radius. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, type PageWorld, pageWorld, SHOTS } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { eventually } from "../../../test/until.ts";
import type { RadiusMachineId } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";
import { machinesIn, syncNow } from "./radius-world.ts";

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startRadius();
	process.env.P4_RADIUS_GATEWAY = radius.gateway;
});

after(async () => {
	await radius?.close();
	delete process.env.P4_RADIUS_GATEWAY;
});

/** Whether `selector`'s element is drawn and visible on `w`'s page. */
function visible(w: PageWorld, selector: string): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`,
	);
}

/** Connects `w`'s Pi and syncs: the Radius machine of Radius server `server`, living in Pi. */
async function synced(w: PageWorld, server: string): Promise<RadiusMachineId> {
	await signInRadius(w.page.server.host, context);
	await syncNow(w.page.server.host);
	const found = (await machinesIn(w.page.server.host, w.pi)).find((one) => one.server === server);
	if (found === undefined) throw new Error(`test: no Radius machine of ${server} in Pi`);
	return found.thing;
}

describe("a Radius machine's Settings", { skip: BROWSER_SKIP }, () => {
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`shows the owner the machine and removes it from Radius once confirmed (${look})`, async () => {
			const server = radius.add(`Laptop ${look}`);
			const w = await pageWorld({ plugins: [THINGS_PROBE], viewport, colorScheme, as: "owner" });
			try {
				const box = await synced(w, server);
				await w.probe("settings-thing", { w: w.pi, t: box });
				await w.shows(`[data-radius-settings] [data-radius-at="online"]`);
				assert.ok(await visible(w, "[data-radius-machine-status]"), "the status line");
				assert.equal(
					await w.page.browser.evaluate(`document.querySelector("[data-radius-server]").textContent`),
					server,
				);
				await w.page.browser.screenshot(join(SHOTS, `radius-machine-settings-${look}.png`));
				await w.page.browser.click("[data-radius-remove]");
				await w.shows("[data-radius-remove-confirm] [data-things-confirm-go]");
				await w.page.browser.click("[data-radius-remove-confirm] [data-things-confirm-go]");
				await eventually(
					async () => (await machinesIn(w.page.server.host, w.pi)).map((one) => one.thing),
					(things) => !things.includes(box),
				);
				assert.equal(
					radius.machines.some((machine) => machine.serverId === server),
					false,
					"Radius forgot it",
				);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows the owner the machine read only from a place below Pi, with no Remove from Radius", async () => {
		const server = radius.add("Below");
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[2]!, as: "owner" });
		try {
			const box = await synced(w, server);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-things-thing-settings='above']");
			await w.shows(`[data-radius-settings] [data-radius-at="online"]`);
			assert.equal(await w.page.browser.text("[data-radius-server]"), server);
			assert.ok(await w.gone("[data-radius-remove]"), "no Remove from Radius");
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});

	it("shows Anna as a Participant, with Use only, the status line and no part", async () => {
		const server = radius.add("Shared");
		const w = await pageWorld({ plugins: [THINGS_PROBE], ...LOOKS[0]!, as: "participant" });
		try {
			const box = await synced(w, server);
			await w.probe("settings-thing", { t: box });
			await w.shows("[data-things-settings]");
			await w.shows("[data-radius-machine-status]");
			assert.ok(await w.gone("[data-radius-settings]"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
