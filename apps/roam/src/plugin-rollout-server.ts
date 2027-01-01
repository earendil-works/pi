// The server's side of `PluginRollout` (`plugin-rollout.ts`), over the queue of the changes of what runs
// (`plugin-changes.ts`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	defineFacet,
	deny,
	type Facet,
	type PiRoamPrincipal,
	type Watchable,
} from "@earendil-works/pi-roam/v1";
import { ServerRuntime } from "@earendil-works/pi-roam/v1/server";
import type { PluginChanges } from "./plugin-changes.ts";
import { PluginRollout } from "./plugin-rollout.ts";

/** The base's facet serving `PluginRollout` over `changes`. */
export function pluginRolloutFacet(changes: Pick<PluginChanges, "changing">): Facet<PiRoamPrincipal> {
	return defineFacet((host) => {
		host.serve(
			PluginRollout,
			(_params, _principal, _admitted, self) => {
				const runtime = self.registry(ServerRuntime);
				const changing = self.follow(changes.changing.attach);
				const marks = self.follow((observer, ctx) => runtime.value.plugins.marks(observer, ctx));
				return {
					settled: self.derive([changing, marks], ([now, { base }]) => !now && base.length === 0),
					current: self.derive([marks], ([{ dirty }]) => dirty.length === 0),
				};
			},
			{ admit: admitPerson },
		);
	});
}

const PERSON: Admission<Record<string, never>> = allow({});
const NOT_A_PERSON: Admission<never> = deny("pi: what a page asks of the plugins");

/** A signed-in person; anyone else (a session's agent, the server) denied. */
function admitPerson(
	_params: unknown,
	principal: PiRoamPrincipal,
	_self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	return constant(principal.kind === "person" ? PERSON : NOT_A_PERSON);
}
