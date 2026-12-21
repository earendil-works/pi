// The plugin tools kind on the server (`PluginToolsKind`): its switches a value per thing of the control plugin's
// (`switchesValue`), served by the harness's helper. Version 2 of the kind added the switch `errors`: the value is
// stored at version 2, a value of version 1 read as it is, and a holder of version 1 reads and is answered the
// switches it knows alone.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { PLUGIN_SWITCHES, PLUGIN_SWITCHES_V1, PluginToolsKind } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";

/** The plugin tools' switches, a value per thing: version 2 knows `errors`. */
export const PluginSwitches = controlPlugin.thingValue(
	PluginToolsKind,
	"switches",
	switchesValue(PLUGIN_SWITCHES, {
		version: 2,
		// Version 1's switches are all switches of version 2: its value, a list of them, is version 2's as it is.
		migrate: (old) => old as string[],
	}),
);

/** Serves the plugin tools kind on `host`, version 1's holders given its switches alone. */
export function servePluginTools(host: FacetHost<PiRoamPrincipal>): void {
	serveToolSwitches(host, PluginToolsKind, PLUGIN_SWITCHES, PluginSwitches, { 1: PLUGIN_SWITCHES_V1 });
}
