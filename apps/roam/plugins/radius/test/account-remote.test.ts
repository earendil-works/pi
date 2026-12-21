// The Radius thing's remote access in Settings → Radius (`account-remote.tsx`) in a browser on the real server, signed
// in to a fake relay (`fake-relay.ts`), in Global Settings on desktop and phone: the owner names the Pi at
// Radius and turns "Remote access" on, the connect carrying the name; its status shows online with the Pi's page at
// Radius as a link, and off again. Refused by Radius, and an
// Admin who is no owner, are page stand-ins' (`account-remote.stand-ins.test.tsx`, ERNDL-1768). Skipped without
// `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, SHOTS, within } from "@earendil-works/pi-roam/v1/testing";
import { type CodingWorld, codingWorld } from "../../../test/coding-world.ts";
import { at, LOOKS, pathTo } from "../../../test/page-tools.ts";
import { ORGANIZATION, signInRadius } from "../../../test/radius-stand-in.ts";
import { RadiusAccount } from "../contract.ts";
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

/** The Radius thing in `w`'s Pi, once made. */
async function account(w: CodingWorld): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind: RadiusAccount.name }, context);
	return until(ref.thing, (id) => id !== "", within("the Radius thing", context));
}

/** Whether the switch is drawn checked. */
function checked(w: CodingWorld): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector("[data-radius-remote]")?.getAttribute("aria-checked") === "true"`,
	);
}

describe("the Radius thing's remote access", { skip: BROWSER_SKIP }, () => {
	for (const look of [LOOKS[0]!, LOOKS[2]!]) {
		const form = look.viewport.phone ? "phone" : "desktop";
		it(`the owner names the Pi, turns remote access on, sees it online, and turns it off (${form})`, async () => {
			const w = await codingWorld(look.viewport, look.colorScheme);
			try {
				const { browser, server } = w.page;
				await signInRadius(server.host, context);
				await w.page.open(pathTo([w.pi], "/-/~settings?app=pi.coding.app"));
				const thing = await account(w);
				await browser.click(`[data-things-row="${thing}"]`);
				await browser.wait(`document.querySelector('[data-radius-remote-status="off"]') !== null`);
				assert.equal(await checked(w), false, "off at first");
				await browser.settled("[data-radius-sign-out]");
				await browser.screenshot(join(SHOTS, `radius-account-${form}-light.png`));
				await browser.evaluate(
					'document.querySelector("[data-radius-remote-name]").scrollIntoView({ block: "center" })',
				);
				await browser.type("input[data-radius-remote-name]", "Desk");
				await browser.settled("[data-radius-remote-name-save]");
				assert.ok(
					(await browser.box("input[data-radius-remote-name]")).width >= 120,
					"room for the name beside Save",
				);
				await browser.screenshot(join(SHOTS, `radius-draft-${form}-light.png`));
				await browser.enter();
				// The stored name and its disabled Save.
				await browser.wait(
					`document.querySelector("input[data-radius-remote-name]")?.value === "Desk" && document.querySelector("[data-radius-remote-name-save]")?.disabled === true`,
				);
				const attempts = relay.attempts.length;
				await browser.click("[data-radius-remote]");
				await browser.wait(`document.querySelector('[data-radius-remote-status="online"]') !== null`);
				await browser.wait(
					`document.querySelector("[data-radius-remote]")?.getAttribute("aria-checked") === "true"`,
				);
				await browser.settled("[data-radius-remote]");
				const href = await browser.evaluate(
					`document.querySelector("[data-radius-remote-url]")?.getAttribute("href")`,
				);
				assert.match(String(href), new RegExp(`^${SHELL}/pi/${ORGANIZATION}/[0-9a-f-]{36}$`));
				assert.equal(
					(await relay.attempt(attempts)).url.searchParams.get("name"),
					"Desk",
					"the connect names the Pi",
				);
				await browser.screenshot(join(SHOTS, `radius-remote-${form}-light.png`));
				await browser.click("[data-radius-remote]");
				await browser.wait(`document.querySelector('[data-radius-remote-status="off"]') !== null`);
				assert.equal(await browser.evaluate(`document.querySelector("[data-radius-remote-url]") === null`), true);
				// A link, not a second copy of the management UI. Back restores this account.
				await browser.click("[data-radius-open-ports]");
				await browser.wait(`document.querySelector('[data-ports-settings="place"]') !== null`);
				await browser.back();
				await at(w.page, pathTo([w.pi], `/t/${thing}/-/~settings?app=pi.coding.app`));
				await browser.wait(`document.querySelector("input[data-radius-remote-name]")?.value === "Desk"`);
				assert.deepEqual(browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}
});
