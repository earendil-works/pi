// The agent tools interface (`pi.harness.agent-tools`, target §7): what every kind that gives the agents a set of tools
// implements, so a place's Settings shows them together under one heading, "Agent tools", as model providers are.
// No members and no ticks: each kind keeps its own switches, values and ticks. Data only: every facet imports it.

import { harnessPlugin } from "./plugin.ts";

/** Implemented by every kind giving the agents a set of tools (coding tools, code mode, context tools, ...). */
export const AgentToolsV1 = harnessPlugin.interface("agent-tools", { version: 1, ticks: {} });
