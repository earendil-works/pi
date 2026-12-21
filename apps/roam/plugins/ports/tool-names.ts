// The agents' port forward tools' installed names (`pi__ports__forwards__<verb>`): what their declarations
// (`agent-tools.ts`) and their cards (`tool-cards.tsx`) name.

import { agentTool } from "@earendil-works/pi-roam/v1";
import { PortsKind } from "./contract.ts";

export const LIST_TOOL = agentTool(PortsKind.name, "list");

export const OPEN_TOOL = agentTool(PortsKind.name, "open");

export const CLOSE_TOOL = agentTool(PortsKind.name, "close");
