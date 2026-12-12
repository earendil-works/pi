// `ForwardsOn { workspace, forwards, machine }` on the server: a machine's forwards, live, as its kind's carrier keeps
// them (Chord's `self.follow` over the carriers registry: a carrier changing, by a reload, attaches again). Admitted
// while the caller has Read on the port forwards thing at the place and sees the machine there, both from what the
// place gives them (`givesTo`, live: a role taken away ends the hold); the admission carries the machine's kind, so the
// follow never asks the caller. A kind without a carrier has none (`none`).

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type KindName,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import { callerOfPrincipal, givesTo } from "@earendil-works/p4/v1/server";
import { ForwardCarriers } from "./contract.server.ts";
import { ForwardsOn, type MachineForwards, type PortsId } from "./contract.ts";
import { messages } from "./messages.ts";

/** A machine whose kind carries no forwards. */
const NONE: MachineForwards = { status: { kind: "none" }, forwards: [] };

/** Serves `ForwardsOn` on `host`. */
export function serveForwardsOn(host: FacetHost<P4Principal>): void {
	host.serve(
		ForwardsOn,
		({ machine }, _principal, { kind }, self) => {
			const carriers = self.registry(ForwardCarriers);
			const forwards = self.follow(carriers, async (table, observer, ctx) => {
				const carrier = table.get(kind)?.value;
				return carrier === undefined ? { value: NONE, detach: () => {} } : carrier.follow(machine, observer, ctx);
			});
			// A follow that failed while activating fails the object; the registry's next value retries it.
			self.retryOn(carriers);
			return { machine: forwards };
		},
		{ admit: admitReader },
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
