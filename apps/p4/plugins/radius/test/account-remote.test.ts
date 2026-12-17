// The Radius thing's remote access in Settings → Radius (`account-remote.tsx`) in a browser on the real server, signed
// in to a fake relay (`fake-relay.ts`), on a phone (one column, desktop and phone alike): the owner names the Pi at
// Radius and turns "Remote access" on, the connect carrying the name; its status shows online with the Pi's page at
// Radius as a link, and off again. Refused by Radius, and an
// Admin who is no owner, are page stand-ins' (`account-remote.stand-ins.test.tsx`, ERNDL-1768). Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, type PageWorld, pageWorld, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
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
async function account(w: PageWorld): Promise<ThingId> {
	const ref = await w.page.server.host.get(OneThing, { kind: RadiusAccount.name }, context);
	return until(ref.thing, (id) => id !== "", within("the Radius thing", context));
}

/** Whether the switch is drawn checked. */
function checked(w: PageWorld): Promise<boolean> {
	return w.page.browser.evaluate(
		`document.querySelector("[data-radius-remote]")?.getAttribute("aria-checked") === "true"`,
	);
}

describe("the Radius thing's remote access", { skip: BROWSER_SKIP }, () => {
	it("the owner names the Pi, turns remote access on, sees it online, and turns it off (phone)", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", ...LOOKS[2]! });
		try {
			await signInRadius(w.page.server.host, context);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows('[data-radius-remote-status="off"]');
			assert.equal(await checked(w), false, "off at first");
			await w.page.browser.type("input[data-radius-remote-name]", "Desk");
			await w.page.browser.enter();
			// Stored: the field shows the stored name, with no Save.
			await w.page.browser.wait(
				`document.querySelector("input[data-radius-remote-name]")?.value === "Desk" && document.querySelector("[data-radius-remote-name-save]") === null`,
			);
			const attempts = relay.attempts.length;
			await w.page.browser.click("[data-radius-remote]");
			await w.shows('[data-radius-remote-status="online"]');
			await w.page.browser.wait(
				`document.querySelector("[data-radius-remote]")?.getAttribute("aria-checked") === "true"`,
			);
			await w.page.browser.settled("[data-radius-remote]");
			const href = await w.page.browser.evaluate(
				`document.querySelector("[data-radius-remote-url]")?.getAttribute("href")`,
			);
			assert.match(String(href), new RegExp(`^${SHELL}/pi/${ORGANIZATION}/[0-9a-f-]{36}$`));
			assert.equal((await relay.attempt(attempts)).url.searchParams.get("name"), "Desk", "the connect names the Pi");
			await w.page.browser.screenshot(join(SHOTS, "radius-remote-phone-light.png"));
			await w.page.browser.click("[data-radius-remote]");
			await w.shows('[data-radius-remote-status="off"]');
			assert.equal(await w.gone("[data-radius-remote-url]"), true);
			assert.deepEqual(w.page.browser.errors, []);
			assert.deepEqual(w.page.server.errors, []);
		} finally {
			await w.close();
		}
	});
});
