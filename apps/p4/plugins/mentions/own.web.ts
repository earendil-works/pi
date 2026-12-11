// The mentions plugin's own names for its web facet, which its page code shares: not its public API (its contract
// files), so no other plugin imports them.

import { collect, type FacetSelf, type JsonValue } from "@earendil-works/p4/v1";
import type { MentionType } from "./contract.ts";
import { type MentionGroup, type MentionTypeEntry, type MentionTypePage, MentionTypes } from "./contract.web.ts";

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
