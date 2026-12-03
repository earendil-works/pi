// Where a new session starts (R41, target §9): an explicit location if the maker may use its machine (else the make is
// refused); a preset from the defaults (a location, on a machine that still exists and the maker may use); else a
// folder of its own on this device's machine if the maker may use it; else nowhere. Server code making a session takes
// the location it gives as it is, else the preset if its machine still exists, else its own folder. "May use" is the
// machine rule (`checkMachine`, `machineAvailable`: a person needs Use, an agent Work), judged in the parent, and the
// make's commit checks it again (`requires`): a maker who lost it meanwhile makes nothing.

import {
	type Caller,
	type Ctx,
	type Location,
	MachineV1,
	type P4Principal,
	type Source,
	ThisDevice,
} from "@earendil-works/p4/v1";
import {
	callerOf,
	checkMachine,
	machineAvailable,
	machineTick,
	OneThing,
	type Requirement,
	Things,
} from "@earendil-works/p4/v1/server";
import { callerKeyOf } from "../things/contract.ts";
import type { LocationOrNull, StartLocation } from "./contract.ts";

/** What a session's making asks: its parent, the location the form asked (absent: left out), the preset, its maker. */
export type StartAsked = {
	readonly parent: string;
	readonly asked: LocationOrNull | undefined;
	readonly preset: LocationOrNull;
	readonly by: Source;
};

/** Where the session starts, and what must still hold at its make's commit (the maker's tick on that machine). */
export type Started = { readonly location: StartLocation; readonly requires: readonly Requirement[] };

/** Resolves where a session made in `parent` by `by` starts (see the file's head), as R41's table says. */
export async function startLocation(
	{ parent, asked, preset, by }: StartAsked,
	ctx: Ctx<P4Principal>,
): Promise<Started> {
	const caller = callerOf(by);
	const things = await ctx.get(Things, {});
	/** The maker's answer on `machine` in the parent, as the machine rule reads it: none when it is no machine there. */
	const answerOn = async (machine: string) => {
		const answer = await things.answerOf({ workspace: parent, thing: machine, caller: callerKeyOf(caller) }, ctx);
		return answer !== null && answer.implements === MachineV1.name ? answer : undefined;
	};
	/** The maker's machine tick on `machine`, required at the commit (none for server code). */
	const requires = (machine: string) => requirementsOn(parent, machine, caller);
	if (asked !== undefined && asked !== null) {
		// Server code's location is taken as it is; anyone else's must pass the machine rule there.
		if (caller.kind !== "server") checkMachine(asked.machine, caller, await answerOn(asked.machine));
		return at(asked, requires(asked.machine));
	}
	if (asked === undefined && preset !== null) {
		const answer = await answerOn(preset.machine);
		if (answer !== undefined && machineAvailable(caller, answer)) return at(preset, requires(preset.machine));
	}
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value;
	if (device !== "") {
		const answer = await answerOn(device);
		if (answer !== undefined && machineAvailable(caller, answer)) {
			return { location: { kind: "ownFolder", machine: device }, requires: requires(device) };
		}
	}
	return { location: { kind: "nowhere" }, requires: [] };
}

/** Starting at `location`, with `requires`. */
function at(location: Location, requires: readonly Requirement[]): Started {
	return { location: { kind: "at", location }, requires };
}

/** The maker's machine tick on `machine` in `parent` at the make's commit: none for server code (it always may). */
function requirementsOn(parent: string, machine: string, caller: Caller): readonly Requirement[] {
	const tick = machineTick(caller);
	return tick === undefined ? [] : [{ kind: "answer", workspace: parent, thing: machine, caller, tick }];
}
