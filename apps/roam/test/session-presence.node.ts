// Chat mode's second person: a client, not a second page. The case's server closes the client with the case.

import {
	BACKGROUND_CONTEXT as context,
	type Host,
	type PersonId,
	type PiRoamPrincipal,
	type SessionId,
} from "@earendil-works/pi-roam/v1";
import { SessionPresence } from "@earendil-works/pi-roam/v1/sessions";
import { caseServer } from "../src/api/v1/testing/in-page/case-server.ts";

let client: Host<PiRoamPrincipal>;

/** Ben opens `session` before or while Anna has it open. */
export async function join(session: SessionId, person: PersonId): Promise<void> {
	client = await caseServer().client({ kind: "person", person, name: "Ben" }, context);
	await client.get(SessionPresence, { session }, context);
}

/** Ben closes his tab. */
export async function leave(): Promise<void> {
	await client.close(context);
}
