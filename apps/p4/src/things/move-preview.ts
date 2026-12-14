// `MovePreview` served (target §8, the move dialog's report; `moves.ts`): one source object per move and caller
// (`MoveReported`) reads the whole report from the store (`ThingsStore.moveReport`: under the move's own check, the
// World's losses, the group uses, the archived places, every `ThingReferences` contribution) when it starts and again
// at each pulse of the World's for the move (`world.ts`, `#movePulses`: a count raised by each change that can touch
// the report; `pulse-reads.ts`). The contributions tell no changes of their own, so they are read again with the rest:
// the report is never a mix of two moments; a refusal is the member's failure. The object is
// admitted for a caller holding Move at the parent (`Gives`, live); the store's check refuses the rest of what the move
// would refuse (Move at the destination, the structure).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	type Context,
	type FacetHost,
	type P4Principal,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerKey } from "@earendil-works/p4/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import { AccessHandles, attachToWorld, Gives, ThingsStore } from "./contract.server.ts";
import { MovePreview, MoveReport } from "./moves.ts";
import { thingsPlugin } from "./plugin.ts";
import { attachPulsed } from "./pulse-reads.ts";

/** One move's report for one caller (`MovePreview`): read from the store at each pulse. */
const MoveReported = thingsPlugin.local("move-reported", {
	version: 1,
	params: { parent: WorkspaceId, workspace: WorkspaceId, to: WorkspaceId, callerKey: CallerKey },
	members: { report: MoveReport },
});

/** How many move reports a preview read (counted where it reads). */
const MOVE_REPORT_READS = thingsPlugin.id("move-report-reads");

/** Serves `MovePreview` on `host` over its source object `MoveReported` (see the file's head). */
export function serveMovePreview(host: FacetHost<P4Principal>): void {
	host.serve(MoveReported, ({ parent, workspace, to, callerKey: key }, self) => {
		const handles = self.registry(AccessHandles);
		// As a list's source: a store object that ended ends the attachment, the next store's handle attaches again.
		self.retryOn(handles);
		const store = self.get(ThingsStore, {});
		const caller = callerOfKey(key);
		const read = (ctx: Context) => {
			ctx.telemetry.metrics?.counter(MOVE_REPORT_READS).add(1);
			return store.moveReport({ parent, workspace, to, caller }, ctx);
		};
		return {
			report: self.follow<MoveReport>((observer, ctx) =>
				attachToWorld(
					handles,
					(handle) =>
						attachPulsed(
							(pulses) => handle.value({ kind: "movePulse", workspace, asker: caller, to }, pulses, ctx),
							read,
							observer,
							ctx,
						),
					ctx,
				),
			) as Watchable<MoveReport>,
		};
	});
	host.serve(
		MovePreview,
		({ parent, workspace, to }, principal, _admitted, self) => ({
			report: self.get(MoveReported, { parent, workspace, to, callerKey: callerKey(principal) }).report,
		}),
		{ admit: admitMover },
	);
}

/** An admitted mover: one value, so an unchanged one re-admits nobody. */
const MOVER: Admission<Record<string, never>> = allow({});

/** `MovePreview`'s admission: the caller holds Move at the parent (their answer there, through `Gives`), live. */
function admitMover(
	{ parent }: { readonly parent: WorkspaceId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const gives = self.get(Gives, { workspace: parent, callerKey: callerKey(principal) }).answers;
	return self.derive([gives], ([answers]) => (answers[parent]?.ticks.includes("move") === true ? MOVER : DENIED));
}
