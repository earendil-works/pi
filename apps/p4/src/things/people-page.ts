// People on the page (target §10, §18): a group held by id (`useGroup`), a person held by id (`usePerson`: a page holds
// one only for the person themself or an owner, whom it admits), each a `Hold` with the members its holder reads, and
// who the caller is (`useMe`: data, the page's one `Me`). Hooks only, in the base's page code (`/v1/web`).

import type { GroupId, PersonId } from "@earendil-works/p4/v1";
import { type Hold, type Read, useHeld } from "@earendil-works/p4/v1/web";
import { Group } from "./group.ts";
import { Me, type MeValue } from "./me.ts";
import { Person } from "./person.ts";

/**
 * Group `group` (none: nothing held, loading), the page's one reference (`useHeld`) while the component is mounted,
 * its hold following what `read` names (`members`).
 */
export function useGroup<const R extends Read<typeof Group> = readonly []>(
	group: GroupId | undefined,
	read: R,
): Hold<typeof Group, R> {
	return useHeld(Group, group === undefined ? undefined : { group }, read);
}

/**
 * Person `person` (none: nothing held, loading), the page's one reference (`useHeld`) while the component is mounted,
 * its hold following what `read` names (`groups`): unavailable for anyone but the person themself and the owners.
 */
export function usePerson<const R extends Read<typeof Person> = readonly []>(
	person: PersonId | undefined,
	read: R,
): Hold<typeof Person, R> {
	return useHeld(Person, person === undefined ? undefined : { person }, read);
}

/** Who the caller is now (a person with their name and owner flag, or a session's agent); `undefined` while it loads. */
export function useMe(): MeValue | undefined {
	const hold = useHeld(Me, {}, ME);
	return hold.kind === "ready" ? hold.held.data.me : undefined;
}

/** What `useMe` reads. */
const ME = ["me"] as const;
