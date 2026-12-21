// The agents' terminal tools' installed names: named under the terminal tools kind (`pi.terminals.tools`), beside its
// own make, config and switch, for the worker facet that installs them and the web facet whose cards draw their calls.
// Data only.

import { agentKind, agentTool } from "@earendil-works/pi-roam/v1";
import { TerminalToolsKind } from "./contract.ts";

/** The tools' namespace: the terminal tools kind's. */
export const TERMINAL_TOOLS = agentKind(TerminalToolsKind.name);

/** `pi__terminals__tools__open`: a new terminal, a command typed into its shell. */
export const OPEN_TOOL = agentTool(TerminalToolsKind.name, "open");

/** `pi__terminals__tools__send`: keys and text typed into a terminal. */
export const SEND_TOOL = agentTool(TerminalToolsKind.name, "send");

/** `pi__terminals__tools__read`: a terminal's output since the agents' last read. */
export const READ_TOOL = agentTool(TerminalToolsKind.name, "read");

/** `pi__terminals__tools__capture`: a terminal's screen. */
export const CAPTURE_TOOL = agentTool(TerminalToolsKind.name, "capture");

/** `pi__terminals__tools__list`: the session's terminals. */
export const LIST_TOOL = agentTool(TerminalToolsKind.name, "list");

/** `pi__terminals__tools__close`: closes a terminal, killing its program. */
export const CLOSE_TOOL = agentTool(TerminalToolsKind.name, "close");
