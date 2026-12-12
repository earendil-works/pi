// What a make form starts from when it overrides a thing (`MakeProps.overrides`, target §5 and §18: Override here, or
// "+ New" where one applies from above): the thing held with `useThing` where it lives as seen from the make's
// workspace, its value read with Read (the form's own reader of it), and the first value read kept as the form's start,
// also once the person can't read it any more (the place went quiet while the sheet is open), so Make stores what the
// form shows. Where it can't be read from the start (denied or gone) the form starts from the kind's own first values,
// as a form with nothing to override does: never a form that stays blank. A transient failure still loads. Every kind a
// make form overrides gives Read at its lowest rung (Viewer), so a reader let in on the thing reads it. Shared by every
// make form that overrides (coding tools, session defaults, AGENTS.md files).

import { type ThingId, type TickName, type WithTicks, type WorkspaceId, withTicks } from "@earendil-works/p4/v1";
import { useMemo, useState } from "react";
import type { AnyKind, IdOf } from "./kind.ts";
import { useThing } from "./thing-page.ts";

/** Kind `K`'s reference with what Read gives: what a form reads the overridden thing's value from. */
export type ReadOf<K extends AnyKind> = WithTicks<K["contract"], readonly ["read"]>;

/** A make form's start from the thing it overrides (see the file's head). */
export type OverriddenStart<T> = {
	/** The form's start: the first value read, or the kind's first values; `undefined` while it loads. */
	readonly start: T | undefined;
	/** How the hold of the thing stands now (a page test reads it): loading, ready, or denied. */
	readonly source: "loading" | "ready" | "denied";
};

/**
 * The start of a make form overriding `thing` of kind `Kind` at `workspace` (see the file's head): `useValue` reads its
 * value from Read's reference (`undefined` before it is ready) with the page's hooks, `undefined` until all of it is
 * in; `first` is the kind's own first values.
 */
export function useOverriddenStart<K extends AnyKind, T>(
	Kind: K,
	workspace: WorkspaceId,
	thing: ThingId,
	useValue: (read: ReadOf<K> | undefined) => T | undefined,
	first: T,
): OverriddenStart<T> {
	// `overrides` comes from the sheet's offer of this kind, a thing of `Kind`.
	const held = useThing(Kind, workspace, thing as IdOf<K>);
	// Every kind a make form overrides has a Read tick; TypeScript can't see `"read"` among a generic kind's ticks.
	const read = held.kind === "ready" ? withTicks(held.ref, "read" as TickName<K["contract"]>) : undefined;
	const value = useValue(read as ReadOf<K> | undefined);
	const [start, setStart] = useState<T>();
	if (start === undefined && value !== undefined) setStart(value);
	else if (start === undefined && held.kind === "denied") setStart(first);
	const source = held.kind;
	// One answer while the start and the hold's state stay.
	return useMemo(() => ({ start, source }), [start, source]);
}
