// The harness plugin's tests' world: the shared harness world (`test/harness-world.ts`) on this plugin's own worker
// facet, loaded as a module of its files (a case may reach into them).

import type { Context, PiRoamPrincipal, PluginFacet } from "@earendil-works/pi-roam/v1";
import { type HarnessWorld, harnessWorld as shared, type WorldOptions } from "../../../test/harness-world.ts";
import harnessWorker from "../worker.ts";

export {
	CHOICE,
	CODEMODE_OFF_HELD,
	codemodeHeld,
	FAUX,
	type HarnessWorld,
	type Held,
	holdingOf,
	ModelProviderKind,
	PROVIDER,
	PROVIDER_ID,
	pairOf,
	partFacet,
	SENDER,
	SETTINGS,
	thingsExtension,
	type WorldOptions,
} from "../../../test/harness-world.ts";

/** The harness plugin as a worker loads it: this plugin's module. */
export const HARNESS: PluginFacet<PiRoamPrincipal> = { name: "pi.harness", facet: harnessWorker };

/** Starts the harness on a test worker with the fixture, this plugin's worker facet its module (`HARNESS`). */
export function harnessWorld(context: Context, options: WorldOptions = {}): Promise<HarnessWorld> {
	return shared(context, { harness: HARNESS, ...options });
}
