// The places and things tools kind on the server (`PlacesToolsKind`): its switches a value per thing of the harness
// plugin's (`switchesValue`), served by the tool switches' helper.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { PLACES_SWITCHES, PlacesToolsKind } from "./places-kind.ts";
import { harnessPlugin } from "./plugin.ts";
import { switchesValue } from "./tool-switches.ts";
import { serveToolSwitches } from "./tool-switches-server.ts";

/** The places and things tools' switches, a value per thing. */
export const PlacesSwitches = harnessPlugin.thingValue(PlacesToolsKind, "switches", switchesValue(PLACES_SWITCHES));

/** Serves the places and things tools kind on `host`. */
export function servePlacesTools(host: FacetHost<PiRoamPrincipal>): void {
	serveToolSwitches(host, PlacesToolsKind, PLACES_SWITCHES, PlacesSwitches);
}
