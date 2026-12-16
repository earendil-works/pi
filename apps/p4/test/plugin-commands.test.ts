// The bodies of the `p4 plugin` commands (`src/plugin-kit/commands.ts`): `check` prints one line per finding and exits
// 1 on an error, 0 on warnings alone or none; `--json` prints the findings; a folder that isn't there exits 1.

import assert from "node:assert/strict";
import { cp, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
import { version } from "../src/install.ts";
import { pluginCheckCommand } from "../src/plugin-kit/commands.ts";

/** The example plugin, the scaffold's output: a repository with no finding. */
const HELLO = fileURLToPath(new URL("../examples/hello", import.meta.url));

describe("p4 plugin check", () => {
	it("exits 0 with no findings on the example, 1 with each error's line, 0 on a warning alone; --json", async (t) => {
		assert.deepEqual(await pluginCheckCommand(HELLO, false, version(), context), {
			output: `${HELLO}: no findings\n`,
			code: 0,
		});
		const dir = await realpath(await mkdtemp(join(tmpdir(), "p4-commands-")));
		t.after(() => rm(dir, { recursive: true, force: true }));
		await cp(HELLO, dir, { recursive: true });
		await writeFile(join(dir, "README.md"), "# Other\n\nA starter plugin.\n");
		assert.deepEqual(await pluginCheckCommand(dir, false, version(), context), {
			output: 'warning README.md: its heading "Other" is not plugin.json\'s title "Hello"\n',
			code: 0,
		});
		await writeFile(join(dir, "README.md"), "no heading\n");
		const failed = await pluginCheckCommand(dir, true, version(), context);
		assert.equal(failed.code, 1);
		assert.deepEqual(JSON.parse(failed.output), [
			{
				level: "error",
				path: "README.md",
				text: 'start it with "# Hello" and a paragraph saying what the plugin does',
			},
		]);
		assert.deepEqual(await pluginCheckCommand(join(dir, "gone"), false, version(), context), {
			output: `p4: ${join(dir, "gone")} is no folder\n`,
			code: 1,
		});
	});
});
