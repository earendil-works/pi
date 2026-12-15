// The owner's `pi.control.plugins` on page stand-ins, served quiet: its status the case's, no plugins, problems or
// failures listed, nothing marked, no apply, no supervisor; its calls answered by the case (`calls.answer`). The
// chrome's frame holds it for an owner, so a page signed in as one never waits on it unbound.

import { allow, constant } from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	ListedPluginOrder,
	type PluginsStatus,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { type StandIn, type StandInValue, standInRows, standInValue } from "@earendil-works/p4/v1/testing/page";

/** The owner's plugins served quiet, saying `status` (by default nothing changed). */
export function ownerPluginsStandIn(
	status: StandInValue<PluginsStatus> = standInValue<PluginsStatus>({ kind: "none" }),
): readonly StandIn[] {
	const plugins = standInRows("plugins", ListedPluginOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	return [
		plugins,
		problems,
		failing,
		{
			serve: (host, calls) => {
				host.serve(
					ControlPlugins,
					(params, _principal, _admitted, self) => ({
						status: status.watch(self),
						plugins: plugins.list(self, "plugins").value,
						problems: problems.list(self, "problems").value,
						failing: failing.list(self, "failing").value,
						marks: constant({ dirty: [], install: [], set: true, base: [] }),
						lastApply: constant(null),
						supervised: constant(false),
						apply: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "apply", args }, ctx),
						restart: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "restart", args }, ctx),
					}),
					{ admit: () => constant(allow({})) },
				);
			},
		},
	];
}
