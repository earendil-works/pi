// People on the page (target §10, §18): a group held by id (`useGroup`: its reference while live, `undefined` while it
// loads or for someone it is nothing to) and who the caller is (`useMe`). Hooks only: the base bundle carries this file
// through `/v1/web`.

import type { Reference } from "@earendil-works/p4/v1";
import { type LiveRef, useHeld, useLive, useWatch } from "@earendil-works/p4/v1/web";
import { Group } from "./group.ts";
import { Me, type MeValue } from "./me.ts";

/** Group `group`, the page's one reference (`useHeld`) while the component is mounted: its live reference, else `undefined`. */
export function useGroup(group: string): Reference<typeof Group> | undefined {
	const ref = useHeld(Group, { group });
	// `Group` is remote: its reference has `granted`.
	return useLive(ref as (Reference<typeof Group> & LiveRef) | undefined);
}

/** Who the caller is now (a person with their name and owner flag, or a session's agent); `undefined` while it loads. */
export function useMe(): MeValue | undefined {
	return useWatch(useLive(useHeld(Me, {}) as (Reference<typeof Me> & LiveRef) | undefined)?.me);
}
