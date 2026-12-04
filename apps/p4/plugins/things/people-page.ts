// People on the page (target §10, §18): a group held by id (`useGroup`: its reference while live, `undefined` while it
// loads or for someone it is nothing to), a person held by id (`usePerson`: the same, for the person themself and the
// owners) and who the caller is (`useMe`). Hooks only: the base bundle carries this file through `/v1/web`.

import type { Reference } from "@earendil-works/p4/v1";
import { type FollowOptions, type LiveRef, useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { Group } from "./group.ts";
import { Me, type MeValue } from "./me.ts";
import { Person } from "./person.ts";

/**
 * Group `group`, the page's one reference (`useHeld`) while the component is mounted, following what `follow` names
 * (`members`) from its hold: its live reference, else `undefined`.
 */
export function useGroup(
	group: string,
	options: FollowOptions<typeof Group> = {},
): Reference<typeof Group> | undefined {
	const ref = useHeld(Group, { group }, options);
	// `Group` is remote: its reference has `granted`.
	return useLive(ref as (Reference<typeof Group> & LiveRef) | undefined);
}

/**
 * Person `person`: `useHeld(Person, { person })`, the page's one reference, following what `follow` names (`groups`)
 * from its hold, while it is live (the per-contract hold `useGroup` is too), else `undefined` (none while `person` is
 * `undefined`: a page holds it only for the person themself or an owner, whom it admits).
 */
export function usePerson(
	person: string | undefined,
	options: FollowOptions<typeof Person> = {},
): Reference<typeof Person> | undefined {
	const ref = useHeld(Person, person === undefined ? undefined : { person }, options);
	// `Person` is remote: its reference has `granted`.
	return useLive(ref as (Reference<typeof Person> & LiveRef) | undefined);
}

/** Who the caller is now (a person with their name and owner flag, or a session's agent); `undefined` while it loads. */
export function useMe(): MeValue | undefined {
	return useWatch(useLive(useHeld(Me, {}) as (Reference<typeof Me> & LiveRef) | undefined)?.me);
}
