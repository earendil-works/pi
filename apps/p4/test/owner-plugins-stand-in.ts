// The owner's `pi.control.plugins` on page stand-ins, served quiet: its status the case's, no plugins, problems or
// failures listed, nothing marked, no apply, no supervisor; its calls answered by the case (`calls.answer`). The
// chrome's frame holds it for an owner, so a page signed in as one never waits on it unbound.

import { allow, constant } from "@earendil-works/p4/v1";
import {
	ControlPlugins,
	FailingOrder,
	type PluginDetails,
	PluginEntryOrder,
	type PluginsStatus,
	ProblemOrder,
} from "@earendil-works/p4/v1/control";
import { type StandIn, type StandInValue, standInRows, standInValue } from "@earendil-works/p4/v1/testing/page";

/** A plugin's details where no case asks for them. */
const NO_DETAILS: PluginDetails = {
	warnings: [],
	requires: [],
	needs: [],
	neededBy: [],
	docs: { readme: false, changelog: false },
	folder: "",
};

/** The owner's plugins served quiet, saying `status` (by default nothing changed). */
export function ownerPluginsStandIn(
	status: StandInValue<PluginsStatus> = standInValue<PluginsStatus>({ kind: "none" }),
): readonly StandIn[] {
	const plugins = standInRows("plugins", PluginEntryOrder, []);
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
						policy: constant({ ownFolder: { on: true, origin: null }, change: { kind: "same" } }),
						apply: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "apply", args }, ctx),
						restart: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "restart", args }, ctx),
						switch: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "switch", args }, ctx),
						more: async () => null,
						details: async () => NO_DETAILS,
						file: async () => ({ kind: "none" }) as const,
						topics: async () => ({ topics: [], more: false }),
					}),
					{ admit: () => constant(allow({})) },
				);
			},
		},
	];
}
