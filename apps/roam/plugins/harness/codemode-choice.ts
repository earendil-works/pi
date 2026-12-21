// Whether the session's agents get code mode, and a script's default output budget, as the nearest code mode thing
// held gives it (target §6): on, with its budget, only while that thing's reference gives the agents Use and switches
// code mode on; none held (a quiet place, or Pi's hidden), no Use, or its reference gone: off. A reference only
// `loading` (a link down a moment, a reload) keeps its last values. Read at each use (each request's selection, each
// script's start), so a flip applies from the next request.

import { withTicks } from "@earendil-works/pi-roam/v1";
import { CodemodeKind } from "./codemode-kind.ts";
import type { Holding } from "./contract.worker.ts";
import type { HeldThing } from "./harness-part.ts";

/** Code mode for the agents: on with a script's default output budget, or off. */
export type CodemodeChoice = { readonly kind: "on"; readonly maxOutputTokens: number } | { readonly kind: "off" };

/** No code mode. */
export const CODEMODE_OFF: CodemodeChoice = { kind: "off" };

/** Code mode as the nearest code mode thing of `holding` (the one the parts were given) gives it now. */
export function codemodeIn(holding: Holding | undefined): CodemodeChoice {
	// The holding lists a kind's slot with things of that kind only.
	const nearest = holding?.things.get(CodemodeKind.name)?.at(-1) as HeldThing<typeof CodemodeKind> | undefined;
	if (nearest === undefined) return CODEMODE_OFF;
	const state = nearest.ref.state.value.kind;
	const use = state === "live" || state === "loading" ? withTicks(nearest.ref, "use") : undefined;
	if (use === undefined || !use.enabled.value) return CODEMODE_OFF;
	return { kind: "on", maxOutputTokens: use.maxOutputTokens.value };
}
