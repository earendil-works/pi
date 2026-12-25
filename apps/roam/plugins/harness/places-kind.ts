// The places and things tools kind (`pi.harness.places`, target §6): whether the session's agents get each tool of
// `pi__things__workspace` (look around, show, rename, remove, archive, restore, move and hide places and things; who
// has a role, giving roles, invites and groups; ask people questions; ask for an elevation and give one up), one switch
// each (`toolSwitches`). The plugin seeds one in Pi, so every session has them unless a place hides it or a nearer one
// overrides it. Off, an agent can't list what it may reach, so only a person switches them back on. Data only: every
// facet imports it.

import type { IdOf } from "@earendil-works/pi-roam/v1";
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
	"archived",
	"move",
	"preview_move",
	"hide",
	"show_things",
	"roles",
	"candidates",
	"set_role",
	"set_role_extra",
	"unset_role",
	"set_private",
	"preview_private",
	"invite",
	"preview_invite",
	"invites",
	"invite_link",
	"revoke_invite",
	"groups",
	"group",
	"make_group",
	"rename_group",
	"remove_group",
	"add_member",
	"remove_member",
	"ask",
	"ask_elevation",
	"drop_elevation",
	"request",
	"request_schema",
	"requests",
	"withdraw",
] as const;

/** The places and things tools: one switch per tool; Use gives the agents those switched on. */
export const PlacesToolsKind = harnessPlugin.thing("places", toolSwitches(PLACES_SWITCHES, "Places and things tools"));

/** A places and things tools thing's id. */
export type PlacesToolsId = IdOf<typeof PlacesToolsKind>;
