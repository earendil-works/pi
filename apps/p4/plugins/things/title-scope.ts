// A thing's renamable title and its Settings face's Rename row, meeting in the scope the face provides around both
// (`ThingTitleScope`; target §18 `Settings`): the title registers the start of its edit there while mounted; the Rename
// row shows while one is registered and starts it, so it never offers a rename nothing would show. A face titled by
// its host (`titled: "host"`, a session's pane) has no title of its own and provides no scope: no Rename row.

import { createContext, useCallback, useContext, useEffect, useMemo, useState } from "react";

/**
 * Where a thing's renamable title and its Settings face's Rename row meet: `start`, the start of the edit of the title
 * registered here (none while no renamable title is), and `register`, how a title registers it while mounted (answering
 * its removal).
 */
type TitleScope = {
	readonly start: (() => void) | undefined;
	readonly register: (start: () => void) => () => void;
};

/** The scope a thing's Settings face provides around its head and its rows; none outside a face of its own. */
export const ThingTitleScope = createContext<TitleScope | undefined>(undefined);

/** A new scope's value, for a face to provide as `ThingTitleScope`: one object while the title registered stays. */
export function useThingTitleScope(): TitleScope {
	// The registered start in a box of its own, so a function is never taken for a state updater.
	const [title, setTitle] = useState<{ readonly start: () => void } | undefined>(undefined);
	const register = useCallback((start: () => void) => {
		const entry = { start };
		setTitle(entry);
		return () => setTitle((was) => (was === entry ? undefined : was));
	}, []);
	return useMemo(() => ({ start: title?.start, register }), [title, register]);
}

/** Registers `start`, a renamable title's start of its edit, in the scope around it while mounted; none: not renamable. */
export function useTitleStart(start: (() => void) | undefined): void {
	const register = useContext(ThingTitleScope)?.register;
	useEffect(() => (register === undefined || start === undefined ? undefined : register(start)), [register, start]);
}

/** The start of the edit of the renamable title in the scope around the caller; `undefined` while none shows there. */
export function useRenameStart(): (() => void) | undefined {
	return useContext(ThingTitleScope)?.start;
}
