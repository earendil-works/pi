// The sessions plugin's tests' server: the shared sessions server (`test/sessions-server.ts`) on this plugin's own server
// facet, loaded as a module of its files (a case may reach into them), with the agent thing's store (`AgentStore`).

import {
	type Context,
	defineFacet,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime, WorkerRunners } from "@earendil-works/pi-roam/v1/server";
import { standInConfig } from "@earendil-works/pi-roam/v1/testing";
import { type SessionsServer as Shared, sessionsServer as shared } from "../../../test/sessions-server.ts";
import type { Recording } from "../../../test/things/world.ts";
import sessionsFacet from "../server.ts";
import { AgentStore } from "../store.ts";

export {
	asWorker,
	grantedOn,
	NO_PRESET,
	onWorkspace,
	type TestRunner,
	testRunner,
	withMachines,
	withModels,
	workspaceMethods,
} from "../../../test/sessions-server.ts";

/** The sessions plugin's name. */
export const SESSIONS = "pi.sessions";

/** The store tests' base: no catalog origin to ping and no runner, so the start pass waits. */
export function storeBase(currentWorker: ServerRuntime["currentWorker"]): PluginFacet<PiRoamPrincipal> {
	return {
		name: "pi.server",
		facet: defineFacet((facet) => {
			facet.serve(ServerRuntime, {
				// Only the fields the things layer and sessions read on a store host.
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config: standInConfig(),
						modelCatalogOrigin: null,
						currentWorker,
					}) as ServerRuntime,
			});
			facet.serve(WorkerRunners, { compose: () => undefined });
		}),
	};
}

/** A sessions server with the agent thing's store. */
export type SessionsServer = Shared & { readonly store: Reference<typeof AgentStore> };

/**
 * Starts the sessions plugin's server facet (this plugin's module) on a test host, `beside` loaded too, recording
 * telemetry as `telemetry` says (see `test/sessions-server.ts`).
 */
export async function sessionsServer(
	context: Context,
	beside: readonly PluginFacet<PiRoamPrincipal>[] = [],
	telemetry: Recording = "recorded",
): Promise<SessionsServer> {
	const s = await shared(context, beside, telemetry, { name: SESSIONS, facet: sessionsFacet });
	return { ...s, store: await s.n.host.get(AgentStore, {}, context) };
}
