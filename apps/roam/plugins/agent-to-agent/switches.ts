// The agent to agent things' switches on the server: a value per thing (`Switches`, the switches off), which the kind's
// objects read and flip (`server.ts`) and an agent network reads for the note on Share (`network-object.ts`).

import { switchesValue } from "@earendil-works/pi-roam/v1/harness";
import { A2A_SWITCHES, MessagesKind } from "./contract.ts";
import { agentToAgentPlugin } from "./plugin.ts";

/** Each agent to agent thing's switches off: every switch on until written. */
export const Switches = agentToAgentPlugin.thingValue(MessagesKind, "switches", switchesValue(A2A_SWITCHES));
