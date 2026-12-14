// Where an agent asks to work (target §9, "Models and locations: one writer"): a full folder path and a machine by its
// id or by a name exactly one machine of the session has (left out: the one the conversation works on now), as the
// agents' tools take it (`pi__sessions__session__edit`, the subagent tool's spawn and configure; `/v1/worker`), and its
// resolution to a `LocationInput` with the machine's name. The server's checks decide the rest (Work there), and the
// server places the folder on its machine at the write: what is stored is the machine's spelling, not the agent's.

import {
	type Ctx,
	invalid,
	nul,
	obj,
	opt,
	type P4Principal,
	type Static,
	str,
	TypedPath,
	union,
} from "@earendil-works/p4/v1";
import { Machines } from "@earendil-works/p4/v1/environments";
import type { Location, LocationInput } from "@earendil-works/p4/v1/harness";
import type { SessionObjects } from "@earendil-works/p4/v1/worker/harness";

/** Where an agent asks to work: a full path and a machine's id or name (left out: the one it works on); `null`: nowhere. */
export const PlaceInput = union([obj({ folder: TypedPath, machine: opt(str({ min: 1, max: 200 })) }), nul()]);

/** Where an agent asks to work (see `PlaceInput`). */
export type PlaceInput = Static<typeof PlaceInput>;

/**
 * The location `to` names in session `here`, with its machine's name: its machine by id or by a name exactly one
 * machine of the session has, else the one `now` is on; refused (`invalid`) when it names none or several, or none is
 * given and the conversation works nowhere.
 */
export async function placeOf(
	here: SessionObjects["here"],
	to: NonNullable<PlaceInput>,
	now: Location | null,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly location: LocationInput; readonly name: string }> {
	// A list: followed for one look, then let go.
	const watch = await (await ctx.get(Machines, { workspace: here.info.value.workspace })).machines.watch(ctx);
	await watch.stop();
	const rows = watch.value.rows;
	const wanted = to.machine ?? now?.machine;
	if (wanted === undefined)
		throw invalid("args", "sessions: you work nowhere now: give `location.machine` (an id or a name)");
	const byId = rows.find((row) => row.machine === wanted);
	const named = byId === undefined ? rows.filter((row) => row.name === wanted) : [byId];
	if (named.length !== 1)
		throw invalid(
			"args",
			named.length === 0
				? `sessions: no machine here is named or has the id "${wanted}"`
				: `sessions: ${named.length} machines here are named "${wanted}": give its id`,
		);
	const { machine, name } = named[0]!;
	// A full path the schema checked: the server's checks and its placing decide the rest.
	return { location: { machine, folder: to.folder }, name };
}
