// Where a new session starts (R41, target §9): an explicit location if the maker may use its machine (else the make is
// refused); a preset from the defaults (a location with a folder, on a machine that still exists and the maker may
// use); else a folder of its own on this device's machine if the maker may use it; else nowhere. Server code making a
// session takes the location it gives as it is, else the preset if its machine still exists, else its own folder.
// "May use" is the machine rule (a person needs Use, an agent Work: the environments plugin's), judged in the parent,
// and the make's commit checks it again (`requires`): a maker who lost it meanwhile makes nothing.

import type { Ctx, Location, P4Principal, Source } from "@earendil-works/p4/v1";
import { callerOf, OneThing, Things } from "@earendil-works/p4/v1/server";
import { callerKeyOf } from "../things/contract.ts";
import type { Requirement } from "../things/requires.ts";
import type { LocationOrNull, StartLocation } from "./contract.ts";

/** This device's machine kind (the environments plugin's `one` thing: what a session's own folder is on). */
const THIS_DEVICE = "environments.this-device";

/** The machine interface: what a location's machine implements. */
const MACHINE = "environments.machine";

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
	/** The machine rule's tick for the maker on `machine` in the parent: `undefined` when not a machine or not usable. */
	const usable = async (machine: string) => {
		const tick = caller.kind === "person" ? "use" : caller.kind === "agent" ? "work" : undefined;
		const answer = await things.answerOf({ workspace: parent, thing: machine, caller: callerKeyOf(caller) }, ctx);
		if (caller.kind === "server") return answer?.implements === MACHINE ? { tick } : undefined;
		return answer?.implements === MACHINE && tick !== undefined && answer.ticks.includes(tick) ? { tick } : undefined;
	};
	/** Starting at `location`, its machine's tick required at the commit (none for server code). */
	const at = (location: Location, tick: string | undefined): Started => ({
		location: { kind: "at", location },
		requires:
			tick === undefined ? [] : [{ kind: "answer", workspace: parent, thing: location.machine, caller, tick }],
	});
	if (asked !== undefined && asked !== null) {
		const rule = await usable(asked.machine);
		if (caller.kind === "server" || rule !== undefined) return at(asked, rule?.tick);
		throw refusedMachine(asked.machine);
	}
	if (asked === undefined && preset !== null && preset.folder !== "") {
		const rule = await usable(preset.machine);
		if (rule !== undefined) return at(preset, rule.tick);
	}
	const device = (await ctx.get(OneThing, { kind: THIS_DEVICE })).thing.value;
	if (device !== "") {
		const rule = await usable(device);
		if (rule !== undefined) {
			return {
				location: { kind: "ownFolder", machine: device },
				requires:
					rule.tick === undefined
						? []
						: [{ kind: "answer", workspace: parent, thing: device, caller, tick: rule.tick }],
			};
		}
	}
	return { location: { kind: "nowhere" }, requires: [] };
}

/** The refusal of a location on a machine the maker may not use there (or no machine there). */
function refusedMachine(machine: string): Error {
	return new Error(`sessions: the maker may not use machine ${machine} here`);
}
