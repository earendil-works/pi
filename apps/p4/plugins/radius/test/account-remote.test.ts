// The Radius thing's remote access in Settings → Radius (`account-remote.tsx`) in a browser on the real server, signed
// in to a fake relay (`fake-relay.ts`), at the phone's and the desktop's widths, light and dark: the owner turns
// "Remote access" on, its status shows online with the Pi's page at Radius as a link, and off again; refused by Radius
// (403), it shows offline, trying again, and why. An Admin who is no owner reads the switch and the status, and may not
// turn it. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, type ThingId, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, type PageWorld, pageWorld, SHOTS, within } from "@earendil-works/p4/v1/testing";
import { LOOKS, THINGS_PROBE } from "../../../test/page-tools.ts";
import { ORGANIZATION, signInRadius } from "../../../test/radius-stand-in.ts";
import { BY } from "../../../test/things/kind-server.ts";
import { RadiusAccount } from "../contract.ts";
import { type FakeRelay, SHELL, startRelay } from "./fake-relay.ts";

let relay: FakeRelay;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	relay = await startRelay();
	process.env.P4_RADIUS_GATEWAY = relay.gateway;
	process.env.P4_RADIUS_SHELL = SHELL;
});

after(async () => {
	await relay?.close();
	delete process.env.P4_RADIUS_GATEWAY;
	delete process.env.P4_RADIUS_SHELL;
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
	for (const { viewport, colorScheme } of LOOKS) {
		const look = `${viewport.phone ? "phone" : "desktop"}-${colorScheme}`;
		it(`the owner turns remote access on, sees it online, and turns it off (${look})`, async () => {
			relay.refusing = undefined;
			const w = await pageWorld({ plugins: [THINGS_PROBE], as: "owner", viewport, colorScheme });
			try {
				await signInRadius(w.page.server.host, context);
				await w.probe("settings-thing", { w: w.pi, t: await account(w) });
				await w.shows('[data-radius-remote-status="off"]');
				assert.equal(await checked(w), false, "off at first");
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
				await w.page.browser.screenshot(join(SHOTS, `radius-remote-${look}.png`));
				await w.page.browser.click("[data-radius-remote]");
				await w.shows('[data-radius-remote-status="off"]');
				assert.equal(await w.gone("[data-radius-remote-url]"), true);
				assert.deepEqual(w.page.browser.errors, []);
				assert.deepEqual(w.page.server.errors, []);
			} finally {
				await w.close();
			}
		});
	}

	it("shows why Radius refused this Pi while it is offline, trying again", async () => {
		relay.refusing = { status: 403 };
		const w = await pageWorld({
			plugins: [THINGS_PROBE],
			as: "owner",
			viewport: LOOKS[0]!.viewport,
			colorScheme: "light",
		});
		try {
			await signInRadius(w.page.server.host, context);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.page.browser.click("[data-radius-remote]");
			await w.shows('[data-radius-remote-status="offline"]');
			await w.shows('[data-radius-problem="remoteNotEnabled"]');
			await w.page.browser.settled("[data-radius-remote]");
			await w.page.browser.screenshot(join(SHOTS, "radius-remote-offline.png"));
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			relay.refusing = undefined;
			await w.close();
		}
	});

	it("shows an Admin who is no owner the switch and the status, and lets them not turn it", async () => {
		const w = await pageWorld({ plugins: [THINGS_PROBE], viewport: LOOKS[0]!.viewport, colorScheme: "light" });
		try {
			await w.store((store, ctx) =>
				store.setRole({ workspace: w.pi, party: w.party, role: "admin", source: BY, by: BY }, ctx),
			);
			await signInRadius(w.page.server.host, context);
			await w.probe("settings-thing", { w: w.pi, t: await account(w) });
			await w.shows('[data-radius-remote-status="off"]');
			assert.equal(
				await w.page.browser.evaluate(
					`document.querySelector("[data-radius-remote]")?.hasAttribute("data-disabled")`,
				),
				true,
				"the switch read only",
			);
			assert.deepEqual(w.page.browser.errors, []);
		} finally {
			await w.close();
		}
	});
});
