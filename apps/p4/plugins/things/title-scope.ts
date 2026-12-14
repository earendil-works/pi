// A thing's renamable title and its Settings face's Rename row, meeting in the scope around them (`ThingTitleScope`,
// `contract.web.ts`; target §18 `Settings`): the title registers the start of its edit there while mounted; the Rename
// row shows while one is registered and starts it, so it never offers a rename nothing would show.

import { useContext, useEffect } from "react";
import { ThingTitleScope } from "./contract.web.ts";

/** Registers `start`, a renamable title's start of its edit, in the scope around it while mounted; none: not renamable. */
export function useTitleStart(start: (() => void) | undefined): void {
	const register = useContext(ThingTitleScope)?.register;
	useEffect(() => (register === undefined || start === undefined ? undefined : register(start)), [register, start]);
}

/** The start of the edit of the renamable title in the scope around the caller; `undefined` while none shows there. */
export function useRenameStart(): (() => void) | undefined {
	return useContext(ThingTitleScope)?.start;
}
