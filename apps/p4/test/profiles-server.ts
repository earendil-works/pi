// A stand-in of the server's `MachineProfiles`, for tests of a worker running the environments plugin's machine part
// without that plugin's server: what the part asks while a machine's reference has no shell for commands
// (`execution`). Every machine is admitted; nothing is listed, chosen or opened.

import { allow, constant, defineFacet, type P4Principal, type PluginFacet } from "@earendil-works/p4/v1";
import { MachineProfiles, type TerminalProfile } from "@earendil-works/p4/v1/environments";
import { ids } from "@earendil-works/p4/v1/testing";

/** A server facet serving `MachineProfiles`, its `execution` answering `shell()` (none by default: nothing listed). */
export function profilesServer(shell: () => TerminalProfile | null = () => null): PluginFacet<P4Principal> {
	return {
		name: "test-profiles",
		facet: defineFacet((host) => {
			host.serve(
				MachineProfiles,
				() => ({
					chosen: constant({ commands: null, terminals: null }),
					listed: constant({ kind: "failed" as const, details: "test: no list" }),
					refresh: async () => null,
					execution: async () => shell(),
					terminal: async () => null,
					choose: async () => null,
				}),
				// The machine's kind is what the real object reaches its list by: unused here.
				{ admit: () => constant(allow({ kind: ids.kind("test.box") })) },
			);
		}),
	};
}
