// testServer records a checkout's bases by default. Treating them as installed skips recording, even after a restart.

import assert from "node:assert/strict";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { testServer } from "@earendil-works/pi-roam/v1/testing";
import { BaseRecords, INSTALLED_BASES } from "../src/base-code.ts";

describe("testServer's bases", () => {
	for (const choice of [undefined, "recorded", "installed"] as const) {
		const bases = choice ?? "recorded";
		it(`uses ${bases} bases ${choice === undefined ? "by default" : "when asked"}, also after a restart`, async (t) => {
			// An empty built-in root: only the server's own runtime is needed to ask for a recording.
			const builtIn = await mkdtemp(join(tmpdir(), "pi-roam-bases-"));
			t.after(() => rm(builtIn, { recursive: true, force: true }));
			const recorded = t.mock.method(BaseRecords.prototype, "record", () => {});
			const installed = t.mock.method(INSTALLED_BASES, "record");
			let server = await testServer(choice === undefined ? { builtIn } : { builtIn, bases: choice }, context);
			try {
				(await server.host.registry(ServerRuntime, context)).value.plugins.recordBases();
				server = await server.restart(context);
				(await server.host.registry(ServerRuntime, context)).value.plugins.recordBases();
				assert.equal(recorded.mock.callCount(), bases === "recorded" ? 2 : 0);
				assert.equal(installed.mock.callCount(), bases === "installed" ? 2 : 0);
			} finally {
				await server.close(context);
			}
		});
	}
});
