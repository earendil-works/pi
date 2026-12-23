// A built-in model provider signed in with an API key, made as its owner makes one: the sign-in's question answered, the
// finished sign-in handed to the make. Nothing leaves the machine: the key is only kept.

import {
	BACKGROUND_CONTEXT as context,
	type KindName,
	type ThingId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { CredentialSignIn, flowOf } from "@earendil-works/pi-roam/v1/auth";
import { owner, thingsStore } from "@earendil-works/pi-roam/v1/testing";
import { caseServer } from "./case-server.ts";

/** A provider of built-in kind `kind` named `name` at `workspace`, signed in with an API key; its thing. */
export async function apiKeyProvider(workspace: WorkspaceId, kind: KindName, name: string): Promise<ThingId> {
	const server = caseServer();
	const person = await owner(server, context);
	return server.host.root(
		async (ctx) => {
			const signIn = await ctx.get(CredentialSignIn, {});
			const attempt = await signIn.start({ flow: flowOf({ name: kind }), method: "api_key" }, ctx);
			const asked = await until(signIn.attempt, (now) => now?.status === "working" && now.prompt !== null, ctx);
			if (asked?.status !== "working") throw new Error("no question");
			await signIn.answer({ prompt: asked.prompt!.prompt, value: "test-key" }, ctx);
			await until(signIn.attempt, (now) => now?.status === "done", ctx);
			const things = await thingsStore(server.host, ctx);
			return things.make(
				{ kind, workspace, name, input: { attempt }, by: { kind: "person", person: person.person } },
				ctx,
			);
		},
		context,
		{ principal: person },
	);
}
