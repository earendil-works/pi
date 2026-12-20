// The places and things tools kind (`pi.harness.places`, target §6): whether the session's agents get each tool of
// `pi__things__workspace` (look around, show, rename, remove, archive, restore, move and hide places and things; who
// has a role, giving roles, invites and groups; ask people questions), one switch each (`toolSwitches`). The plugin
// seeds one in Pi, so every session has them unless a place hides it or a nearer one overrides it. Off, an agent can't
// list what it may reach, so only a person switches them back on. Version 2 added the Share, invite, group, hide and
// archived-list tools' switches: things made at version 1 keep their switches, each new one on, and version 1's
// holders read and are answered the switches they know alone (`server.ts`). Data only: every facet imports it.

import { bool, type IdOf, obj } from "@earendil-works/p4/v1";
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
	"ask_role",
	"request",
	"request_schema",
	"requests",
	"withdraw",
] as const;

/** The places and things tools, version 1: one switch per tool of its time; Use gives the agents those switched on. */
export const PlacesToolsKindV1 = harnessPlugin.thing("places", toolSwitches(PLACES_SWITCHES_V1, "Places and things"));

/** One places and things switch and the switches off, of the current version. */
const { Tool: PlacesSwitch, Disabled: PlacesOff } = switchSchemas(PLACES_SWITCHES);

/** The places and things tools, version 2: the Share, invite, group, hide and archived-list tools' switches. */
export const PlacesToolsKind = PlacesToolsKindV1.evolve(
	(e) => e.state("disabled", PlacesOff).method("switchTool", obj({ tool: PlacesSwitch, on: bool() }), PlacesOff),
	{ input: obj({ disabled: PlacesOff }) },
);

/** A places and things tools thing's id. */
export type PlacesToolsId = IdOf<typeof PlacesToolsKind>;
