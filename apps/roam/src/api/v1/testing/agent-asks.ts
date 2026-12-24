// An open request of a session's agent, for a test of what draws, lists or answers one (`agentAsks`, `/v1/testing`): it
// is raised where every agent's request is, as the session's worker raises it.

import { randomInt } from "node:crypto";
import {
	type Context,
	type Host,
	type JsonValue,
	type PiRoamPrincipal,
	type RequestId,
	type RequestType,
	type SessionId,
	SessionRequestWrites,
} from "@earendil-works/pi-roam/v1";
import { ROOT_CONVERSATION } from "./test-ids.ts";

/**
 * Has `session`'s main agent ask a request of `type` in its session, on `host`, a test server's (in a component test's
 * `.node.ts`: `caseServer().host`). The type is one its plugin registered and lets agents ask (`workerRaise`). Answers
 * the request once it is open; whoever may answer it does so through the page or `Request`.
 */
export async function agentAsks<I, A>(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	type: RequestType<I, A>,
	{ input, why }: { readonly input: I; readonly why: string },
	context: Context,
): Promise<RequestId> {
	const { request } = await host.root(
		async (ctx) =>
			(await ctx.get(SessionRequestWrites, { session })).raise(
				{
					type: type.name,
					// What a schema types is JSON, which TypeScript can't say; the type's schema checks it as it is raised.
					input: input as JsonValue,
					why,
					origin: { conversation: ROOT_CONVERSATION, toolCall: "ask" },
					// One of its own, far from those the session's agents count from 1: under one it knows, the server
					// answers the request there is.
					invocation: String(randomInt(2 ** 40, 2 ** 48 - 1)),
				},
				ctx,
			),
		context,
		{ principal: { kind: "worker", session } },
	);
	return request;
}
