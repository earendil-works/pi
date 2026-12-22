// What the agent thing's choices check beyond the tick that gives them (target §9): an offered model, an allowed move.
// A move must be allowed by the machine rule to the caller and to the session's agents (Work there). They run before
// the write's transaction. A move is placed on its machine: the folder as the machine spells it is the one the write
// stores.

import {
	type Caller,
	type Ctx,
	forbidden,
	type Host,
	type PiRoamPrincipal,
	type SessionId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import type { Location, LocationInput, ModelChoice } from "@earendil-works/pi-roam/v1/harness";
import { SessionModels } from "@earendil-works/pi-roam/v1/providers";
import { type Requirement, Things } from "@earendil-works/pi-roam/v1/server";
import { checkMachine, machineAnswer, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import { listOffers } from "@earendil-works/pi-roam/v1/server/providers";
import { messages } from "./messages.ts";

/**
 * Refuses `model` (`forbidden`, `modelNotOffered`) unless session `session`'s model providers offer it now, asked as
 * the server on `host` (the server's).
 */
export async function checkModel(
	host: Host<PiRoamPrincipal>,
	session: SessionId,
	model: ModelChoice,
	ctx: Ctx<PiRoamPrincipal>,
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
 * The `check` requirement of a make whose new session's agents in `workspace` run `model` (target §8): just before the
 * commit, as the server, it refuses the make (`forbidden`, `modelNotOfferedHere`) unless `SessionModels` of a new
 * session's agents there lists its model provider and that offers the model; the thinking level is not checked (the
 * held provider clamps it as it sends a request).
 */
export function modelOfferedCheck(workspace: WorkspaceId, model: ModelChoice): Requirement {
	return {
		kind: "check",
		check: async (ctx) => {
			if (await listOffers(await ctx.get(SessionModels, { workspace, agents: "new" }), model, ctx)) return;
			throw forbidden(`sessions: model ${model.model} of ${model.provider} is not offered in ${workspace}`, {
				message: messages.message("modelNotOfferedHere"),
			});
		},
	};
}

/**
 * The location a move of session `session`'s conversation to `location` (as typed) stores: refused unless the machine
 * rule allows its machine there to `caller` (`checkMachine`: a person's Use, an agent's Work) and to the session's
 * agents (Work), each by its answer in the session (a thing that is no machine is not available); then placed on that
 * machine (`placedLocation`: refused when the folder is missing or the machine can't be reached).
 */
export async function placedMove(
	session: SessionId,
	location: LocationInput,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Location> {
	const things = await ctx.get(Things, {});
	checkMachine(location.machine, caller, await machineAnswer(things, session, location.machine, caller, ctx));
	const agents: Caller = { kind: "agent", session };
	checkMachine(location.machine, agents, await machineAnswer(things, session, location.machine, agents, ctx));
	return placedLocation(session, location, ctx);
}
