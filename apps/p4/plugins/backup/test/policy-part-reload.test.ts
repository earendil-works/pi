// Backup's Settings part under a lock from the Pi's own `pi.json` (`useLockedFields`) across a reload of the backup
// plugin's page facet while it shows (a copy of the plugin edited and applied): backup locked off, the owner on the
// backup thing's Settings sees the lock's line; once the edit is applied the page draws it again on the new code, with
// no error on the page or the server. Desktop. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, within } from "@earendil-works/p4/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
import { lockedOn } from "../../../test/things/kind-server.ts";
import { BackupKind } from "../contract.ts";
import { oneOf } from "./backup-world.ts";

describe("backup's lock line, across a reload of the backup page facet", { skip: BROWSER_SKIP }, () => {
	it("is drawn again on the new code once the edit is applied (desktop)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-backup-copy-"));
		const copy = join(dir, "backup");
		await cp(fileURLToPath(new URL("../", import.meta.url)), copy, {
			recursive: true,
			filter: (path) => basename(path) !== "test",
		});
		const page = await openPage(
			{ plugins: [], shipped: [copy], leaveOut: ["backup"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const { server } = page;
			const kinds = { [BackupKind.name]: { value: { enabled: false }, lock: true } };
			await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(server.host, BackupKind.name, "in force");
			const thing = await oneOf(server, BackupKind.name);
			// The backup thing's Settings face, from its row in Pi's Settings.
			await page.open(await piSettings(page));
			await press({ page }, `[data-things-list] [data-things-row="${thing}"]`);
			const shows = `document.querySelector('[data-backup-locked="pi"]') !== null`;
			await page.browser.wait(shows);
			const web = join(copy, "web.tsx");
			await writeFile(web, `${await readFile(web, "utf8")}\nexport const RELOADED = 1;\n`);
			await until(
				server.plugins,
				(marks) => marks.dirty.includes(ids.pluginPath("backup")),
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
