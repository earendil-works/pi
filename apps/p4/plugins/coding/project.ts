// The project workspace kind on the server (`pi.coding.project`, target §8): its `making` resolves the
// project's start (the machine asked, else this device's, its folder placed there: the machine's spelling, a missing
// one refused; the model asked, else the nearest defaults' above; the rest
// copied from those defaults) and answers it as one fixed `pi.sessions.defaults` thing, "Session defaults",
// made in the project's own commit, so a session made in the project starts in its folder (R41's preset) and its Edit
// holders change it there: the one thing a project comes with. The maker must still use that machine at the commit,
// and the model must be one a new session's agents there are offered.

import { type Ctx, type FacetHost, forbidden, type P4Principal } from "@earendil-works/p4/v1";
import { type MachineId, ThisDevice } from "@earendil-works/p4/v1/environments";
import { callerOf, OneThing, type Requirement, Things, workspaceServer } from "@earendil-works/p4/v1/server";
import { checkMachine, machineAnswer, machineTick, placedLocation } from "@earendil-works/p4/v1/server/environments";
import { modelOfferedCheck, nearestDefaults } from "@earendil-works/p4/v1/server/sessions";
import { SessionDefaultsKind } from "@earendil-works/p4/v1/sessions";
import { Project } from "./contract.ts";
import { messages } from "./messages.ts";

/** Serves the project workspace kind on `host`. */
export function serveProject(host: FacetHost<P4Principal>): void {
	workspaceServer(host, Project, {
		making: async ({ parent, input, by }, ctx) => {
			const above = await nearestDefaults(parent, ctx);
			const machine = input.machine ?? (await thisDevice(ctx));
			const caller = callerOf(by);
			// Server code may name any machine; anyone else must pass the machine rule there, now and at the commit.
			if (caller.kind !== "server")
				checkMachine(machine, caller, await machineAnswer(await ctx.get(Things, {}), parent, machine, caller, ctx));
			const tick = machineTick(caller);
			const model = input.model !== undefined ? input.model : above.model;
			const requires: Requirement[] = [
				...(tick === undefined
					? []
					: [{ kind: "answer", workspace: parent, thing: machine, caller, tick } satisfies Requirement]),
				...(model === null ? [] : [modelOfferedCheck(parent, model)]),
			];
			const defaults = {
				model,
				// Placed in the parent: the fixed Defaults, made in this commit, can't reach the machine from the project.
				location: await placedLocation(parent, { machine, folder: input.folder }, ctx),
				shared: above.shared,
				opensWith: above.opensWith,
			};
			return {
				// A private make is one commit: no row from above ever sees it.
				private: input.private ?? false,
				requires,
				things: [{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true }],
			};
		},
	});
}

/**
 * This device's machine (Pi's `pi.environments.this-device`), refused when there is none to start a
 * project on.
 */
async function thisDevice(ctx: Ctx<P4Principal>): Promise<MachineId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("coding: no machine for the project", { message: messages.message("noMachine") });
	// This device's one thing implements the machine interface.
	return device as MachineId;
}
