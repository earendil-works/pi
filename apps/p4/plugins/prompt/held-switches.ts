// The switches of the skills or prompt templates thing in effect for a session's agents, read on the worker from what
// they hold at the moment a send needs them (a skill mention's expansion, a template's fill): both kinds are `override`
// kinds, so the nearest held applies (the holding lists a slot's things nearest last). None held, or none the agents
// may read: no switches, so nothing is offered.

import { type NativeWatchable, type Reference, withTicks } from "@earendil-works/p4/v1";
import type { Holding } from "@earendil-works/p4/v1/worker/harness";
import type { SkillsKind, TemplatesKind } from "./contract.ts";
import type { Switches } from "./offered.ts";

/** The switches of the nearest thing of `kind` in `held`; `undefined` when none is held or it can't be read. */
export function heldSwitches(
	held: NativeWatchable<Holding | undefined | null>,
	kind: typeof SkillsKind | typeof TemplatesKind,
): Switches | undefined {
	// The holding gives a kind's slot only things of that kind: of its contract (both kinds' contracts are one shape).
	const nearest = held.value?.things.get(kind.name)?.at(-1)?.ref as Reference<typeof SkillsKind.contract> | undefined;
	const read = nearest === undefined ? undefined : withTicks(nearest, "read");
	return read === undefined ? undefined : { user: read.user.value, project: read.project.value };
}
