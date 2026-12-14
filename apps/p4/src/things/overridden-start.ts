// What a make form starts from when it overrides a thing (`MakeProps.overrides`, target §5 and §18: Override here, or
// "+ New" where one applies from above): the thing held with `useThing` where it lives as seen from the make's
// workspace, its value read with Read (the form's own reader of it), and the first value read kept as the form's start,
// also once the person can't read it any more (the place went quiet while the sheet is open), so Make stores what the
// form shows. Where it can't be read from the start (denied or gone) the form starts from the kind's own first values,
// as a form with nothing to override does: never a form that stays blank. A transient failure still loads. Every kind a
// make form overrides gives Read at its lowest rung (Viewer), so a reader let in on the thing reads it. Shared by every
// make form that overrides (coding tools, session defaults, AGENTS.md files).

import type { ThingId, TickName, WorkspaceId } from "@earendil-works/p4/v1";
import type { Access } from "@earendil-works/p4/v1/web";
import { useMemo, useState } from "react";
import { NO_READ } from "../api/v1/web/access.ts";
import type { AnyKind, IdOf } from "./kind.ts";
import { useThing } from "./thing-page.ts";

/** What Read gives of kind `K`: what a form reads the overridden thing's value from. */
export type ReadOf<K extends AnyKind> = Access<K["contract"], "read" & TickName<K["contract"]>>;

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
	const hold = useThing(Kind, workspace, thing as IdOf<K>, NO_READ);
	// Every kind a make form overrides has a Read tick; TypeScript can't see `"read"` among a generic kind's ticks.
	const can = hold.kind === "ready" ? (hold.held.can as Partial<Record<"read", ReadOf<K>>>) : undefined;
	const value = useValue(can?.read);
	const [start, setStart] = useState<T>();
	const source = hold.kind === "failed" ? "unavailable" : hold.kind;
	if (start === undefined && value !== undefined) setStart(value);
	else if (start === undefined && source === "unavailable") setStart(first);
	return useMemo(() => ({ start, source }), [start, source]);
}
