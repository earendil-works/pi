// The base's `ServerRuntime` as This device's connector reads it, for tests that reach This device on a host without
// the base: the machine, and a home, data and state directories of the case's own (This device places the last two at
// its connect).

import { join } from "node:path";
import { defineFacet, type FolderPath, type P4Principal, type PluginFacet } from "@earendil-works/p4/v1";
import { ServerRuntime } from "@earendil-works/p4/v1/server";
import { standInConfig } from "@earendil-works/p4/v1/testing";

/** `ServerRuntime` served as `pi.server` (the test host then loads no stand-in of its own), its folders in `dir`. */
export function deviceRuntime(dir: string): PluginFacet<P4Principal> {
	const paths = { home: dir as FolderPath, dataDir: join(dir, "data"), stateDir: join(dir, "state") };
	return {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						...paths,
					}) as unknown as ServerRuntime,
			}),
		),
	};
}
