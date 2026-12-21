// The base's `ServerRuntime` as This device's connector and the keeper read it, for tests that reach This device on a
// host without the base: the machine, a home, data and state directories of the case's own (This device places the
// last two at its connect), the host, and a config reader (none set by default; `policedConfig`: a device policy folder
// of the test's own, read for real).

import { mkdir } from "node:fs/promises";
import { join } from "node:path";
import {
	type Context,
	defineFacet,
	type FolderPath,
	type Host,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { type ServerConfig, ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import { standInConfig } from "@earendil-works/pi-roam/v1/testing";
import { testAdmin } from "../src/api/v1/testing/test-config.ts";
import { openConfig } from "../src/config/config-reader.ts";
import { configPlaces } from "../src/config/places.ts";

/**
 * `ServerRuntime` served as `pi.server` (the test host then loads no stand-in of its own), its folders in `dir`, its
 * `host` the test's (read when used: the keeper holds a machine's judgement through its root).
 */
export function deviceRuntime(
	dir: string,
	host: () => Host<PiRoamPrincipal>,
	config: ServerConfig = standInConfig(),
): PluginFacet<PiRoamPrincipal> {
	const paths = { home: dir as FolderPath, dataDir: join(dir, "data"), stateDir: join(dir, "state") };
	return {
		name: "pi.server",
		facet: defineFacet((facetHost) =>
			facetHost.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config,
						...paths,
						get host() {
							return host();
						},
					}) as unknown as ServerRuntime,
			}),
		),
	};
}

/** A config reader for a test, and its end. */
export type PolicedConfig = ServerConfig & { close(): void };

/**
 * A real config reader whose device policy is the test's folder `admin` (its `pi.json`), its own files in `dir`; `close`
 * ends it.
 */
export async function policedConfig(dir: string, admin: string, context: Context): Promise<PolicedConfig> {
	const configDir = join(dir, "config");
	await mkdir(configDir, { recursive: true, mode: 0o700 });
	return (await openConfig(await configPlaces(configDir, testAdmin({ folder: admin })), context)).reader;
}
