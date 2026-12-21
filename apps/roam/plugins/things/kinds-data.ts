// The kinds' data as the things plugin's parts read it (`ThingKindsView`, held while the part is mounted): the members
// a part names, or `undefined` while they load or can't be read.

import { ThingKindsView } from "@earendil-works/pi-roam/v1";
import { type Read, type ReadData, useHeld } from "@earendil-works/pi-roam/v1/web";

/** The members `read` names of the kinds' data, `undefined` while they load or can't be read. */
export function useKindsData<const R extends Read<typeof ThingKindsView>>(
	read: R,
): ReadData<typeof ThingKindsView, R> | undefined {
	const hold = useHeld(ThingKindsView, {}, read);
	return hold.kind === "ready" ? hold.held.data : undefined;
}
