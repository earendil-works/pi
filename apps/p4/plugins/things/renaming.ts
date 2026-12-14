// A thing's rename in place, shared by its renamable titles and its Settings face's Rename row (target §18 `Settings`):
// one page slot of the things plugin's (`pi.things.renaming`), a part per thing, holding how many renamable titles of
// the thing are mounted and the name being typed. A title (the face's own head, a host's `ThingTitle`) counts itself
// while it is mounted and edits through the draft; the Rename row shows only while one is there and starts the edit by
// setting the draft, so it never offers a rename nothing would show (a thing's face in a session's pane, named by the
// pane's bar). The last title gone takes the draft with it. Not stored: page state only.

import type { ThingId } from "@earendil-works/p4/v1";
import { plugin, usePageSlot } from "@earendil-works/p4/v1/web";
import { useCallback, useEffect, useMemo } from "react";

/** The name being typed (`undefined` while the title shows) and its change. */
export type TitleDraft = readonly [draft: string | undefined, setDraft: (draft: string | undefined) => void];

/**
 * Thing `thing`'s renamable title (`undefined`: the title can't rename): counted while mounted, its draft shared with
 * the thing's other titles and its Rename row.
 */
export function useTitleRename(thing: ThingId | undefined): TitleDraft {
	const [state, set] = usePageSlot(RENAMING, thing ?? "");
	useEffect(() => {
		if (thing === undefined) return;
		set((was) => ({ titles: was.titles + 1, draft: was.draft }));
		return () => set((was) => (was.titles <= 1 ? NOT_RENAMING : { titles: was.titles - 1, draft: was.draft }));
	}, [thing, set]);
	const setDraft = useCallback((draft: string | undefined) => set((was) => ({ titles: was.titles, draft })), [set]);
	return useMemo(() => [state.draft, setDraft] as const, [state.draft, setDraft]);
}

/** The start of renaming thing `thing`, now named `name`, in its title; `undefined` while no renamable title shows. */
export function useRenameStart(thing: ThingId, name: string): (() => void) | undefined {
	const [state, set] = usePageSlot(RENAMING, thing);
	const titled = state.titles > 0;
	return useMemo(
		() => (titled ? () => set((was) => ({ titles: was.titles, draft: name })) : undefined),
		[titled, set, name],
	);
}

/** A thing's renamable titles mounted, and the name being typed. */
type Renaming = { readonly titles: number; readonly draft: string | undefined };

const NOT_RENAMING: Renaming = { titles: 0, draft: undefined };

const RENAMING = plugin("pi.things").pageSlot<Renaming>("renaming", { initial: NOT_RENAMING });
