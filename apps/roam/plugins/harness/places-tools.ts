// The places and things tools kind on the server (`PlacesToolsKind`): its switches a value per thing of the harness
// plugin's (`switchesValue`), served by the tool switches' helper. Version 2 of the kind added the Share, invite,
// group, hide and archived-list tools; version 3 replaced the switch `ask_role` by `ask_elevation` and added
// `drop_elevation`: the value is stored at version 3, an older value read as it is but `ask_role`'s switch, now
// `ask_elevation`'s, and an older version's holder reads and is answered the switches it knows alone, `ask_elevation`'s
// as `ask_role`, and flips `ask_role` as `ask_elevation`.

import type { FacetHost, PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { PLACES_SWITCHES, PLACES_SWITCHES_V1, PLACES_SWITCHES_V2, PlacesToolsKind } from "./places-kind.ts";
import { harnessPlugin } from "./plugin.ts";
import { switchesValue } from "./tool-switches.ts";
import { serveToolSwitches } from "./tool-switches-server.ts";

/** Versions 1 and 2's `ask_role` is version 3's `ask_elevation`, for their holders too. */
const ASK_ROLE_RENAMED = { ask_role: "ask_elevation" };

/** The places and things tools' switches, a value per thing: version 3 knows the elevation tools. */
export const PlacesSwitches = harnessPlugin.thingValue(
	PlacesToolsKind,
	"switches",
	switchesValue(PLACES_SWITCHES, {
		version: 3,
		// An older value's switches are version 3's but `ask_role`, which `ask_elevation` took over: off stays off.
		migrate: (old) => (old as string[]).map((name) => ASK_ROLE_RENAMED[name as "ask_role"] ?? name),
	}),
);

/** Serves the places and things tools kind on `host`, older holders given their switches alone (`ask_role` too). */
export function servePlacesTools(host: FacetHost<PiRoamPrincipal>): void {
	serveToolSwitches(
		host,
		PlacesToolsKind,
		PLACES_SWITCHES,
		PlacesSwitches,
		{ 1: PLACES_SWITCHES_V1, 2: PLACES_SWITCHES_V2 },
		ASK_ROLE_RENAMED,
	);
}
