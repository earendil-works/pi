// The control plugin's agent tools' installed names (target §6), for its worker facet that installs them and its web
// facet whose cards draw their calls. Data only.

import { agentKind, agentTool } from "@earendil-works/p4/v1";
import { ControlPlugins } from "./contract.ts";

/** The tools' namespace: the control plugin's view of plugins, in agent form (`pi__control__plugins`). */
export const CONTROL_TOOLS = agentKind(ControlPlugins.name);

/** The apply tool, as installed: `pi__control__plugins__apply`. */
export const APPLY_TOOL = agentTool(ControlPlugins.name, "apply");

/** The config tool, as installed: `pi__control__plugins__config`. */
export const CONFIG_TOOL = agentTool(ControlPlugins.name, "config");

/** The restart tool, as installed: `pi__control__plugins__restart`. */
export const RESTART_TOOL = agentTool(ControlPlugins.name, "restart");

/** The list tool, as installed: `pi__control__plugins__list`. */
export const LIST_TOOL = agentTool(ControlPlugins.name, "list");

/** The switch tool, as installed: `pi__control__plugins__switch`. */
export const SWITCH_TOOL = agentTool(ControlPlugins.name, "switch");
