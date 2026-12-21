// This device's home, the server option `home` (`src/server.ts`): the option's folder as a real path, handed to plugins
// through `ServerRuntime` (version 2: `home` replaced `workRoot`; version 3 added `stateDir` and `cacheDir`, version 4
// `modelCatalogOrigin`, version 5 `startCheck`, `failedStarts` and `log`, version 6 `config`, version 7 the plugins'
// changes and debts, version 8 the plugins' rows and applied identity, version 9 the plugin sources, version 10 took
// `configDir` away, version 11 the device policy over plugins, version 12 the plugins excluded on purpose, version 13
// the switch projection, version 14 the recheck, version 15 `newPlugin`, version 16 `startCheck`'s `policy` answer, so a
// reader of an older version waits, never bound); a home that is no folder refuses the start.

import assert from "node:assert/strict";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { describe, it, type TestContext } from "node:test";
import { createHost, defineRegistry, type HostError } from "@earendil-works/chord";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { defineFacet, type PiRoamPrincipal, plugin, until } from "@earendil-works/pi-roam/v1";
import type { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { ids, within } from "@earendil-works/pi-roam/v1/testing";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces, NO_ADMIN } from "../src/config/places.ts";
import { inOneDirectory } from "../src/files.ts";
import { PLUGINS, WORKER } from "../src/install.ts";
import { NO_PLUGIN_POLICY } from "../src/plugin-policy.ts";
import { SERVER_MODULE, serverCoreFacet, startServer } from "../src/server.ts";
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

	// Astra, round 1: a plugin built against version 1 (`workRoot`) bound and read `undefined`.
	it("is in `ServerRuntime` version 16: a reader of version 1 (`workRoot`) waits, never bound", (t) =>
		oldReaderWaits(1, t));

	// Astra, review of the platform paths: a runner applied before the base's restart read no `cacheDir`.
	it("is in `ServerRuntime` version 16: a reader of version 2 (no `stateDir`, `cacheDir`) waits, never bound", (t) =>
		oldReaderWaits(2, t));

	it("is in `ServerRuntime` version 16: a reader of version 3 (no `modelCatalogOrigin`) waits, never bound", (t) =>
		oldReaderWaits(3, t));

	it("is in `ServerRuntime` version 16: a reader of version 4 (no `startCheck`, `failedStarts`, `log`) waits, never bound", (t) =>
		oldReaderWaits(4, t));

	it("is in `ServerRuntime` version 16: a reader of version 5 (no `config`) waits, never bound", (t) =>
		oldReaderWaits(5, t));

	it("is in `ServerRuntime` version 16: a reader of version 6 (no `plugins.change`, `plugins.owed`) waits, never bound", (t) =>
		oldReaderWaits(6, t));

	it("is in `ServerRuntime` version 16: a reader of version 7 (no `plugins.rows`, `plugins.applied`) waits, never bound", (t) =>
		oldReaderWaits(7, t));

	it("is in `ServerRuntime` version 16: a reader of version 8 (no `plugins.sources`) waits, never bound", (t) =>
		oldReaderWaits(8, t));

	it("is in `ServerRuntime` version 16: a reader of version 9 (`configDir`) waits, never bound", (t) =>
		oldReaderWaits(9, t));

	it("is in `ServerRuntime` version 16: a reader of version 10 (no `plugins.policy`) waits, never bound", (t) =>
		oldReaderWaits(10, t));

	it("is in `ServerRuntime` version 16: a reader of version 11 (no `excluded`) waits, never bound", (t) =>
		oldReaderWaits(11, t));

	it("is in `ServerRuntime` version 16: a reader of version 12 (no `plugins.projection`) waits, never bound", (t) =>
		oldReaderWaits(12, t));

	it("is in `ServerRuntime` version 16: a reader of version 13 (no `plugins.recheck`) waits, never bound", (t) =>
		oldReaderWaits(13, t));

	it("is in `ServerRuntime` version 16: a reader of version 14 (no `newPlugin`) waits, never bound", (t) =>
		oldReaderWaits(14, t));

	it("is in `ServerRuntime` version 16: a reader of version 15 (no `policy` answer of `startCheck`) waits, never bound", (t) =>
		oldReaderWaits(15, t));

	it("is in `ServerRuntime` version 18: a reader of version 17 (a source's `needs_p4` state) waits, never bound", (t) =>
		oldReaderWaits(17, t));
});

/** Asserts that a plugin reading `ServerRuntime` at the old `version` waits for it, never bound to this one. */
async function oldReaderWaits(version: number, t: TestContext): Promise<void> {
	const old = defineRegistry<never, { readonly home: string }>("pi.server-runtime", { version });
	const Probe = plugin("test.old-runtime").local("probe", { version: 1, params: {}, members: {} });
	const errors: HostError[] = [];
	const host = createHost<PiRoamPrincipal>({ onError: (error) => errors.push(error) });
	t.after(() => host.close(context));
	const core = serverCoreFacet({ home: ids.folder("/home/test") } as ServerRuntime);
	const reader = defineFacet((facet) =>
		facet.serve(Probe, (_params, self) => {
			self.registry(old);
			return {};
		}),
	);
	await host.load(
		[
			{ name: "pi.server", facet: core },
			{ name: "test.old-runtime", facet: reader },
		],
		context,
	);
	const probe = host.hold(Probe, {}, context);
	await until(
		probe.state,
		(state) => state.kind === "failed" && state.cause.kind === "waiting",
		within(`the version ${version} reader waiting`, context),
	);
	probe.release();
}
