// Where a new session starts (R41, target §9): an explicit location if the maker may use its machine (else the make is
// refused), placed there (`placedLocation`: the folder as the machine spells it; a missing one refuses the make); a
// preset from the defaults (a location, on a machine that still exists and the maker may use); else This device's home
// if the maker may use This device (an asked or stored `null` included); else nowhere. Server code making a session
// takes the location it gives (placed too: a machine not there refuses), else the preset if its machine still exists,
// else This device's home. "May use" is the machine rule (`checkMachine`, `machineAvailable`: a person needs Use, an
// agent Work), judged in the parent, and the make's commit checks it again (`requires`): a maker who lost it meanwhile
// makes nothing. The home is the machine's own (`machineHome`, through the keeper's connection), resolved here, at the
// make: a connect that fails refuses the make rather than start a session nowhere; This device's kind with no connector
// on the server (no home to reach) starts it nowhere, as with no machine.

import type { Caller, Ctx, IdOf, P4Principal, Source, ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import { ThisDevice } from "@earendil-works/p4/v1/environments";
import type { Location } from "@earendil-works/p4/v1/harness";
import { callerOf, OneThing, type Requirement, Things } from "@earendil-works/p4/v1/server";
import {
	checkMachine,
	machineAnswer,
	machineAvailable,
	machineHome,
	machineTick,
	placedLocation,
} from "@earendil-works/p4/v1/server/environments";
import type { LocationInputOrNull, LocationOrNull, StartLocation } from "./contract.ts";

/** What a session's making asks: its parent, the location the form asked (absent: left out), the preset, its maker. */
export type StartAsked = {
	readonly parent: WorkspaceId;
	readonly asked: LocationInputOrNull | undefined;
	readonly preset: LocationOrNull;
	readonly by: Source;
};

/** Where the session starts, and what must still hold at its make's commit (the maker's tick on that machine). */
export type Started = { readonly location: StartLocation; readonly requires: readonly Requirement[] };

/** Starting nowhere: no machine the maker may use, so nothing to require. */
const NOWHERE: Started = { location: { kind: "nowhere" }, requires: [] };

/** Resolves where a session made in `parent` by `by` starts (see the file's head), as R41's table says. */
export async function startLocation(
	{ parent, asked, preset, by }: StartAsked,
	ctx: Ctx<P4Principal>,
): Promise<Started> {
	const caller = callerOf(by);
	const things = await ctx.get(Things, {});
	const answerOn = (machine: ThingId) => machineAnswer(things, parent, machine, caller, ctx);
	if (asked !== undefined && asked !== null) {
		// Server code's location is taken as it is; anyone else's must pass the machine rule there.
		if (caller.kind !== "server") checkMachine(asked.machine, caller, await answerOn(asked.machine));
		return at(await placedLocation(parent, asked, ctx), requirementsOn(parent, asked.machine, caller));
	}
	if (asked === undefined && preset !== null) {
		const answer = await answerOn(preset.machine);
		if (answer !== undefined && machineAvailable(caller, answer))
			return at(preset, requirementsOn(parent, preset.machine, caller));
	}
	// The one thing of This device's kind (`""`: none now), so a machine.
	const device = (await ctx.get(OneThing, { kind: ThisDevice.name })).thing.value as IdOf<typeof ThisDevice>;
	if (device !== "") {
		const answer = await answerOn(device);
		if (answer !== undefined && machineAvailable(caller, answer)) {
			const home = await machineHome(parent, device, ctx);
			if (home !== null) return at({ machine: device, folder: home }, requirementsOn(parent, device, caller));
		}
	}
	return NOWHERE;
}

/** Starting at `location`, with `requires`. */
function at(location: Location, requires: readonly Requirement[]): Started {
	return { location: { kind: "at", location }, requires };
}

/** The maker's machine tick on `machine` in `parent` at the make's commit: none for server code (it always may). */
function requirementsOn(parent: WorkspaceId, machine: ThingId, caller: Caller): readonly Requirement[] {
	const tick = machineTick(caller);
	return tick === undefined ? [] : [{ kind: "answer", workspace: parent, thing: machine, caller, tick }];
}
