// The mentions plugin's own names for its web facet, which its page code shares: not its public API (its contract
// files), so no other plugin imports them.

import { collect, type FacetSelf, type JsonValue } from "@earendil-works/pi-roam/v1";
import { useEffect } from "react";
import type { MentionType } from "./contract.ts";
import {
	type Found,
	type MentionGroup,
	type MentionTypeEntry,
	type MentionTypePage,
	MentionTypes,
} from "./contract.web.ts";

/**
 * Registers `type`'s page side in `group`: the plugin's people and agents take the first, its thing kinds the second
 * (another plugin's type takes a group of its own, `mentionType`).
 */
export function registerMentionType<R extends JsonValue>(
	self: FacetSelf,
	type: MentionType<R>,
	page: MentionTypePage<R>,
	group: MentionGroup,
): void {
	// The registry keeps every type erased: a subject reaches `page`'s parts only after `type.subject` checked it.
	collect(self, MentionTypes, [{ type, page, group } as unknown as MentionTypeEntry]);
}

/**
 * A source with nothing to offer: nothing found at each query, done, with why when its list failed (`error`; none: a
 * place it doesn't look in, or a list refused, is nothing found). Holds nothing: a source that looks only in the
 * composer's own place renders it for the places chips add, before any reader of its own mounts.
 */
export function NothingFound({
	query,
	report,
	error,
}: {
	readonly query: string;
	/** Any source's `report`: it is told no items. */
	readonly report: (found: Found<never>) => void;
	readonly error?: string;
}): null {
	useEffect(() => {
		report({ query, items: [], done: true, ...(error === undefined ? {} : { error }) });
	}, [query, report, error]);
	return null;
}
