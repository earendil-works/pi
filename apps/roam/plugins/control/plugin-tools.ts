// The plugin tools kind on the server (`PluginToolsKind`): its switches a value per thing of the control plugin's
// (`switchesValue`), served by the harness's helper.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { serveToolSwitches } from "@earendil-works/pi-roam/v1/server/harness";
import { PLUGIN_SWITCHES, PluginToolsKind } from "./contract.ts";
import { controlPlugin } from "./plugin.ts";

/** The plugin tools' switches, a value per thing. */
export const PluginSwitches = controlPlugin.thingValue(PluginToolsKind, "switches", switchesValue(PLUGIN_SWITCHES));

/** Serves the plugin tools kind on `host`. */
export function servePluginTools(host: FacetHost<PiRoamPrincipal>): void {
	serveToolSwitches(host, PluginToolsKind, PLUGIN_SWITCHES, PluginSwitches);
}
