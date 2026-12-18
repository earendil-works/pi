// Each machine's chosen shell for commands, a terminal profile of its own (`shell` on the machine, `MachineV2`): one keyed
// document per machine, shared by every place the machine is reached from, never listed (so a document, not a table),
// written by people only (`MachineProfiles.choose`), gone with the machine (`machineGone`). Server only: other plugins'
// machine kinds read it through `machineShell`.

import {
	type FacetHost,
	keyed,
	method,
	nul,
	obj,
	type P4Principal,
	type Self,
	str,
	union,
	type Watchable,
} from "@earendil-works/p4/v1";
import { MachineId, type TerminalProfile } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * A profile as stored: the wire's fields without their bounds (stored data carries none, so a changed rule there
 * changes nothing stored). Its name and language are the daemon's at the choice: what Settings shows of a shell the
 * machine no longer has, and what the prompt names.
 */
const StoredProfile = obj({ id: str(), name: str(), language: str() });

/** A machine's choice: its profile, `null` for the machine's default. */
const Choice = obj({ profile: union([StoredProfile, nul()]) });

/** Each machine's choice, the machine's default until a person chooses. */
const Choices = environmentsPlugin.document("execution-profiles", {
	schema: Choice,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ profile: null }),
	// One small value: each write stores it whole as a new base, so a load replays nothing.
	checkpointWhen: () => true,
});

/** The chosen shells and their writes. */
export const ShellChoices = environmentsPlugin.local("shell-choices", {
	version: 1,
	params: {},
	members: {
		/** Machine `key`'s choice: `get` answers `undefined` until first written, `at` the machine's default. */
		choices: keyed(Choice),
		/** Sets machine `machine`'s shell for commands (`null`: the machine's default), as its daemon lists it. */
		choose: method(obj({ machine: MachineId, profile: union([StoredProfile, nul()]) })),
		/** Removes machine `machine`'s choice. Safe to repeat. */
		clear: method(obj({ machine: MachineId })),
	},
});

/** Serves `ShellChoices` on `host`. */
export function serveShellChoices(host: FacetHost<P4Principal>): void {
	host.serve(ShellChoices, (_params, self) => {
		const choices = self.document(Choices);
		return {
			choices,
			choose: ({ machine, profile }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(choices, machine)).profile = profile;
					return null;
				}, ctx),
			clear: async ({ machine }, ctx) => {
				await choices.retire(machine, ctx);
				return null;
			},
		};
	});
}

/**
 * Machine `machine`'s chosen shell for commands, live (`null`: the machine's default): what a machine kind's
 * `implement` answers as `shell`. `self` is the kind's object's; pinned for it, loaded before it goes live.
 */
export function machineShell(
	self: Pick<Self, "get" | "derive">,
	machine: MachineId,
): Watchable<TerminalProfile | null> {
	const choice = self.get(ShellChoices, {}).choices.at(machine);
	return self.derive([choice], ([{ profile }]) => profile);
}
