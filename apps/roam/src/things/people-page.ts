// People on the page (target §10, §18): a person held by id (`usePerson`) and who the caller is (`useMe`).

import type { PersonId } from "@earendil-works/pi-roam/v1";
import { type Hold, type Read, useHeld } from "@earendil-works/pi-roam/v1/web";
import { Me, type MeValue } from "./me.ts";
import { Person } from "./person.ts";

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
