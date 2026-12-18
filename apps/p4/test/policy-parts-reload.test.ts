// A lock's words on a seeded kind's Settings part (`useLockedFields`: backup's switch, the Radius account's) across a
// reload of that plugin's page facet while it shows (a copy of the plugin edited and applied): the Pi's own `pi.json`
// locks the field, the owner on the thing's Settings sees the lock's line; once the edit is applied the page draws it
// again on the new code, with no error on the page or the server. Desktop. Skipped without `P4_BROWSER_TESTS=1` and
// `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, thingsStore, within } from "@earendil-works/p4/v1/testing";
import { pathTo } from "./page-tools.ts";
import { signInRadius } from "./radius-stand-in.ts";
import { lockedOn } from "./things/kind-server.ts";

/** Each plugin's seeded kind, the lock its case writes, and the line its Settings part draws for a lock from pi.json. */
const PARTS = [
	{ folder: "backup", kind: "pi.backup.backup", value: { enabled: false }, line: '[data-backup-locked="pi"]' },
	{ folder: "radius", kind: "pi.radius.account", value: { remote: false }, line: '[data-radius-locked="pi"]' },
] as const;

describe("a lock's line on a Settings part, across a reload of its plugin's page facet", { skip: BROWSER_SKIP }, () => {
	for (const part of PARTS) {
		it(`is drawn again on the new code once the edit is applied: ${part.folder} (desktop)`, async () => {
			const dir = await mkdtemp(join(tmpdir(), `p4-${part.folder}-copy-`));
			const copy = join(dir, part.folder);
			await cp(fileURLToPath(new URL(`../plugins/${part.folder}/`, import.meta.url)), copy, {
				recursive: true,
				filter: (path) => basename(path) !== "test",
			});
			const page = await openPage(
				{ plugins: [], shipped: [copy], leaveOut: [part.folder], as: owner, viewport: DESKTOP },
				context,
			);
			try {
				const { server } = page;
				if (part.folder === "radius") await signInRadius(server.host, context);
				const kinds = { [part.kind]: { value: part.value, lock: true } };
				await writeFile(join(server.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
				await lockedOn(server.host, ids.kind(part.kind), "in force");
				const one = await server.host.get(OneThing, { kind: ids.kind(part.kind) }, context);
				const thing = await until(one.thing, (id) => id !== "", within("the seeded thing", context));
				one.release();
				const { pi } = await thingsStore(server.host, context);
				await page.open(pathTo([pi, thing], "/settings"));
				const shows = `document.querySelector(${JSON.stringify(part.line)}) !== null`;
				await page.browser.wait(shows);
				const web = join(copy, "web.tsx");
				await writeFile(web, `${await readFile(web, "utf8")}\nexport const RELOADED = 1;\n`);
				await until(
					server.plugins,
					(marks) => marks.dirty.includes(ids.pluginPath(part.folder)),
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
	}
});
