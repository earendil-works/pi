// One repository discovered on its own (`src/repository-discovery.ts`): the link its scratch root holds it by.

import assert from "node:assert/strict";
import fs, { mkdir, mkdtemp, readdir, realpath, rm, writeFile } from "node:fs/promises";
import { syncBuiltinESMExports } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT } from "@earendil-works/pi-roam/v1";
import { KINDS } from "../src/app.ts";
import { discoverOneRepository } from "../src/repository-discovery.ts";

describe("discoverOneRepository", () => {
	for (const [platform, type] of [
		["win32", "junction"],
		["linux", "dir"],
	] as const) {
		it(`links the repository as a ${type} on ${platform}, and leaves its files when the link goes`, async (t) => {
			const dir = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-discovery-")));
			t.after(() => rm(dir, { recursive: true, force: true }));
			await mkdir(join(dir, "polls"));
			await writeFile(join(dir, "polls", "server.ts"), "export default {};\n");
			const symlink = t.mock.method(fs, "symlink");
			const own = Object.getOwnPropertyDescriptor(process, "platform")!;
			syncBuiltinESMExports();
			Object.defineProperty(process, "platform", { ...own, value: platform });
			try {
				const found = await discoverOneRepository(join(dir, "polls"), Object.keys(KINDS), BACKGROUND_CONTEXT);
				assert.deepEqual(
					found.plugins.map((plugin) => [plugin.name, plugin.dir]),
					[["polls", join(dir, "polls")]],
				);
			} finally {
				Object.defineProperty(process, "platform", own);
				symlink.mock.restore();
				syncBuiltinESMExports();
			}
			assert.deepEqual(
				symlink.mock.calls.map((call) => [call.arguments[0], call.arguments[2]]),
				[[join(dir, "polls"), type]],
			);
			assert.deepEqual(await readdir(join(dir, "polls")), ["server.ts"]);
		});
	}
});
