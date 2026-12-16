// The policy's server-side registries, `ThingBlocks` and the owners' report (target §4, "Policy"): the installed
// snapshot the things store contributes, the keepers' declarations and the locked keeps it resolves, each thing's
// judgement, live, from the World (as `Gives` follows it: a store object that ended ends the watchers, the next
// store's handle attaches again), the installed policy's report for owners (`PolicyReportView`), and what the config
// files fix on seeded kinds (`FilePolicy` for anyone signed in, `PolicyValuesView` for owners).

import type { FacetHost, NativeWatchable, P4Principal, Self, Watchable } from "@earendil-works/p4/v1";
import {
	AccessHandles,
	attachToWorld,
	type Judged,
	KeptDeclarations,
	LockedKeeps,
	PolicySnapshots,
	ThingBlocks,
	ThingKinds,
	ThingsStore,
} from "./contract.server.ts";
import { FilePolicy, filePolicyOf, PolicyValuesView } from "./file-policy.ts";
import { admitOwner } from "./owner-access.ts";
import type { PolicyNow } from "./policy.ts";
import { PolicyReportView } from "./policy-report.ts";

/** The installed policy snapshot, declared in a factory (`self`'s): read `.value` anywhere, a transaction included. */
export function policySnapshot(self: Pick<Self<P4Principal>, "registry">): NativeWatchable<PolicyNow | undefined> {
	return self.registry(PolicySnapshots);
}

/** Serves the policy's registries, `ThingBlocks`, `PolicyReportView`, `FilePolicy` and `PolicyValuesView` on `host`. */
export function servePolicy(host: FacetHost<P4Principal>): void {
	host.serve(PolicySnapshots, { compose: ([first]) => first?.value });
	host.serve(KeptDeclarations, { compose: (table) => table.flatMap(({ value }) => value) });
	host.serve(LockedKeeps, { compose: (table) => table.map(({ value }) => value) });
	host.serve(ThingBlocks, ({ thing, kind }, self) => {
		const handles = self.registry(AccessHandles);
		self.retryOn(handles);
		return {
			judged: self.follow<Judged>((observer, ctx) =>
				attachToWorld(handles, (handle) => handle.judged(thing, kind, observer, ctx), ctx),
			) as Watchable<Judged>,
		};
	});
	host.serve(
		PolicyReportView,
		(_params, _principal, _admitted, self) => ({ report: self.get(ThingsStore, {}).policyReport }),
		{ admit: admitOwner },
	);
	host.serve(FilePolicy, (_params, _principal, self) => ({
		kinds: self.derive(
			[self.registry(PolicySnapshots), self.registry(ThingKinds), self.get(ThingsStore, {}).seeds],
			([now, kinds, seeds]) => filePolicyOf(now, kinds, seeds),
		),
	}));
	host.serve(
		PolicyValuesView,
		(_params, _principal, _admitted, self) => ({ values: self.get(ThingsStore, {}).policyValues }),
		{ admit: admitOwner },
	);
}
