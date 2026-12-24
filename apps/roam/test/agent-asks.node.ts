// What `agent-asks.test.tsx` does in the test process, as a plugin's own component test would.

import { BACKGROUND_CONTEXT as context, type RequestId, type SessionId } from "@earendil-works/pi-roam/v1";
import { agentAsks, caseServer } from "@earendil-works/pi-roam/v1/testing";
import { AgentsOnly } from "./plugins/request-types/contract.ts";

/** Has `session`'s agent ask about `about`. */
export async function asksAbout(session: SessionId, about: string): Promise<RequestId> {
	return agentAsks(caseServer().host, session, AgentsOnly, { input: { about }, why: "Before I go on" }, context);
}
