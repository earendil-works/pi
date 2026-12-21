// The control plugin's agent tools' installed names (target §6), for its worker facet that installs them and its web
// facet whose cards draw their calls. Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { ControlPlugins } from "./contract.ts";

/** The tools' namespace: the control plugin's view of plugins, in agent form (`pi__control__plugins`). */
export const CONTROL_TOOLS = agentKind(ControlPlugins.name);

/** The apply tool, as installed: `pi__control__plugins__apply`. */
export const APPLY_TOOL = agentTool(ControlPlugins.name, "apply");

/** The config tool, as installed: `pi__control__plugins__config`. */
export const CONFIG_TOOL = agentTool(ControlPlugins.name, "config");

/** The errors tool, as installed: `pi__control__plugins__errors`. */
export const ERRORS_TOOL = agentTool(ControlPlugins.name, "errors");

/** The restart tool, as installed: `pi__control__plugins__restart`. */
export const RESTART_TOOL = agentTool(ControlPlugins.name, "restart");

/** The list tool, as installed: `pi__control__plugins__list`. */
export const LIST_TOOL = agentTool(ControlPlugins.name, "list");

/** The switch tool, as installed: `pi__control__plugins__switch`. */
export const SWITCH_TOOL = agentTool(ControlPlugins.name, "switch");

/** The plugin sources' tools, as installed: `pi__control__plugins__<name>`. */
export const SOURCES_TOOL = agentTool(ControlPlugins.name, "sources");
export const INSTALL_TOOL = agentTool(ControlPlugins.name, "install");
export const REMOVE_TOOL = agentTool(ControlPlugins.name, "remove");
export const UPDATE_TOOL = agentTool(ControlPlugins.name, "update");
export const RETRY_TOOL = agentTool(ControlPlugins.name, "retry");
export const CHECK_UPDATES_TOOL = agentTool(ControlPlugins.name, "check_updates");

/** The new plugin tool, as installed: `pi__control__plugins__new`. */
export const NEW_TOOL = agentTool(ControlPlugins.name, "new");
