// The open harness as the prompt plugin's loads and skills lists read it (where the conversations work, the environment
// at a location), for their tests.

import type { ConversationKey, Location } from "@earendil-works/pi-roam/v1/harness";
import type { OpenHarness } from "@earendil-works/pi-roam/v1/worker/harness";

/** Where each conversation works. */
export type Locations = Readonly<Record<ConversationKey, Location>>;

/** An open harness whose conversations work at `locations`' value (read at each use), giving `env`'s environments. */
export function harnessStandIn(locations: { readonly value: Locations }, env?: OpenHarness["env"]): OpenHarness {
	const harness = {
		location: async (key: ConversationKey) => locations.value[key],
		locations,
		env,
	};
	// The loads and the skills lists read nothing else of it.
	return harness as unknown as OpenHarness;
}

/**
 * Whether `ready` is still pending once the event loop turned. A bounded wait: it can only miss a `ready` that resolves
 * too early, never fail one that waits.
 */
export async function stillPending(ready: Promise<void>): Promise<boolean> {
	let pending = true;
	const settled = () => {
		pending = false;
	};
	ready.then(settled, settled);
	await new Promise((resolve) => setImmediate(resolve));
	return pending;
}
