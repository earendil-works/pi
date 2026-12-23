// What component tests do in the test process: they import it and call it from the page, with plain data both ways.

import { writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT as context,
	type PersonId,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";

import { type TestServer, testModelProvider } from "@earendil-works/pi-roam/v1/testing";
import { caseServer, policyFolder } from "../src/api/v1/testing/in-page/case-server.ts";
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

/**
 * Writes `file` of the device policy (`pi.json`, `mcp.json`), as the machine's administrator does; in force once the
 * server read it, which the page shows. The case's server is its alone then.
 */
export async function devicePolicy(file: string, content: object): Promise<void> {
	await writeFile(join(policyFolder(), file), JSON.stringify(content), { mode: 0o600 });
}

/**
 * Has the server build and publish its page, as it did for whoever has it open: a component test's document is no page
 * of the server's. For what reads the published scripts, and before an Apply: one that builds the page's part of a
 * plugin for the first time can leave the plugin marked changed (Chord's `running-records.ts`).
 */
export async function pageBuilt(): Promise<void> {
	const { status } = await fetch(`http://127.0.0.1:${caseServer().port}/`);
	if (status !== 200) throw new Error(`the server's page answers ${status}`);
}

/** The kinds of the failures the server reported so far, taken: a case that makes it fail on purpose names them. */
export async function takeErrors(): Promise<readonly string[]> {
	const reported = (caseServer() as unknown as { readonly errors: TestServer["errors"][number][] }).errors.splice(0);
	return reported.map((each) => (each.kind === "host" ? each.error.kind : each.kind));
}
