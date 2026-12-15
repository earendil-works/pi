// The nearest session defaults at or above a workspace, on the page, or why they aren't known.
// `useThings`' rows come nearest last (target §14): the nearest is the last row not hidden, as the server's
// `nearestDefaults` reads it.

import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { useThing, useThings } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type SessionDefaults, type SessionDefaultsId, SessionDefaultsKind } from "./contract.ts";

/**
 * The nearest defaults as the page has them: loading; failed (the place's list or the defaults' hold); ready with their
 * values and the thing holding them (where they are changed: the command menu's default model and location),
 * `undefined` when there are none at or above the place or none the reader may read (a person let in on a defaults
 * thing reads it: Read, or Edit with it; one not let in gets no values; nor does one refused the place's list).
 */
export type NearestDefaults =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| {
			readonly kind: "ready";
			readonly defaults: SessionDefaults | undefined;
			readonly thing: SessionDefaultsId | undefined;
	  };

/** What the nearest defaults are read for: their values (Read's). */
const DEFAULTS = ["defaults"] as const;

const LOADING = { kind: "loading" } as const;
const NONE = { kind: "ready", defaults: undefined, thing: undefined } as const;

/** The nearest defaults at or above `workspace` (see `NearestDefaults`). */
export function useNearestDefaults(workspace: WorkspaceId): NearestDefaults {
	const listed = useThings(workspace, { kind: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const thing = row === undefined ? undefined : idOf(SessionDefaultsKind, row);
	const hold = useThing(SessionDefaultsKind, workspace, thing, DEFAULTS);
	const defaults = hold.kind === "ready" ? hold.held.data.defaults : undefined;
	const waiting = hold.kind === "ready" ? undefined : hold;
	// The list's state but ready: a ready list's change of other rows changes no answer.
	const listing = listed.kind === "ready" ? undefined : listed;
	return useMemo((): NearestDefaults => {
		switch (listing?.kind) {
			case "loading":
				return LOADING;
			// The place's list unavailable: none the reader may read.
			case "unavailable":
				return NONE;
			case "failed":
				return listing;
		}
		if (thing === undefined) return NONE;
		if (waiting === undefined) return { kind: "ready", defaults, thing };
		switch (waiting.kind) {
			case "loading":
				return LOADING;
			case "failed":
				return waiting;
			// Not let in on the defaults thing: no values for this reader, as when there are none.
			case "unavailable":
				return NONE;
		}
	}, [listing, thing, waiting, defaults]);
}
