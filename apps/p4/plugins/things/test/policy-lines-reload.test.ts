// The Settings face's 🔒 line of a lock from the Pi's own `pi.json` (`file-policy-lines.tsx`) across a reload of the
// things plugin's page facet while it shows (a copy of the plugin edited and applied): Pi's coding tools locked, the
// owner on their Settings sees the line; once the edit is applied the page draws it again on the new code, with no
// error on the page or the server. Desktop. Skipped without `P4_BROWSER_TESTS=1` and `CHROMIUM_BIN`.

import assert from "node:assert/strict";
import { cp, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/p4/v1";
import { OneThing } from "@earendil-works/p4/v1/server";
import { BROWSER_SKIP, DESKTOP, ids, openPage, owner, within } from "@earendil-works/p4/v1/testing";
import { piSettings, press } from "../../../test/page-tools.ts";
import { lockedOn } from "../../../test/things/kind-server.ts";

/** The things plugin's folder: copied for the case, which edits the copy. */
const THINGS = fileURLToPath(new URL("../", import.meta.url));

/** The coding tools kind's name (the tools plugin's contract is no import of the things plugin's tests). */
const CODING_TOOLS = "pi.tools.coding";

/** The agent tools' interface, whose group in Pi's Settings holds the coding tools. */
const AGENT_TOOLS = "pi.harness.agent-tools";

/** Whether Pi's coding tools' lock line shows, as a page expression. */
const LINE = `document.querySelector('[data-things-policy-line="pi"]') !== null`;

describe("the Settings face's lock line, across a reload of the things page facet", { skip: BROWSER_SKIP }, () => {
	it("is drawn again on the new code once the edit is applied (desktop)", async () => {
		const dir = await mkdtemp(join(tmpdir(), "p4-things-copy-"));
		const copy = join(dir, "things");
		await cp(THINGS, copy, { recursive: true, filter: (path) => basename(path) !== "test" });
		const page = await openPage(
			{ plugins: [], shipped: [copy], leaveOut: ["things"], as: owner, viewport: DESKTOP },
			context,
		);
		try {
			const kinds = { [CODING_TOOLS]: { value: { disabled: ["bash"] }, lock: true } };
			await writeFile(join(page.server.dataDir, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });
			await lockedOn(page.server.host, ids.kind(CODING_TOOLS), "in force");
			// Pi's coding tools' own Settings face, from their row in Pi's Settings (in the agent tools' closed group).
			const one = await page.server.host.get(OneThing, { kind: ids.kind(CODING_TOOLS) }, context);
			const tools = await until(one.thing, (id) => id !== "", within("Pi's coding tools", context));
			one.release();
			await page.open(await piSettings(page));
			await press({ page }, `[data-things-list] [data-things-interface-group="${AGENT_TOOLS}"]`);
			await press({ page }, `[data-things-list] [data-things-kind-item="${tools}"]`);
			await page.browser.wait(LINE);
			const web = join(copy, "web.tsx");
			await writeFile(web, `${await readFile(web, "utf8")}\nexport const RELOADED = 1;\n`);
			await until(
				page.server.plugins,
				(marks) => marks.dirty.includes(ids.pluginPath("things")),
				within("the copy marked changed", context),
			);
			const applied = await page.server.apply(context);
			assert.equal(applied.stopped, undefined, "the apply went through");
			await page.browser.wait(LINE);
			assert.deepEqual(page.browser.errors, []);
			assert.deepEqual(page.server.errors, []);
		} finally {
			await page.close(context);
			await rm(dir, { recursive: true, force: true });
		}
	});
});
