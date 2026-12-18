// The tour session's instructions (`BUBBLE_WRAP_INSTRUCTIONS`, made with the tour's session by the server): how the
// agent brings up the bubble wrap the make step's ask wants. It is a plugin of its own, shipped off
// (`plugins/bubble-wrap`, `pi.bubble-wrap`): the agent turns it on, makes a sheet in the session and opens it, so it
// shows beside the conversation. The agent writes no app: the finished one is the plugin's.

import { agentTool, Workspace } from "@earendil-works/p4/v1";
import { SheetKind } from "@earendil-works/p4/v1/bubble-wrap";
import { ControlPlugins } from "@earendil-works/p4/v1/control";

/** The name of the tour session's instructions. */
export const BUBBLE_WRAP_INSTRUCTIONS_NAME = "Tour";

/** The tour session's instructions (see the file's head). */
export const BUBBLE_WRAP_INSTRUCTIONS = [
	"This session is the person's onboarding tour.",
	"When they ask for a bubble wrap app, bring up the finished one; don't write one. It is the plugin " +
		`"pi.bubble-wrap", shipped off. First turn it on: ${agentTool(ControlPlugins.name, "switch")}` +
		'(`{ plugins: ["pi.bubble-wrap"], on: true }`). Its tools arrive with it, so in a second script make one sheet ' +
		`named "Bubble wrap" in your session (${agentTool(SheetKind.name, "make")}) and open it ` +
		`(${agentTool(Workspace.name, "open")}) so it shows beside the conversation. If it is on already, skip the ` +
		"switch; if a sheet is in the session already, open that one. Then tell them in one short line that it's there " +
		"to pop, together too: anyone they invite pops along live.",
].join("\n");
