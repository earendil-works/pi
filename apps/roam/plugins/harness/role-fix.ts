// The fix every refusal for want of a role names: a person gives the role, or the agents ask for an elevation (Admin
// for a while, target §11 "Elevations") with the things tools' `ask_elevation`. Refusals no role lifts (people only,
// a subagent's) don't name it.

import { agentTool, Workspace } from "@earendil-works/pi-roam/v1";

/** A role refusal's fix, for its parentheses; the refusal itself names the role it lacks. */
export const ROLE_FIX = `${agentTool(Workspace.name, "ask-elevation")} asks for Admin for your session or a place above it`;
