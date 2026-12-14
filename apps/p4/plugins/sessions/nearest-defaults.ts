// The nearest session defaults at or above a workspace, on the page (target §14: `useThings`' rows come nearest last;
// the nearest is the last row not hidden there, as the server's `nearestDefaults` reads it): their values while the
// reader may read them, or why they aren't known (loading, the list or the defaults' hold failed). What
// a make form prefills from (the defaults' own make step, the coding app's start screen and `ProjectMake`), and where
// the coding app's project screen finds its folder.

import { idOf, type WorkspaceId } from "@earendil-works/p4/v1";
import { useErrorText, useThing, useThings } from "@earendil-works/p4/v1/web";
import { useMemo } from "react";
import { type SessionDefaults, SessionDefaultsKind } from "./contract.ts";

/**
 * The nearest defaults as the page has them: loading; failed (the place's list or the defaults' hold); ready with their
 * values, `undefined` when there are none at or above the place or none the reader may read (a person let in on a
 * defaults thing reads it: Read, or Edit with it; one not let in gets no values; nor does one refused the place's list).
 */
export type NearestDefaults =
	| { readonly kind: "loading" }
	| { readonly kind: "failed"; readonly error: string }
	| { readonly kind: "ready"; readonly defaults: SessionDefaults | undefined };

/** What the nearest defaults are read for: their values (Read's). */
const DEFAULTS = ["defaults"] as const;

const LOADING = { kind: "loading" } as const;
const NONE = { kind: "ready", defaults: undefined } as const;

/** The nearest defaults at or above `workspace` (see `NearestDefaults`). */
export function useNearestDefaults(workspace: WorkspaceId): NearestDefaults {
	const listed = useThings(workspace, { kind: SessionDefaultsKind });
	const row = listed.kind === "ready" ? listed.rows.findLast((each) => !each.hidden) : undefined;
	const hold = useThing(
		SessionDefaultsKind,
		workspace,
		row === undefined ? undefined : idOf(SessionDefaultsKind, row),
		DEFAULTS,
	);
	const errorText = useErrorText();
	const defaults = hold.kind === "ready" ? hold.held.data.defaults : undefined;
	const waiting = hold.kind === "ready" ? undefined : hold;
	// The list's state but ready: a ready list's change of other rows changes no answer.
	const listing = listed.kind === "ready" ? undefined : listed;
	return useMemo((): NearestDefaults => {
		switch (listing?.kind) {
			case "loading":
				return LOADING;
			// The place's list refused: none the reader may read.
			case "denied":
				return NONE;
			case "failed":
				return { kind: "failed", error: errorText(listing.error) };
		}
		if (row === undefined) return NONE;
		if (waiting === undefined) return { kind: "ready", defaults };
		switch (waiting.kind) {
			case "loading":
				return LOADING;
			case "failed":
				return waiting;
			// Not let in on the defaults thing: no values for this reader, as when there are none.
			case "unavailable":
				return NONE;
		}
	}, [listing, row, waiting, defaults, errorText]);
}
