// `SshTargets { workspace, machine }` on the server: a session's worker's way to an SSH host it works on. Admitted for
// the session's agent only, live, while the machine rule lets it work there (Work on that SSH host in that workspace,
// from the things layer's answer); `target` prepares the host on the server (`SshAccess`) and answers what the worker's
// own connection needs, never a key.

import {
	type Admission,
	type AdmitSelf,
	allow,
	constant,
	deny,
	type FacetHost,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/p4/v1/server";
import { machineAvailable } from "@earendil-works/p4/v1/server/environments";
import { SshAccess } from "./access.ts";
import { SshHost, type SshHostId } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshTargets } from "./own.ts";

/** Serves `SshTargets` on `host`. */
export function serveTargets(host: FacetHost<P4Principal>): void {
	host.serve(
		SshTargets,
		({ machine }, _principal, _admitted, self) => {
			const access = self.get(SshAccess, {});
			return { target: (ctx) => access.prepare({ machine }, ctx) };
		},
		{ admit: admitWorking },
	);
}

/** The denial of a caller that is no agent with Work on the SSH host there. */
const NOT_WORKING: Admission<never> = deny(
	"ssh: not an agent working on this SSH host here",
	messages.message("notAgent"),
);

/** An admitted agent's admission: one value, so an unchanged one re-admits nobody. */
const WORKING: Admission<Record<string, never>> = allow({});

/** `SshTargets`' admission: an agent whose answer on `machine` in `workspace` is an SSH host's with Work, live. */
function admitWorking(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: SshHostId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<Record<string, never>>> {
	const caller = callerOfPrincipal(principal);
	if (caller.kind !== "agent") return constant(NOT_WORKING);
	const answers = givesTo(self, workspace, caller);
	return self.derive([answers], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers object is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		return answer?.kind === SshHost.name && machineAvailable(caller, answer) ? WORKING : NOT_WORKING;
	});
}
