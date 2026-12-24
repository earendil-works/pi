// The Radius account's Settings part under a lock from the Pi's own `pi.json` (`useLockedFields`) across a reload of
// the Radius plugin's page facet while it shows (a copy of the plugin edited and applied; the Pi signed in to a
// stand-in Radius): remote access locked off, the owner on the account's Settings sees the lock's line; an edit of the
// line's component applied (its element marked), the new code draws it with the same words, with no error on the page
// or the server. Desktop. Skipped without `PI_ROAM_BROWSER_TESTS=1` and `CHROMIUM_BIN`.
// roam-test: service worker (the updated Radius settings script)

import assert from "node:assert/strict";
import { cp, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { OneThing } from "@earendil-works/pi-roam/v1/server";
import { BROWSER_SKIP, DESKTOP, openPage, owner, within } from "@earendil-works/pi-roam/v1/testing";
import { applyMarked, piSettings, press } from "../../../test/page-tools.ts";
import { signInRadius } from "../../../test/radius-stand-in.ts";
import { lockedOn } from "../../../test/things/kind-server.ts";
import { RadiusAccount } from "../contract.ts";
import { type StandInRadius, startRadius } from "./radius.ts";

let radius: StandInRadius;

before(async () => {
	if (BROWSER_SKIP !== false) return;
	radius = await startRadius();
	process.env.PI_ROAM_RADIUS_GATEWAY = radius.gateway;
});

after(async () => {
	await radius?.close();
	delete process.env.PI_ROAM_RADIUS_GATEWAY;
});

describe("the Radius account's lock line, across a reload of the Radius page facet", { skip: BROWSER_SKIP }, () => {
	it("is drawn by the new code once an edit of its component is applied (desktop)", async () => {
		radius.oauth.approveAtOnce = true;
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-radius-copy-"));
		const copy = join(dir, "radius");
		await cp(fileURLToPath(new URL("../", import.meta.url)), copy, {
			recursive: true,
			filter: (path) => basename(path) !== "test",
		});
		const page = await openPage(
			{ plugins: [], shipped: [copy], leaveOut: ["radius"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const { server } = page;
			await signInRadius(server.host, context);
			const kinds = { [RadiusAccount.name]: { value: { remote: false }, lock: true } };
			await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(server.host, RadiusAccount.name, "in force");
			const one = await server.host.get(OneThing, { kind: RadiusAccount.name }, context);
			const thing = await until(one.thing, (id) => id !== "", within("the Radius account", context));
			one.release();
			// The account's Settings face, from its row in Pi's Settings.
			await page.open(await piSettings(page));
			await press({ page }, `[data-things-list] [data-things-row="${thing}"]`);
			const line = `document.querySelector('[data-radius-locked="pi"]')`;
			await page.browser.wait(`${line} !== null`);
			const words = await page.browser.evaluate<string>(`${line}.textContent`);
			await applyMarked(page, copy, "radius", "account-settings.tsx", 'data={{ "data-radius-locked": locks.by }}');
			const marked = `document.querySelector('[data-radius-locked="pi"][data-reloaded="1"]')`;
			await page.browser.wait(`${marked} !== null`);
			assert.equal(
				await page.browser.evaluate<string>(`${marked}.textContent`),
				words,
				"the new code's line, same words",
			);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
