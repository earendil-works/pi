// The plugins view of a server that applies nothing and discovered nothing (`testPlugin` and the test topology): it
// owes nothing and refuses a change of what runs. The failures a runner reports still show, as on a real server.

import type { ApplyRecord, PluginMarks } from "@earendil-works/p4/v1";
import type { DiscoveryRows, OwedState, ServerRuntime } from "@earendil-works/p4/v1/server";
import type { AppliedIdentity } from "./applied-plugins.ts";
import { FollowedValue } from "./followed-value.ts";
import type { PluginFailures } from "./plugin-failures.ts";
import { pluginRows } from "./plugin-rows.ts";

/** The view of a server that applies nothing, its running hosts' failures from `failures`. */
export function idlePluginsView(failures: PluginFailures): ServerRuntime["plugins"] {
	const applied: AppliedIdentity = { kinds: {} };
	const rows = pluginRows(
		{ discovery: { plugins: [], problems: [] }, verdicts: [], rows: [], locations: new Map() },
		applied,
	);
	return {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], set: false, base: [] }).attach,
		discovery: new FollowedValue<DiscoveryRows>({ plugins: [], problems: [] }).attach,
		rows: () => rows,
		applied: new FollowedValue<AppliedIdentity>(applied).attach,
		failures: failures.followed.attach,
		lastApply: new FollowedValue<ApplyRecord | null>(null).attach,
		owed: new FollowedValue<OwedState>({ plugins: {}, repositories: [] }).attach,
		recordBases: () => {},
		change: () => Promise.reject(new Error("p4: this server changes no plugin")),
	};
}
