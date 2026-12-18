// `MachineProfiles { workspace, machine }` on the server: a machine's shells as reached from a workspace, for its Settings,
// a session's New menu and the agents' terminals. The list is the machine's one source (`MachineShells`), the choice the
// machine's (`ShellChoices`), both shared by every workspace. Admitted by the machine rule, live: a person with Use, an
// agent with Work; the admission carries the machine's kind, which the list is reached by.

import {
	type Admission,
	type AdmitSelf,
	allow,
	deny,
	type FacetHost,
	type FollowObserver,
	forbidden,
	invalid,
	type KindName,
	type P4Principal,
	type Watchable,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { callerOfPrincipal, givesTo } from "@earendil-works/p4/v1/server";
import { machineDenial } from "./contract.server.ts";
import { type MachineId, MachineProfiles, MachineV1, type ProfilesRead } from "./contract.ts";
import { MachineShells } from "./machine-shells.ts";
import { messages } from "./messages.ts";
import { machineShell, ShellChoices } from "./shell-choices.ts";

/** Serves `MachineProfiles` on `host`. */
export function serveMachineProfiles(host: FacetHost<P4Principal>): void {
	host.serve(
		MachineProfiles,
		({ machine }, principal, { kind }, self) => {
			const shells = self.get(MachineShells, { machine, kind });
			const choices = self.get(ShellChoices, {});
			const chosen = machineShell(self, machine);
			const person = callerOfPrincipal(principal).kind === "person";
			return {
				chosen,
				// The machine's list as it tells it, its later lists too (the lookup completed, a refresh).
				listed: self.follow(async (observer: FollowObserver<ProfilesRead>, ctx) => {
					const watch = await shells.listed.watch(ctx);
					watch.start(async (call, context) => observer.advance(call, context));
					return { value: watch.value, detach: () => void watch.stop() };
				}),
				refresh: async (args, ctx) => shells.refresh(args, ctx),
				execution: async (_args, ctx) => {
					if (chosen.value !== null) return chosen.value;
					// The default is in the daemon's first answer: no wait for the rest of its lookup. A machine that can't list
					// its shells (no daemon, an old one, unreachable) names none.
					const known = await shells.list({ complete: false }, ctx).catch(() => {
						ctx.abortSignal?.throwIfAborted();
						return undefined;
					});
					return known?.profiles.find((profile) => profile.id === known.execution) ?? null;
				},
				choose: async ({ profile }, ctx) => {
					// The agents run their commands in it: only people choose it.
					if (!person) throw forbidden("environments: only people choose where a machine's commands run");
					if (profile === null) return choices.choose({ machine, profile: null }, ctx);
					// The daemon's own row: its name and language are what the prompt says, never a caller's.
					const listed = (await shells.list({ complete: true }, ctx)).profiles.find((each) => each.id === profile);
					if (listed === undefined)
						throw invalid("args", `environments: machine ${machine} has no shell ${profile}`, {
							message: messages.message("noSuchShell"),
						});
					return choices.choose({ machine, profile: listed }, ctx);
				},
			};
		},
		{ admit: admitByRule },
	);
}

/**
 * `MachineProfiles`' admission: a person or an agent to whom the machine rule gives the machine in the workspace (Use,
 * Work), live, admitted with the machine's kind; else denied with the rule's message. An answer on a thing that is no
 * machine is none. One admission per kind, so an unchanged answer re-admits nobody.
 */
function admitByRule(
	{ workspace, machine }: { readonly workspace: WorkspaceId; readonly machine: MachineId },
	principal: P4Principal,
	self: AdmitSelf,
): Watchable<Admission<{ kind: KindName }>> {
	const caller = callerOfPrincipal(principal);
	let last: { readonly kind: KindName; readonly admission: Admission<{ kind: KindName }> } | undefined;
	return self.derive([givesTo(self, workspace, caller)], ([answers]) => {
		// `machine` is the caller's text: an inherited property of the answers is no answer.
		const answer = Object.hasOwn(answers, machine) ? answers[machine] : undefined;
		const machineAnswer = answer?.implements === MachineV1.name ? answer : undefined;
		const denial = machineDenial(machine, caller, machineAnswer);
		if (denial !== undefined || machineAnswer === undefined) {
			const refused = denial ?? { text: "environments: no machine here", message: messages.message("notHere") };
			return deny(refused.text, refused.message);
		}
		if (last?.kind !== machineAnswer.kind)
			last = { kind: machineAnswer.kind, admission: allow({ kind: machineAnswer.kind }) };
		return last.admission;
	});
}
