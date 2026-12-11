// The things plugin's tests' host: `thingsHost` (`/v1/testing`'s kind server's, `src/api/v1/testing/things-host.ts`)
// with the test kinds (`kinds.ts`) loaded beside the things plugin. `personsRemovedStub` stands in for the sign-in
// plugin's step for removed persons; `worldWithEngine` catches the store's World.

import { mock } from "node:test";
import { type Context, defineFacet, type P4Principal, type PluginFacet } from "@earendil-works/p4/v1";
import { PersonsRemoved } from "@earendil-works/p4/v1/server";
import { type ThingsHost, type ThingsHostOptions, thingsHost } from "../../src/api/v1/testing/things-host.ts";
import { World as TheWorld } from "../../src/things/world.ts";
import { BOARD, SPACES } from "./kinds.ts";

export {
	type Recording,
	RUNTIME,
	storedRows,
	storedRuns,
	THINGS,
	type ThingsHost as World,
	type ThingsHostOptions as WorldOptions,
} from "../../src/api/v1/testing/things-host.ts";

/** A things host (`thingsHost`) with the test kinds (`BOARD`, `SPACES`) loaded before `more`. */
export function world(
	context: Context,
	more: readonly PluginFacet<P4Principal>[] = [],
	options: ThingsHostOptions = {},
): Promise<ThingsHost> {
	return thingsHost(context, [BOARD, SPACES, ...more], options);
}

/** A stand-in for the sign-in plugin's step for removed persons (`PersonsRemoved`): the persons it ended, in order. */
export function personsRemovedStub(): { readonly plugin: PluginFacet<P4Principal>; readonly ended: string[] } {
	const ended: string[] = [];
	const plugin: PluginFacet<P4Principal> = {
		name: "test-persons-removed",
		facet: defineFacet((_host, self) =>
			self.contribute(PersonsRemoved, async (persons) => {
				ended.push(...persons);
			}),
		),
	};
	return { plugin, ended };
}

/**
 * A test host (`world`) and its things store's World, caught at its first commit (the store's first start writes Pi):
 * what counted and summary tests read the World's caches and views through. The store's own object holds the World;
 * no API hands it out.
 */
export async function worldWithEngine(
	context: Context,
	more: readonly PluginFacet<P4Principal>[] = [],
): Promise<{ readonly w: ThingsHost; readonly engine: TheWorld }> {
	const apply = mock.method(TheWorld.prototype, "apply");
	try {
		const w = await world(context, more);
		return { w, engine: apply.mock.calls[0]!.this as TheWorld };
	} finally {
		apply.mock.restore();
	}
}
