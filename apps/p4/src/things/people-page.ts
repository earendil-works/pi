// People on the page (target §10, §18): a group held by id (`useGroup`: its reference while live, `undefined` while it
// loads or for someone it is nothing to), a person held by id (`usePerson`: the same, for the person themself and the
// owners) and who the caller is (`useMe`). Hooks only: the base bundle carries this file through `/v1/web`.

import type { GroupId, PersonId, Reference } from "@earendil-works/p4/v1";
import { type FollowOptions, useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { Group } from "./group.ts";
import { Me, type MeValue } from "./me.ts";
import { Person } from "./person.ts";

/**
 * Group `group`, the page's one reference (`useHeld`) while the component is mounted, following what `follow` names
 * (`members`) from its hold: its live reference, else `undefined`.
 */
export function useGroup(
	group: GroupId,
	options: FollowOptions<typeof Group> = {},
): Reference<typeof Group> | undefined {
	const ref = useHeld(Group, { group }, options);
	return useLive(ref);
}

/**
 * Person `person`: `useHeld(Person, { person })`, the page's one reference, following what `follow` names (`groups`)
 * from its hold, while it is live (the per-contract hold `useGroup` is too), else `undefined` (none while `person` is
 * `undefined`: a page holds it only for the person themself or an owner, whom it admits).
 */
export function usePerson(
	person: PersonId | undefined,
	options: FollowOptions<typeof Person> = {},
): Reference<typeof Person> | undefined {
	const ref = useHeld(Person, person === undefined ? undefined : { person }, options);
	return useLive(ref);
}

/** Who the caller is now (a person with their name and owner flag, or a session's agent); `undefined` while it loads. */
export function useMe(): MeValue | undefined {
	return useWatch(useLive(useHeld(Me, {}))?.me);
}
