// What component tests do in the test process: they import it and call it from the page, with plain data both ways.

import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "../src/api/v1/testing/in-page/case-server.ts";
import { homeFolder as folderOf } from "./home-folder.ts";
import { asAgents } from "./sessions-server.ts";

/** A real folder `name` in This device's home. */
export async function homeFolder(name: string): Promise<string> {
	return folderOf(caseServer(), name);
}

/** A faux model provider `name` at `workspace`, made by `person`. */
export async function modelProvider(workspace: WorkspaceId, person: PersonId, name: string): Promise<string> {
	return testModelProvider(caseServer(), { workspace, by: { kind: "person", person, name: "Anna" }, name }, context);
}

/**
 * Calls `method` of `session`'s agent thing as its agents do, who alone may name a subagent, archive one or make a
 * conversation main: `asAgent(deployFix, "addAgent", { conversation, name: "Reviewer" })`.
 */
export async function asAgent(session: SessionId, method: string, args: object): Promise<unknown> {
	return asAgents(
		caseServer().host,
		session,
		(agent, ctx) =>
			(agent as unknown as Record<string, (args: object, ctx: unknown) => Promise<unknown>>)[method]!(args, ctx),
		context,
	);
}
