// The context plugin's own names, which its facets share (the tools' installed names, for their cards too): not its
// public API, so no other plugin imports them.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { ContextToolsKind } from "./contract.ts";

/** The history search, behind code mode: `pi__context__tools__search`. */
export const SEARCH_TOOL = agentTool(ContextToolsKind.name, "search");

/** The history read, behind code mode: `pi__context__tools__read`. */
export const READ_TOOL = agentTool(ContextToolsKind.name, "read");

/** The model-only tool that hands work off to a fresh context: a direct tool, keeping Durable's own name. */
export const HANDOFF_TOOL = "handoff";
