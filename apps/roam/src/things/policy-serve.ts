// The policy's server-side registries, `ThingBlocks` and the owners' report (target §4, "Policy"): the installed
// snapshot the things store contributes, the keepers' declarations and the locked keeps it resolves, each thing's
// judgement, live, from the World (as `Gives` follows it: a store object that ended ends the watchers, the next
// store's handle attaches again), the installed policy's report for owners (`PolicyReportView`), and what the config
// files fix on seeded kinds (`FilePolicy` for anyone signed in, `PolicyValuesView` for owners).

import type {
	FacetHost,
	KindName,
	NativeWatchable,
	PiRoamPrincipal,
	Self,
	Watchable,
} from "@earendil-works/pi-roam/v1";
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
export function policySnapshot(self: Pick<Self<PiRoamPrincipal>, "registry">): NativeWatchable<PolicyNow | undefined> {
	return self.registry(PolicySnapshots);
}

/**
 * Whether effects may act on kind `kind`'s stored values now (target §4, "a seeded kind's values and locks"): closed
 * before the things store installed a snapshot, while the kind isn't registered, and while a lock on it is requested
 * but not in force (`gates`: what the store holds may not be what the lock keeps). Live, declared in a factory (`self`'s):
 * an effect (an upload, a link) follows it, not only before it starts.
 */
export function effectsOpen(
	self: Pick<Self<PiRoamPrincipal>, "registry" | "derive">,
	kind: KindName,
): Watchable<boolean> {
	return self.derive(
		[self.registry(PolicySnapshots), self.registry(ThingKinds)],
		([now, kinds]) => now !== undefined && kinds.has(kind) && !now.gates.has(kind),
	);
}

/** Serves the policy's registries, `ThingBlocks`, `PolicyReportView`, `FilePolicy` and `PolicyValuesView` on `host`. */
export function servePolicy(host: FacetHost<PiRoamPrincipal>): void {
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
