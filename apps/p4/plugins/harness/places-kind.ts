// The places and things tools kind (`pi.harness.places`, target §6): whether the session's agents get each tool of
// `pi__things__workspace` (look around, show, rename, remove, archive, restore and move places and things, ask people
// questions), one switch each (`toolSwitches`). The plugin seeds one in Pi, so every session has them unless a place
// hides it or a nearer one overrides it. Off, an agent can't list what it may reach, so only a person switches them
// back on. Data only: every facet imports it.

import type { IdOf } from "@earendil-works/p4/v1";
import { harnessPlugin } from "./plugin.ts";
import { toolSwitches } from "./tool-switches.ts";

/** The places and things tools' switches, in the order Settings shows them: each the last part of its tool's name. */
export const PLACES_SWITCHES = [
	"things",
	"workspaces",
	"open",
	"rename",
	"remove",
	"archive",
	"restore",
	"move",
	"preview_move",
	"ask",
	"ask_role",
	"request",
	"request_schema",
	"requests",
	"withdraw",
] as const;

/** The places and things tools: one switch per tool; Use gives the agents those switched on. */
export const PlacesToolsKind = harnessPlugin.thing("places", toolSwitches(PLACES_SWITCHES, "Places and things"));

/** A places and things tools thing's id. */
export type PlacesToolsId = IdOf<typeof PlacesToolsKind>;
