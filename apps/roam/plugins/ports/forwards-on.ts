// `ForwardsOn { workspace, machine }` on the server: a machine's forwards, live, as its kind's carrier keeps
// them, through one private object per machine (`MachinePorts`) shared by every reader. It follows the carriers
// registry, so a carrier changing by a reload attaches again. Only the forwards that changed are told
// (`sortedSplices`): an unchanged forward keeps its row and sends nothing.
//
// Admission (a person the machine rule lets use or watch the machine at the place) comes from what the place gives
// (`givesTo`, live: a role taken away ends the hold) and carries the machine's kind, so the follow never asks the
// caller. Its methods are an owner's (`owner.ts`) with Use on the machine now (`carrierFor`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	type Ctx,
	constant,
	deny,
	type FacetHost,
	type FollowObserver,
	KindName,
	ordered,
	type PiRoamPrincipal,
	sortedSplices,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { callerOfPrincipal, givesTo, Things } from "@earendil-works/pi-roam/v1/server";
import { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import { ForwardCarriers } from "./contract.server.ts";
import { Forward, ForwardStatus, ForwardsOn, type MachineForwards, type PortsId, PortsKind } from "./contract.ts";
import { carrierFor } from "./machine-carrier.ts";
import { messages } from "./messages.ts";
import { ForwardsOnV1 } from "./own.ts";
import { ownerOf } from "./owner.ts";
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
export function serveForwardsOn(host: FacetHost<PiRoamPrincipal>): void {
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
		ForwardsOnV1,
		({ machine }, _principal, { kind }, self) => {
			const source = self.get(MachinePorts, { machine, kind });
			return { status: source.status, forwards: self.list("forwards", source.forwards).value };
		},
		{ admit: admitViewer },
	);
	host.serve(
		ForwardsOn,
		({ workspace, machine }, principal, { kind }, self) => {
			const source = self.get(MachinePorts, { machine, kind });
			const things = self.get(Things, {});
			const carriers = self.registry(ForwardCarriers);
			const rules = self.registry(MachineRules);
			const caller = callerOfPrincipal(principal);
			const carrier = (ctx: Ctx) => carrierFor(rules, things, carriers.value, workspace, machine, caller, ctx);
			return {
				status: source.status,
				// Whole: a machine's forwards are few.
				forwards: self.list("forwards", source.forwards).value,
				open: async (request, ctx) => {
					const opened = { kind: "person", person: await ownerOf(caller, ctx) } as const;
					return (await carrier(ctx)).open(machine, { ...request, opened }, ctx);
				},
				setPublic: async (request, ctx) => {
					await ownerOf(caller, ctx);
					return (await carrier(ctx)).setPublic(machine, request, ctx);
				},
				close: async ({ forward }, ctx) => {
					await ownerOf(caller, ctx);
					await (await carrier(ctx)).close(machine, forward, ctx);
					return null;
				},
			};
		},
		{ admit: admitViewer },
	);
}

/** `forwards` in `ForwardOrder`: by port, then id, by UTF-16 code unit (a new array: `sortedSplices` keeps rows in it). */
function byPort(forwards: readonly Forward[]): Forward[] {
	return [...forwards].sort((a, b) =>
		a.port !== b.port ? a.port - b.port : a.forward < b.forward ? -1 : a.forward > b.forward ? 1 : 0,
	);
}

/** The denial of a caller who is no person, or who may neither use nor watch the machine there. */
const NOT_LET_IN: Admission<never> = deny("ports: no port forwards to read here", messages.message("notLetIn"));

/** `ForwardsOn`'s admission: see the file's head. One value per kind, so an unchanged answer re-admits nobody. */
function admitViewer(
	{
		workspace,
		machine,
		forwards,
	}: { readonly workspace: WorkspaceId; readonly machine: MachineId; readonly forwards?: PortsId },
	principal: PiRoamPrincipal,
	self: AdmitSelf,
): Watchable<Admission<{ kind: KindName }>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "person") return constant(NOT_LET_IN);
	const answers = givesTo(self, workspace, caller);
	let last: Admission<{ kind: KindName }> | undefined;
	// The params' id is the caller's text: a row of the answers only by its own key (`Object.hasOwn`).
	return self.derive([answers, self.registry(MachineRules)], ([given, rules]) => {
		// The published list additionally requires Read on these tools. A different thing with a Read tick won't do.
		if (forwards !== undefined) {
			const tools = Object.hasOwn(given, forwards) ? given[forwards] : undefined;
			if (tools?.kind !== PortsKind.name || !tools.ticks.includes("read")) return NOT_LET_IN;
		}
		const seen = Object.hasOwn(given, machine) ? given[machine]! : undefined;
		if (seen === undefined || rules.decideIn({ given, machine, caller }).kind === "none") return NOT_LET_IN;
		if (last?.kind !== "allow" || last.value.kind !== seen.kind) last = allow({ kind: seen.kind });
		return last;
	});
}
