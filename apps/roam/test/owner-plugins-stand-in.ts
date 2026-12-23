// The owner's `pi.control.plugins` on page stand-ins, served quiet: its status the case's, no plugins, problems or
// failures listed, nothing marked, no apply, no supervisor; its calls answered by the case (`calls.answer`). The
// chrome's frame holds it for an owner, so a page signed in as one never waits on it unbound.

import { allow, constant, NO_TIME } from "@earendil-works/pi-roam/v1";
import {
	ControlPlugins,
	FailingOrder,
	PageErrorOrder,
	type PluginDetails,
	PluginEntryOrder,
	type PluginsStatus,
	ProblemOrder,
	type SourcesChanged,
} from "@earendil-works/pi-roam/v1/control";
import { type StandIn, type StandInValue, standInRows, standInValue } from "@earendil-works/pi-roam/v1/testing/page";

/** A plugin's details where no case asks for them. */
const NO_DETAILS: PluginDetails = {
	warnings: [],
	requires: [],
	needs: [],
	neededBy: [],
	docs: { readme: false, changelog: false },
	folder: "",
};

/** No source to answer: what a quiet stand-in's source methods say. */
const NO_SOURCES = "stand-in: no plugin sources here";

/**
 * The plugin sources' members of a quiet `ControlPlugins` stand-in: no source listed, the update checks never run,
 * every source method refusing.
 */
export const QUIET_SOURCES = {
	sources: constant({ rows: [], moreAfter: false }),
	updates: constant({ lastRunAt: NO_TIME, automatic: true, setIn: null, running: false }),
	lookUp: async () => ({ kind: "refused", why: NO_SOURCES }) as const,
	cancel: async () => ({}),
	install: async () => ({ kind: "refused", why: NO_SOURCES }) as const,
	removeSource: async () => NOTHING_CHANGED,
	update: async () => NOTHING_CHANGED,
	retrySource: async () => NOTHING_CHANGED,
	checkUpdates: async () => [],
	setAutomatic: async () => ({}),
};

/** A source method's answer when nothing changed. */
const NOTHING_CHANGED: SourcesChanged = {
	kind: "changed",
	sources: [],
	neededBy: [],
	rollout: { kind: "none" },
	restartNeeded: false,
};

/** The owner's plugins served quiet, saying `status` (by default nothing changed). */
export function ownerPluginsStandIn(
	status: StandInValue<PluginsStatus> = standInValue<PluginsStatus>({ kind: "none" }),
): readonly StandIn[] {
	const plugins = standInRows("plugins", PluginEntryOrder, []);
	const problems = standInRows("problems", ProblemOrder, []);
	const failing = standInRows("failing", FailingOrder, []);
	const pageErrors = standInRows("page-errors", PageErrorOrder, []);
	return [
		plugins,
		problems,
		failing,
		pageErrors,
		{
			serve: (host, calls) => {
				host.serve(
					ControlPlugins,
					(params, _principal, _admitted, self) => ({
						status: status.watch(self),
						plugins: plugins.list(self, "plugins").value,
						problems: problems.list(self, "problems").value,
						failing: failing.list(self, "failing").value,
						pageErrors: pageErrors.list(self, "page-errors").value,
						marks: constant({ dirty: [], install: [], restart: [], set: true, base: [] }),
						toApply: constant(0),
						lastApply: constant(null),
						supervised: constant(false),
						policy: constant({ ownFolder: { on: true, origin: null }, change: { kind: "same" } }),
						apply: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "apply", args }, ctx),
						restart: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "restart", args }, ctx),
						switch: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "switch", args }, ctx),
						recheck: (args, ctx) =>
							calls.answer({ contract: ControlPlugins.name, params, method: "recheck", args }, ctx),
						changes: async () => [],
						more: async () => null,
						details: async () => NO_DETAILS,
						file: async () => ({ kind: "none" }) as const,
						topics: async () => ({ topics: [], more: false }),
						...QUIET_SOURCES,
					}),
					{ admit: () => constant(allow({})) },
				);
			},
		},
	];
}
