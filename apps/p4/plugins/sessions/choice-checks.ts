// What the agent thing's choices check beyond the tick that gives them (target §9, "Models and locations: one writer"):
// a model the session's model providers offer (`SessionModels { session }`, held as the server until complete, then
// the chosen provider's rows: as the things layer's `model` requirement asks `NewSessionModels`), and a move the machine
// rule allows, to the caller and to the session's agents (Work there). Both run before the write's transaction; a
// cleared choice (`null`) checks nothing.

import {
	type Caller,
	type Ctx,
	forbidden,
	type Host,
	type Location,
	MachineV1,
	type ModelChoice,
	ModelProviderModels,
	type P4Principal,
	SessionModels,
	until,
} from "@earendil-works/p4/v1";
import { checkMachine, Things } from "@earendil-works/p4/v1/server";
import { callerKeyOf } from "../things/contract.ts";
import { messages } from "./messages.ts";

/**
 * Refuses `model` (`forbidden`, `modelNotOffered`) unless session `session`'s model providers offer it now, asked as
 * the server on `host` (the server's).
 */
export async function checkModel(
	host: Host<P4Principal>,
	session: string,
	model: ModelChoice,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const offered = await host.root(async (server) => {
		const list = await server.get(SessionModels, { session });
		await until(list.complete, (complete) => complete, server);
		if (!list.providers.value.includes(model.provider)) return false;
		// The rows are sent only while followed: one look, then let go.
		const rows = await (await server.get(ModelProviderModels, { provider: model.provider })).models.watch(server);
		const listed = rows.value.some(({ id }) => id === model.model);
		await rows.stop();
		return listed;
	}, ctx);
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
	session: string,
	location: Location,
	caller: Caller,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const things = await ctx.get(Things, {});
	const answerOf = async (who: Caller) => {
		const answer = await things.answerOf(
			{ workspace: session, thing: location.machine, caller: callerKeyOf(who) },
			ctx,
		);
		return answer !== null && answer.implements === MachineV1.name ? answer : undefined;
	};
	checkMachine(location.machine, caller, await answerOf(caller));
	const agents: Caller = { kind: "agent", session };
	checkMachine(location.machine, agents, await answerOf(agents));
}
