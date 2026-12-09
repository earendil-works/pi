// The project workspace kind on the server (`pi.coding.project`, target §8): its `making` resolves the
// project's start (the machine asked, else this device's; the model asked, else the nearest defaults' above; the rest
// copied from those defaults) and answers it as one fixed `pi.sessions.defaults` thing, "Session defaults",
// made in the project's own commit, so a session made in the project starts in its folder (R41's preset) and its Edit
// holders change it there; with it the prompt plugin's "Project rules", empty, a starter thing people write in or
// delete. The maker must still use that machine at the commit, and the model must be one a new session's agents there
// are offered.

import {
	type Ctx,
	type FacetHost,
	forbidden,
	InstructionsKind,
	type P4Principal,
	SessionDefaultsKind,
	type ThingId,
	ThisDevice,
} from "@earendil-works/p4/v1";
import {
	callerOf,
	checkMachine,
	machineAnswer,
	machineTick,
	OneThing,
	type Requirement,
	Things,
	workspaceServer,
} from "@earendil-works/p4/v1/server";
import { nearestDefaults } from "../sessions/defaults.ts";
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
				...(model === null ? [] : [{ kind: "model", workspace: parent, model } satisfies Requirement]),
			];
			const defaults = {
				model,
				location: { machine, folder: input.folder },
				shared: above.shared,
				opensWith: above.opensWith,
			};
			return {
				// A private make is one commit: no row from above ever sees it.
				private: input.private ?? false,
				requires,
				things: [
					{ kind: SessionDefaultsKind, name: "Session defaults", input: { defaults }, fixed: true },
					{ kind: InstructionsKind, name: "Project rules", input: {}, fixed: false },
				],
			};
		},
	});
}

/**
 * This device's machine (Pi's `pi.environments.this-device`), refused when there is none to start a
 * project on.
 */
async function thisDevice(ctx: Ctx<P4Principal>): Promise<ThingId> {
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device === "") throw forbidden("coding: no machine for the project", { message: messages.message("noMachine") });
	return device;
}
