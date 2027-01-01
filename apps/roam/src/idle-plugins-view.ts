// The plugins view of a server that applies nothing and discovered nothing (`testPlugin` and the test topology): it
// owes nothing, projects no switch, lists no plugin source, keeps no page's errors, and refuses a change of what runs.
// The failures a runner reports still show, as on a real server.

import { homedir } from "node:os";
import type { ApplyRecord, PluginMarks, PluginsPolicy } from "@earendil-works/pi-roam/v1";
import type {
	DiscoveryRows,
	OwedState,
	PageErrorsView,
	ServerRuntime,
	SourcesListing,
	SwitchProjection,
} from "@earendil-works/pi-roam/v1/server";
import type { AppliedIdentity } from "./applied-plugins.ts";
import { FollowedValue } from "./followed-value.ts";
import type { PluginFailures } from "./plugin-failures.ts";
import { pluginRows } from "./plugin-rows.ts";
import { parseSource, requestOf, sourceKey, sourceLabel } from "./plugin-sources/source.ts";

/** The view of a server that applies nothing, its running hosts' failures from `failures`. */
export function idlePluginsView(failures: PluginFailures): ServerRuntime["plugins"] {
	const applied: AppliedIdentity = { kinds: {} };
	const rows = pluginRows(
		{ discovery: { plugins: [], shadowed: [], problems: [] }, verdicts: [], rows: [], locations: new Map() },
		applied,
	);
	return {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], restart: [], set: false, base: [] }).attach,
		discovery: new FollowedValue<DiscoveryRows>({ plugins: [], problems: [] }).attach,
		rows: () => rows,
		applied: new FollowedValue<AppliedIdentity>(applied).attach,
		failures: failures.followed.attach,
		pageErrors: new FollowedValue<PageErrorsView>({ errors: [], dropped: 0 }).attach,
		lastApply: new FollowedValue<ApplyRecord | null>(null).attach,
		owed: new FollowedValue<OwedState>({ plugins: {}, repositories: [] }).attach,
		projection: new FollowedValue<SwitchProjection>([]).attach,
		policy: new FollowedValue<PluginsPolicy>({
			ownFolder: { on: true, origin: null },
			change: { kind: "same" },
		}).attach,
		recordBases: () => {},
		change: (): Promise<never> => Promise.reject(new Error(CHANGES_NOTHING)),
		recheck: (): Promise<never> => Promise.reject(new Error(CHANGES_NOTHING)),
		writtenFor: async () => null,
		sources: {
			listed: new FollowedValue<SourcesListing>({ kind: "ready", sources: [], updateChecks: null }).attach,
			request: (text, base) => {
				const spec = parseSource(text, base);
				if (spec.kind === "refused") return spec;
				return {
					kind: "request",
					source: sourceKey(spec),
					label: sourceLabel(spec, homedir()),
					request: requestOf(spec),
				};
			},
			stage: async () => ({ kind: "refused", why: CHANGES_NOTHING }),
			stageInstall: async () => ({ kind: "refused", why: CHANGES_NOTHING }),
			stageUpdate: async () => ({ kind: "refused", why: CHANGES_NOTHING }),
			install: () => Promise.reject(new Error(CHANGES_NOTHING)),
			submit: () => Promise.reject(new Error(CHANGES_NOTHING)),
			discard: async () => {},
			check: async () => ({ kind: "current" }),
		},
	};
}

/** What a change of what runs is refused with here. */
const CHANGES_NOTHING = "pi-roam: this server changes no plugin";
