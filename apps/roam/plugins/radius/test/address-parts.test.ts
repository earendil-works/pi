// The Radius plugin's offer of remote access in "Sign in another device" (`address-parts.tsx`) on the real server,
// signed in through a fake relay as its gateway (`fake-relay.ts`): the owner's Turn on remote access in the person's
// own modal route turns it on in place, the relay connects, and the section then gives the Pi's page in Radius to
// open on the other device, at both widths. Who gets what, and every state's part: the component tests'
// (`address-parts.component.test.tsx`).

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import {
	BROWSER_SKIP,
	DESKTOP,
	owner as machineOwner,
	openPage,
	PHONE,
	SHOTS,
} from "@earendil-works/pi-roam/v1/testing";
import { meOver } from "../../../test/page-tools.ts";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { type FakeRelay, SHELL, startRelay } from "./fake-relay.ts";

let relay: FakeRelay;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	relay = await startRelay();
	process.env.PI_ROAM_RADIUS_GATEWAY = relay.gateway;
	process.env.PI_ROAM_RADIUS_SHELL = SHELL;
});

after(async () => {
	await relay?.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
	delete process.env.PI_ROAM_RADIUS_SHELL;
});

/** Whether `selector` is drawn and seen, as a page script. */
const seen = (selector: string) =>
	`document.querySelector(${JSON.stringify(selector)})?.checkVisibility({ visibilityProperty: true, opacityProperty: true }) === true`;

describe("Sign in another device with remote access off", { skip: BROWSER_SKIP }, () => {
	for (const [width, viewport] of [
		["desktop", DESKTOP],
		["phone", PHONE],
	] as const) {
		it(`turns remote access on in place, then gives the Pi's page in Radius (${width})`, async () => {
			const page = await openPage(
				{
					plugins: [],
					viewport,
					as: async (server, ctx) =>
						({ kind: "person", person: (await machineOwner(server, ctx)).person, name: "Anna" }) as const,
				},
				context,
			);
			try {
				const { browser } = page;
				await signInRadius(page.server.host, context);
				await page.open(meOver("/", "another-device"));
				await browser.wait(seen("[data-device-link] [data-radius-remote-on]"));
				await browser.settled("[data-device-link] [data-radius-remote-on]");
				await browser.screenshot(join(SHOTS, `radius-device-offer-${width}.png`));
				await browser.click("[data-device-link] [data-radius-remote-on]");
				await browser.wait(seen("[data-device-link] [data-radius-device-address]"));
				const url = await browser.evaluate<string>(
					`document.querySelector("[data-radius-device-address] input").value`,
				);
				assert.ok(url.startsWith(SHELL), url);
				await browser.settled("[data-radius-device-address]");
				await browser.screenshot(join(SHOTS, `radius-device-online-${width}.png`));
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(page.server.errors, []);
			} finally {
				await page.close(context);
			}
		});
	}
});
