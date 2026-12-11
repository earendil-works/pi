// What the agent thing's choices check beyond the tick that gives them (target §9, "Models and locations: one writer"):
// a model the session's model providers offer (`listOffers` of `SessionModels` of the session's own agents, held as the
// server, as the things layer's `model` requirement asks it of a new session's agents), and a move the machine
// rule allows, to the caller and to the session's agents (Work there). Both run before the write's transaction; a
// cleared choice (`null`) checks nothing.

import {
	type Caller,
	type Ctx,
	forbidden,
	type Host,
	type Location,
	type ModelChoice,
	type P4Principal,
	type SessionId,
	SessionModels,
} from "@earendil-works/p4/v1";
import { checkMachine, listOffers, machineAnswer, Things } from "@earendil-works/p4/v1/server";
import { messages } from "./messages.ts";

/**
 * Refuses `model` (`forbidden`, `modelNotOffered`) unless session `session`'s model providers offer it now, asked as
 * the server on `host` (the server's).
 */
export async function checkModel(
	host: Host<P4Principal>,
	session: SessionId,
	model: ModelChoice,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const offered = await host.root(
		async (server) =>
			listOffers(await server.get(SessionModels, { workspace: session, agents: "own" }), model, server),
		ctx,
	);
	if (!offered) {
		throw forbidden(`sessions: model ${model.model} of ${model.provider} is not offered to session ${session}`, {
			message: messages.message("modelNotOffered"),
		});
	}
}

/**
 * Refuses a move of session `session`'s conversation to `location` unless the machine rule allows its machine there to
 * `caller` (`checkMachine`: a person's Use, an agent's Work) and to the session's agents (Work), each by its answer in
 * the session; a thing that is no machine is not available.
 */
export async function checkMove(
	session: SessionId,
	location: Location,
	caller: Caller,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const things = await ctx.get(Things, {});
	checkMachine(location.machine, caller, await machineAnswer(things, session, location.machine, caller, ctx));
	const agents: Caller = { kind: "agent", session };
	checkMachine(location.machine, agents, await machineAnswer(things, session, location.machine, agents, ctx));
}
