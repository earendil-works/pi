// This device's home, the server option `home` (`src/server.ts`): the option's folder as a real path, handed to plugins
// through `ServerRuntime`; a home that is no folder refuses the start.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import { inOneDirectory } from "../src/files.ts";
import { PLUGINS, WORKER } from "../src/install.ts";
import { NO_PLUGIN_POLICY } from "../src/plugin-policy.ts";
import { SERVER_MODULE, startServer } from "../src/server.ts";
import { starting } from "./support.ts";

describe("This device's home (the server option `home`)", () => {
	it("is the option's folder as a real path, handed to the plugins through `ServerRuntime`", async (t) => {
		const { started, home } = await starting(t);
		assert.equal((await started).runtime.home, home, "the server's home: the option's");
	});

	// Astra, round 1: a home that is a file started the server, and every session got an unusable folder.
	it("refuses the start when it is no folder", async (t) => {
		const own = await mkdtemp(join(tmpdir(), "pi-roam-home-file-"));
		t.after(() => rm(own, { recursive: true, force: true }));
		const home = join(own, "file");
		await writeFile(home, "no folder");
		const config = await openConfig(await configPlaces(join(own, "data"), NO_ADMIN), context);
		const start = startServer(
			{
				dirs: inOneDirectory(join(own, "data")),
				config,
				home,
				policy: NO_PLUGIN_POLICY,
				shipped: [{ path: PLUGINS }],
				bases: { kind: "recorded", bootstrap: SERVER_MODULE },
				port: 0,
				version: "test",
				worker: WORKER,
				onStop: () => {},
				supervised: false,
				failedStarts: [],
				modelCatalogOrigin: null,
				onError: () => {},
			},
			context,
		);
		await assert.rejects(start, /is no folder/, "a file as the home refuses the start");
	});
});
