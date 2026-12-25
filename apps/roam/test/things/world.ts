// The things plugin's tests' host: `thingsHost` (`/v1/testing`'s kind server's, `src/api/v1/testing/things-host.ts`)
// with the test kinds (`kinds.ts`) loaded beside the things plugin. `personsRemovedStub` stands in for the sign-in
// plugin's step for removed persons; `worldWithEngine` and `engineOf` catch the store's live World.

import { mock } from "node:test";
import {
	type Context,
	defineFacet,
	type Host,
	type PiRoamPrincipal,
	type PluginFacet,
} from "@earendil-works/pi-roam/v1";
import { PersonsRemoved } from "@earendil-works/pi-roam/v1/server";
import { type ThingsHost, type ThingsHostOptions, thingsHost } from "../../src/api/v1/testing/things-host.ts";
import { AccessHandles } from "../../src/things/contract.server.ts";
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
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	options: ThingsHostOptions = {},
): Promise<ThingsHost> {
	return thingsHost(context, [BOARD, SPACES, ...more], options);
}

/** A stand-in for the sign-in plugin's step for removed persons (`PersonsRemoved`): the persons it ended, in order. */
export function personsRemovedStub(): { readonly plugin: PluginFacet<PiRoamPrincipal>; readonly ended: string[] } {
	const ended: string[] = [];
	const plugin: PluginFacet<PiRoamPrincipal> = {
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
 * A test host (`world`) and its things store's World (`engineOf`). Checking whether it is open adds no admission or list
 * work to counted tests.
 */
export async function worldWithEngine(
	context: Context,
	more: readonly PluginFacet<PiRoamPrincipal>[] = [],
	options: ThingsHostOptions = {},
): Promise<{ readonly w: ThingsHost; readonly engine: TheWorld }> {
	const w = await world(context, more, options);
	try {
		return { w, engine: await engineOf(w.host, context) };
	} catch (error) {
		await w.close(context);
		throw error;
	}
}

/**
 * The World of the things store on `host`, a host of this process, caught through its live access handle: the store holds
 * it, and no API hands it out.
 */
export async function engineOf(host: Host<PiRoamPrincipal>, context: Context): Promise<TheWorld> {
	const open = mock.getter(TheWorld.prototype, "open");
	try {
		const handles = await host.registry(AccessHandles, context);
		if (handles.value?.open !== true) throw new Error("things test: the World did not open");
		return open.mock.calls[0]!.this as TheWorld;
	} finally {
		open.mock.restore();
	}
}
