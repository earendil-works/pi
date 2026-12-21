// The places and things tools kind (`pi.harness.places`, target §6): whether the session's agents get each tool of
// `pi__things__workspace` (look around, show, rename, remove, archive, restore, move and hide places and things; who
// has a role, giving roles, invites and groups; ask people questions; ask for an elevation and give one up), one switch
// each (`toolSwitches`). The plugin seeds one in Pi, so every session has them unless a place hides it or a nearer one
// overrides it. Off, an agent can't list what it may reach, so only a person switches them back on. Version 2 added
// the Share, invite, group, hide and archived-list tools' switches; version 3 replaced `ask_role` by `ask_elevation`
// and added `drop_elevation`: things made at an older version keep their switches, each new one on, `ask_role`'s now
// `ask_elevation`'s, and an older version's holders read and are answered the switches they know alone
// (`places-tools.ts`). Data only: every facet imports it.

import { bool, type IdOf, obj } from "@earendil-works/pi-roam/v1";
import { harnessPlugin } from "./plugin.ts";
import { switchSchemas, toolSwitches } from "./tool-switches.ts";

/** The places and things tools' switches of version 1, in the order its Settings showed them. */
export const PLACES_SWITCHES_V1 = [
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

/** The places and things tools' switches of version 2 (`ask_role` before elevations). */
export const PLACES_SWITCHES_V2 = [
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
	"ask_role",
	"request",
	"request_schema",
	"requests",
	"withdraw",
] as const;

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

/** The places and things tools, version 1: one switch per tool of its time; Use gives the agents those switched on. */
export const PlacesToolsKindV1 = harnessPlugin.thing("places", toolSwitches(PLACES_SWITCHES_V1, "Places and things"));

/** One places and things switch and the switches off, of version 2. */
const { Tool: PlacesSwitchV2, Disabled: PlacesOffV2 } = switchSchemas(PLACES_SWITCHES_V2);

/** The places and things tools, version 2: the Share, invite, group, hide and archived-list tools' switches. */
export const PlacesToolsKindV2 = PlacesToolsKindV1.evolve(
	(e) => e.state("disabled", PlacesOffV2).method("switchTool", obj({ tool: PlacesSwitchV2, on: bool() }), PlacesOffV2),
	{ input: obj({ disabled: PlacesOffV2 }) },
);

/** One places and things switch and the switches off, of the current version. */
const { Tool: PlacesSwitch, Disabled: PlacesOff } = switchSchemas(PLACES_SWITCHES);

/**
 * The places and things tools, version 3: `ask_elevation` (Admin for a while, target §11 "Elevations") replaces
 * `ask_role`, and `drop_elevation` gives one up.
 */
export const PlacesToolsKind = PlacesToolsKindV2.evolve(
	(e) => e.state("disabled", PlacesOff).method("switchTool", obj({ tool: PlacesSwitch, on: bool() }), PlacesOff),
	{ input: obj({ disabled: PlacesOff }) },
);

/** A places and things tools thing's id. */
export type PlacesToolsId = IdOf<typeof PlacesToolsKind>;
