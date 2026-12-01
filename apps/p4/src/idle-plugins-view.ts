// The plugins view of a server that applies nothing and discovered nothing (the plugin tier's `testPlugin` and the
// test topology): constant marks, discovery and record, no bases to record; the failures a runner reports still show,
// as on a real server.

import type { ApplyRecord, PluginMarks } from "@earendil-works/p4/v1";
import type { DiscoveryRows, PluginsView } from "@earendil-works/p4/v1/server";
import { FollowedValue } from "./followed-value.ts";
import type { PluginFailures } from "./plugin-failures.ts";

/** The view of a server that applies nothing, its running hosts' failures from `failures`. */
export function idlePluginsView(failures: PluginFailures): PluginsView {
	return {
		marks: new FollowedValue<PluginMarks>({ dirty: [], install: [], set: false, base: [] }).attach,
		discovery: new FollowedValue<DiscoveryRows>({ plugins: [], problems: [] }).attach,
		failedAtStart: failures.followed.attach,
		lastApply: new FollowedValue<ApplyRecord | null>(null).attach,
		recordBases: () => {},
	};
}
