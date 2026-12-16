// The config files as an mcp test's stand-in runtime gives them: the declared files' registry (`ConfigFiles`) beside
// `/v1/testing`'s `standInConfig` (every file absent). The plugin's own parts that read a config file (the keeper of this
// Pi's mcp.json, `McpStore`'s fence) run against them; a test of the file itself runs on a test server, which reads
// real files.

import {
	defineFacet,
	type FacetHost,
	type P4Principal,
	type PluginFacet,
	type PluginPath,
} from "@earendil-works/p4/v1";
import { ConfigFiles, ServerRuntime } from "@earendil-works/p4/v1/server";
import { standInConfig } from "@earendil-works/p4/v1/testing";

/** Serves the declared files' registry as the base does (each name's declarers), on `host` (a `pi.server` facet's). */
export function serveConfigFiles(host: FacetHost<P4Principal>): void {
	host.serve(ConfigFiles, {
		compose: (table) =>
			new Map(
				[...table].flatMap(({ plugin, value }) =>
					value.map((token) => [token.name, [{ token, plugin: plugin as PluginPath }]] as const),
				),
			),
	});
}

/** A `pi.server` stand-in serving only the machine and the config files (a test host with no runtime of its own). */
export const CONFIG_RUNTIME: PluginFacet<P4Principal> = {
	name: "pi.server",
	facet: defineFacet((host) => {
		serveConfigFiles(host);
		host.serve(ServerRuntime, {
			compose: () =>
				({
					machine: { user: "ann", hostname: "test" },
					home: "/",
					config: standInConfig(),
				}) as unknown as ServerRuntime,
		});
	}),
};
