// The policy part of the prompt plugin's switch kinds (AGENTS.md files, skills, prompt templates; target §4 "Policy"):
// Pi's seeded thing takes its switches from the files, read and written through the kind's own store, and a lock there
// withholds Edit; each store write sets the switches given and hands the lock check what it changes. A switch's file
// form is its stored one (a boolean), so nothing is converted.

import type { Ctx, PiRoamPrincipal, Schema, ThingId } from "@earendil-works/pi-roam/v1";
import type { Applied, FieldValues, PolicyHooks } from "@earendil-works/pi-roam/v1/server";

/** A switch a store write changes: what it held and what it is set to (`checkLocks`' change). */
export type SwitchChange = { readonly field: string; readonly from: boolean; readonly to: boolean };

/**
 * The policy part of a switch kind whose things' switches are `fields`: `read` answers a thing's switches as stored now,
 * `apply` writes those given in one store write (`write`, which checks the lock in its commit).
 */
export function switchesPolicy<T extends ThingId, F extends Record<string, Schema<boolean>>>(
	fields: F,
	read: (thing: T, ctx: Ctx<PiRoamPrincipal>) => Promise<FieldValues<F>>,
	write: (thing: T, switches: Partial<FieldValues<F>>, ctx: Ctx<PiRoamPrincipal>) => Promise<unknown>,
): PolicyHooks<unknown, T, undefined, F> {
	return {
		value: {
			fields,
			read,
			apply: async (thing, switches, ctx) => {
				await write(thing, switches, ctx);
				// Every switch given went in the one write.
				return Object.fromEntries(Object.keys(switches).map((field) => [field, WRITTEN])) as {
					readonly [K in keyof F]?: Applied;
				};
			},
		},
		lock: { withholds: ["edit"] },
	};
}

/** That `apply` wrote a field. */
const WRITTEN: Applied = { kind: "written" };

/** Sets on `draft` (a store write's draft of a thing's switches) those `given` sets; answers each change. */
export function setSwitches<S extends Record<string, boolean>>(draft: S, given: Partial<S>): SwitchChange[] {
	const changes: SwitchChange[] = [];
	for (const [field, to] of Object.entries(given)) {
		if (to === undefined) continue;
		changes.push({ field, from: draft[field]!, to });
		// `given`'s keys are `S`'s: its schema (the store's `SomeSwitches`) checked them.
		(draft as Record<string, boolean>)[field] = to;
	}
	return changes;
}
