// `MovePreview` served (target §8, the move dialog's report), over one source object per move and caller.
// It reads the whole report from the store (`ThingsStore.moveReport`) at its start and again at each pulse of the
// World's for the move. The contributions tell no changes of their own, so they are read again with the rest: the
// report is never a mix of two moments. Admitted for a caller holding Move at the parent and at the destination and
// Share in the moved workspace (live), refused in words what the World tells already: no Move at the destination, a
// destination that is the moved workspace or below it, the moved workspace's kind not registered, a destination
// holding no workspaces (a leaf, or of a kind no plugin registers now: reached by Up). A refusal is the admission's,
// as a denial answers a hold at once: a first read the store refuses fails the source, which its holders wait out as a
// dependency's failure until their deadline. The store's read runs under the move's own check, which refuses the rest
// (a race of the tree's writes, a workspace not right below the parent named).

import {
	type Admission,
	type AdmitSelf,
	allow,
	CallerKey,
	type Context,
	deny,
	type FacetHost,
	type PiRoamPrincipal,
	type Watchable,
	WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { callerKey } from "@earendil-works/pi-roam/v1/server";
import { DENIED } from "./admission.ts";
import { callerOfKey } from "./callers.ts";
import {
	AccessHandles,
	attachToWorld,
	Gives,
	ThingsStore,
	WorkspaceKindOf,
	WorkspaceKinds,
} from "./contract.server.ts";
import { messages } from "./messages.ts";
import { MovePreview, MoveReport } from "./moves.ts";
import { thingsPlugin } from "./plugin.ts";
import { attachPulsed } from "./pulse-reads.ts";

/** One move's report for one caller (`MovePreview`): read from the store at each pulse. */
const MoveReported = thingsPlugin.local("move-reported", {
	// 2: `MovePreview` 2's report.
	version: 2,
	params: { parent: WorkspaceId, workspace: WorkspaceId, to: WorkspaceId, callerKey: CallerKey },
	members: { report: MoveReport },
});

/** How many move reports a preview read (counted where it reads). */
const MOVE_REPORT_READS = thingsPlugin.id("move-report-reads");

/** Serves `MovePreview` on `host` over its source object `MoveReported` (see the file's head). */
export function serveMovePreview(host: FacetHost<PiRoamPrincipal>): void {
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
						attachPulsed((pulses) => handle.movePulse({ workspace, to }, pulses, ctx), read, observer, ctx),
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

/** A move of a workspace whose kind no plugin registers now: the store's refusal, in its words. */
const UNREGISTERED: Admission<never> = deny(
	"things: the workspace's kind is not registered: it can't move",
	messages.message("notMovedHere"),
);

/** A move to a workspace that holds no workspaces: the store's refusal, in its words. */
const HOLDS_NONE: Admission<never> = deny(
	"things: the destination holds no workspaces",
	messages.message("leafHoldsNoWorkspaces"),
);

/**
 * `MovePreview`'s admission: the caller holds Move at the parent and Share in the moved workspace (their answers
 * there, through `Gives`: the move's own check), live, so nothing is told of a workspace they may not move; then, as
 * the store's check tells its permission before the structure, refused in words without Move at the destination, and
 * for a caller with it while the destination is the moved workspace or below it (the moved one is among the places
 * above it they are present in: they hold Share there), the moved workspace's kind is not registered, or the
 * destination holds no workspaces: the move's own check would refuse each until the tree or the kinds change, not a
 * read to wait on.
 */
function admitMover(
	{
		parent,
		workspace,
		to,
	}: { readonly parent: WorkspaceId; readonly workspace: WorkspaceId; readonly to: WorkspaceId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const key = callerKey(principal);
	// One value each for this hold, so an unchanged refusal re-admits nobody.
	const noMoveAtTo = deny(`things: no Move in ${to}`, messages.message("mayNotMoveWorkspace"));
	const intoItself = deny(
		`things: ${workspace} can't move into itself or below it`,
		messages.message("moveIntoItself"),
	);
	const atParent = self.get(Gives, { workspace: parent, callerKey: key }).answers;
	const atMoved = self.get(Gives, { workspace, callerKey: key }).answers;
	const atTo = self.get(Gives, { workspace: to, callerKey: key }).answers;
	const kind = self.get(WorkspaceKindOf, { workspace }).kind;
	const toKind = self.get(WorkspaceKindOf, { workspace: to }).kind;
	return self.derive(
		[atParent, atMoved, atTo, kind, toKind, self.registry(WorkspaceKinds)],
		([parentAnswers, movedAnswers, toAnswers, kindNow, toKindNow, kinds]) => {
			if (parentAnswers[parent]?.ticks.includes("move") !== true) return DENIED;
			if (movedAnswers[workspace]?.ticks.includes("share") !== true) return DENIED;
			const atDestination = toAnswers[to];
			if (atDestination?.ticks.includes("move") !== true) return noMoveAtTo;
			if (to === workspace || atDestination.above?.includes(workspace) === true) return intoItself;
			// No line: the store's check refuses it as the move would.
			if (kindNow !== null && !kinds.has(kindNow)) return UNREGISTERED;
			const holds = toKindNow === null || kinds.get(toKindNow)?.value.leaf === false;
			return holds ? MOVER : HOLDS_NONE;
		},
	);
}
