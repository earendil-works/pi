// What a make form starts from when it overrides a thing (`MakeProps.overrides`, target §5 and §18: Override here, or
// "+ New" where one applies from above): the thing held with `useThing` where it lives as seen from the make's
// workspace, reading the members the form starts from (its first answer carries them), and the first value picked from
// them kept as the form's start, also once the person can't read it any more (the place went quiet while the sheet is
// open), so Make stores what the form shows. Where it can't be read from the start (denied, gone, or a member the
// reader's grant doesn't give: the hold is unavailable) the form starts from the kind's own first values, as a form
// with nothing to override does: never a form that stays blank. A transient failure still loads. Every kind a make form
// overrides gives Read at its lowest rung (Viewer), so a reader let in on the thing reads it. Shared by every make form
// that overrides (coding tools, session defaults, AGENTS.md files). The start is a defined value (`null` may be one):
// `undefined` means none yet.

import type { ThingId, WorkspaceId } from "@earendil-works/p4/v1";
import type { Read, ReadData } from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import type { AnyKind, IdOf } from "./kind.ts";
import { useThing } from "./thing-page.ts";

/** A make form's start from the thing it overrides (see the file's head). */
export type OverriddenStart<T> = {
	/** The form's start: the first value read, or the kind's first values; `undefined` while it loads. */
	readonly start: T | undefined;
	/**
	 * How the hold of the thing stands now (a page test reads it): loading, ready, or unavailable (no Read, gone, or its
	 * hold failed: the form starts from the kind's first values).
	 */
	readonly source: "loading" | "ready" | "unavailable";
};

/**
 * The start of a make form overriding `thing` of kind `Kind` at `workspace` (see the file's head): the hold reads the
 * members `read` names, `pick` makes the form's value of them, `first` is the kind's own first values.
 */
export function useOverriddenStart<
	K extends AnyKind,
	const R extends Read<K["contract"]>,
	T extends NonNullable<unknown> | null,
>(
	Kind: K,
	workspace: WorkspaceId,
	thing: ThingId,
	read: R,
	pick: (data: ReadData<K["contract"], R>) => T,
	first: T,
): OverriddenStart<T> {
	// `overrides` comes from the sheet's offer of this kind, a thing of `Kind`.
	const hold = useThing(Kind, workspace, thing as IdOf<K>, read);
	// Boxed: a picked value is never taken for "no start yet", nor a picked function for an updater.
	const [start, setStart] = useState<{ readonly value: T }>();
	const source = hold.kind === "failed" ? "unavailable" : hold.kind;
	// The first answer decides the start once (React's adjustment of state during render, before the form shows).
	if (start === undefined && hold.kind === "ready") setStart({ value: pick(hold.held.data) });
	else if (start === undefined && source === "unavailable") setStart({ value: first });
	const value = start?.value;
	return useMemo(() => ({ start: value, source }), [value, source]);
}
