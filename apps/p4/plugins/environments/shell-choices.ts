// Each machine's chosen shells, terminal profiles of its own: its shell for commands (`shell` on the machine,
// `MachineV2`) and its shell for terminals (what New and the agents' terminals open). One keyed document entry per
// machine, shared by every place the machine is reached from, never listed (so a document, not a table), written by
// people only (`MachineProfiles.choose`), gone with the machine (`machineGone`). Server only: other plugins' machine kinds
// read the shell for commands through `machineShell`.

import {
	type FacetHost,
	keyed,
	method,
	nul,
	obj,
	type P4Principal,
	type Self,
	type Static,
	str,
	union,
	type Watchable,
} from "@earendil-works/p4/v1";
import { MachineId, ShellUse, type TerminalProfile } from "./contract.ts";
import { environmentsPlugin } from "./plugin.ts";

/**
 * A profile as stored: the wire's fields without their bounds (stored data carries none, so a changed rule there
 * changes nothing stored). Its name and language are the daemon's at the choice: what Settings shows of a shell the
 * machine no longer has, and what the prompt names.
 */
const StoredProfile = obj({ id: str(), name: str(), language: str() });

/** A shell as chosen: its profile, `null` for the machine's default. */
const Chosen = union([StoredProfile, nul()]);

/** A machine's choices: its shell for commands and its shell for terminals. */
const Choice = obj({ commands: Chosen, terminals: Chosen });

/** Each machine's choices, the machine's defaults until a person chooses. */
const Choices = environmentsPlugin.document("shell-choices", {
	schema: Choice,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({ commands: null, terminals: null }),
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
		/** Sets machine `machine`'s shell for `use` (`null`: the machine's default), as its daemon lists it. */
		choose: method(obj({ machine: MachineId, use: ShellUse, profile: Chosen })),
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
			choose: ({ machine, use, profile }, ctx) =>
				self.tx(async (tx) => {
					(await tx.draft(choices, machine))[use] = profile;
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
	return self.derive([chosenShells(self, machine)], ([{ commands }]) => commands);
}

/** Machine `machine`'s chosen shells, live (each `null`: the machine's default), as `self`'s object reads them. */
export function chosenShells(self: Pick<Self, "get">, machine: MachineId): Watchable<Static<typeof Choice>> {
	return self.get(ShellChoices, {}).choices.at(machine);
}
