// Where a new session starts (target §9): an explicit choice, else a usable preset from the defaults, else a scratch
// folder on This device, else nowhere. "May use" a machine is judged in the parent and checked again at the make's
// commit (`requires`): a maker who lost it meanwhile makes nothing. A scratch folder is made at the make, named by the
// session's id, before its commit: a connect or a make of the folder that fails refuses the make rather than start a
// session nowhere, and a make refused later leaves its folder (nothing ever removes a scratch folder).

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	type IdOf,
	invalid,
	type PiRoamPrincipal,
	type Source,
	type ThingId,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId, ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import type { Location } from "@earendil-works/pi-roam/v1/harness";
import { callerOf, OneThing, type Requirement, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineRules, machineScratch, placedLocation } from "@earendil-works/pi-roam/v1/server/environments";
import type { LocationChoiceInputOrNull, LocationChoiceOrNull, StartLocation } from "./contract.ts";
import { messages } from "./messages.ts";

/**
 * What a session's making asks: its parent, the new session (its scratch folder's name), the choice the form asked
 * (absent: left out), the preset, its maker.
 */
export type StartAsked = {
	readonly parent: WorkspaceId;
	readonly session: WorkspaceId;
	readonly asked: LocationChoiceInputOrNull | undefined;
	readonly preset: LocationChoiceOrNull;
	readonly by: Source;
};

/** Where the session starts, and what must still hold at its make's commit (the maker's tick on that machine). */
export type Started = { readonly location: StartLocation; readonly requires: readonly Requirement[] };

/** Starting nowhere: no machine the maker may use, so nothing to require. */
const NOWHERE: Started = { location: { kind: "nowhere" }, requires: [] };

/** Resolves where a session made in `parent` by `by` starts (see the file's head). */
export async function startLocation(
	{ parent, session, asked, preset, by }: StartAsked,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Started> {
	const caller = callerOf(by);
	const things = await ctx.get(Things, {});
	const usable = async (machine: ThingId) => {
		const answer = await things.answerOf({ workspace: parent, thing: machine, callerKey: callerKeyOf(caller) }, ctx);
		// No machine there now, also while the environments plugin is off: nothing to ask its rule, which isn't there.
		if (answer?.implements !== Machine.name) return false;
		const rules = await ctx.registry(MachineRules);
		return (await rules.value.decide({ workspace: parent, machine, caller }, ctx)).kind === "use";
	};
	if (asked !== undefined && asked !== null) {
		const machine = asked.kind === "folder" ? asked.location.machine : asked.machine;
		// Server code's choice is taken as it is; anyone else's must pass the machine rule there.
		if (caller.kind !== "server") {
			const rules = await ctx.registry(MachineRules);
			await rules.value.check({ workspace: parent, machine, caller }, ctx);
		}
		const requires = await requirementsOn(parent, machine, caller, ctx);
		if (asked.kind === "folder") return at(await placedLocation(parent, asked.location, ctx), requires);
		const started = await scratchOn(parent, machine, session, requires, ctx);
		if (started === undefined) throw noMachine(machine);
		return started;
	}
	if (asked === undefined && preset !== null) {
		const machine = preset.kind === "folder" ? preset.location.machine : preset.machine;
		if (await usable(machine)) {
			const requires = await requirementsOn(parent, machine, caller, ctx);
			if (preset.kind === "folder") return at(preset.location, requires);
			const started = await scratchOn(parent, machine, session, requires, ctx);
			if (started !== undefined) return started;
		}
	}
	// The one thing of This device's kind (`""`: none now), so a machine.
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as IdOf<typeof ThisDevice>;
	if (device !== "" && (await usable(device))) {
		const started = await scratchOn(parent, device, session, await requirementsOn(parent, device, caller, ctx), ctx);
		if (started !== undefined) return started;
	}
	return NOWHERE;
}

/** Starting at `location`, with `requires`. */
function at(location: Location, requires: readonly Requirement[]): Started {
	return { location: { kind: "at", location }, requires };
}

/**
 * Starting in a new scratch folder named `session` on `machine` (made now), with `requires`; `undefined` when the
 * machine isn't there or has no connector.
 */
async function scratchOn(
	parent: WorkspaceId,
	machine: MachineId,
	session: WorkspaceId,
	requires: readonly Requirement[],
	ctx: Ctx<PiRoamPrincipal>,
): Promise<Started | undefined> {
	const folder = await machineScratch(parent, machine, session, ctx);
	return folder === null ? undefined : { location: { kind: "scratch", location: { machine, folder } }, requires };
}

/** The refusal of a scratch folder asked on machine `machine`, which isn't there. */
function noMachine(machine: MachineId) {
	return invalid("args", `sessions: machine ${machine} isn't there, so no scratch folder can be made on it`, {
		message: messages.message("scratchNoMachine"),
	});
}

/** The maker's machine tick on `machine` in `parent` at the make's commit: none for server code (it always may). */
async function requirementsOn(
	workspace: WorkspaceId,
	machine: ThingId,
	caller: Caller,
	ctx: Ctx<PiRoamPrincipal>,
): Promise<readonly Requirement[]> {
	return (await ctx.registry(MachineRules)).value.requirements({ workspace, machine, caller });
}
