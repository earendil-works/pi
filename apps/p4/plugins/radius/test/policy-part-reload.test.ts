// The Radius account's Settings part under a lock from the Pi's own `pi.json` (`useLockedFields`) across a reload of
// the Radius plugin's page facet while it shows (a copy of the plugin edited and applied; the Pi signed in to a
// stand-in Radius): remote access locked off, the owner on the account's Settings sees the lock's line; once the edit is
// applied the page draws it again on the new code, with no error on the page or the server. Desktop. Skipped without
// `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, within } from "@earendil-works/p4/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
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
	it("is drawn again on the new code once the edit is applied (desktop)", async () => {
		radius.oauth.approveAtOnce = true;
		const dir = await mkdtemp(join(tmpdir(), "p4-radius-copy-"));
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
			const shows = `document.querySelector('[data-radius-locked="pi"]') !== null`;
			await page.browser.wait(shows);
			const web = join(copy, "web.tsx");
			await writeFile(web, `${await readFile(web, "utf8")}\nexport const RELOADED = 1;\n`);
			await until(
				server.plugins,
				(marks) => marks.dirty.includes(ids.pluginPath("radius")),
				within("the copy marked changed", context),
			);
			const applied = await server.apply(context);
			assert.equal(applied.stopped, undefined, "the apply went through");
			await page.browser.wait(shows);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
