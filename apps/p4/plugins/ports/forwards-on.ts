// `ForwardsOn { workspace, forwards, machine }` on the server: a machine's forwards, live, as its kind's carrier keeps
// them, through one private object per machine (`MachinePorts`, shared by every reader): Chord's `self.follow` over the
// carriers registry (a carrier changing, by a reload, attaches again), its status a derive, its forwards an ordered
// source by port told as the splices of the forwards that changed (`sortedSplices`: an unchanged forward keeps its row
// and sends nothing). `ForwardsOn` is admitted while the caller has Read on the port forwards thing at the place and
// sees the machine there, both from what the place gives them (`givesTo`, live: a role taken away ends the hold); the
// admission carries the machine's kind, so the follow never asks the caller. A kind without a carrier has none
// (`none`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type FollowObserver,
	KindName,
	ordered,
	type P4Principal,
	sortedSplices,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, givesTo } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "./contract.server.ts";
import { Forward, ForwardStatus, ForwardsOn, type MachineForwards, type PortsId } from "./contract.ts";
import { messages } from "./messages.ts";
import { portsPlugin } from "./plugin.ts";

/** A machine's forwards' order: by port (one forward per port), then id, as Chord compares them. */
const ForwardOrder = ordered(Forward, { key: ["forward"], order: ["port"] });

/** One machine's forwards as its kind's carrier keeps them (`kind`, from the reader's admission): see the file's head. */
const MachinePorts = portsPlugin.local("machine-ports", {
	version: 1,
	params: { machine: MachineId, kind: KindName },
	members: { status: ForwardStatus, forwards: ForwardOrder },
});

/** A machine whose kind carries no forwards. */
const NONE: MachineForwards = { status: { kind: "none" }, forwards: [] };

/** Serves `ForwardsOn` and its source (`MachinePorts`) on `host`. */
export function serveForwardsOn(host: FacetHost<P4Principal>): void {
	host.serve(MachinePorts, ({ machine, kind }, self) => {
		const carriers = self.registry(ForwardCarriers);
		const followed = self.follow(carriers, async (table, observer, ctx) => {
			const carrier = table.get(kind)?.value;
			return carrier === undefined ? { value: NONE, detach: () => {} } : carrier.follow(machine, observer, ctx);
		});
		// A follow that failed while activating fails the object; the registry's next value retries it.
		self.retryOn(carriers);
		return {
			status: self.derive([followed], ([now]) => now.status),
			// Attached only while a list reads it: the forwards now, then each change told as the splices that make it.
			forwards: self.ordered(async (observer: FollowObserver<Forward[]>, ctx) => {
				const watch = await followed.watch(ctx);
				let before = byPort(watch.value.forwards);
				let failed = false;
				watch.start(async (call, context) => {
					if (call.kind === "failed") {
						failed = true;
						return observer.advance(call, context);
					}
					const after = byPort(call.value.forwards);
					// After a failure the next value is told whole, also when it equals the last one.
					const ops = failed ? [["r", after] as const] : sortedSplices(before, after, ForwardOrder);
					failed = false;
					before = after;
					if (ops.length > 0) observer.advance({ kind: "value", value: after, ops, retired: false }, context);
				});
				return { value: before, detach: () => void watch.stop() };
			}),
		};
	});
	host.serve(
		ForwardsOn,
		({ machine }, _principal, { kind }, self) => {
			const source = self.get(MachinePorts, { machine, kind });
			// Whole: a machine's forwards are few.
			return { status: source.status, forwards: self.list("forwards", source.forwards).value };
		},
		{ admit: admitReader },
	);
}

/** `forwards` in `ForwardOrder`: by port, then id, by UTF-16 code unit (a new array: `sortedSplices` keeps rows in it). */
function byPort(forwards: readonly Forward[]): Forward[] {
	return [...forwards].sort((a, b) =>
		a.port !== b.port ? a.port - b.port : a.forward < b.forward ? -1 : a.forward > b.forward ? 1 : 0,
	);
}

/** The denial of a caller without Read on the port forwards there, or who doesn't see the machine there. */
const NOT_LET_IN: Admission<never> = deny("ports: no port forwards to read here", messages.message("notLetIn"));

/** `ForwardsOn`'s admission: see the file's head. One value per kind, so an unchanged answer re-admits nobody. */
function admitReader(
	{
		workspace,
		forwards,
		machine,
	}: { readonly workspace: WorkspaceId; readonly forwards: PortsId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<{ kind: KindName }>> {
	const answers = givesTo(self, workspace, callerOfPrincipal(principal));
	let last: Admission<{ kind: KindName }> | undefined;
	// The params' ids are the caller's text: a row of the answers only by its own key (`Object.hasOwn`).
	return self.derive([answers], ([given]) => {
		const reads = Object.hasOwn(given, forwards) && given[forwards]!.ticks.includes("read");
		const seen = Object.hasOwn(given, machine) ? given[machine]! : undefined;
		if (!reads || seen === undefined || seen.implements !== MachineV1.name) return NOT_LET_IN;
		if (last?.kind !== "allow" || last.value.kind !== seen.kind) last = allow({ kind: seen.kind });
		return last;
	});
}
