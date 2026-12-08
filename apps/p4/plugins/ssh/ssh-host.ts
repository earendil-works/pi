// The SSH host kind on the server (`thingServer`): its object over the store (the address and public key live, under
// Edit; `status` the keeper's), and its hooks. Every write goes through the hosts' one writer (`SshAccess`, one at a
// time per host): a make stores the address, the trusted keys and Pi's key if chosen before the make commits;
// `setAddress` changes them and starts the connection over (`reconnectMachine`); `deleted` drops the connection
// (`machineGone`) and what the server keeps for the host. This machine's own SSH setup (the server user's
// configuration, agent and key files) is an owner's to hand out: a maker or editor who is no owner is refused it.

import { type Ctx, type FacetHost, forbidden, type P4Principal, type PersonId } from "@earendil-works/p4/v1";
import {
	callerKey,
	machineGone,
	machineStatus,
	OwnerAccess,
	reconnectMachine,
	thingServer,
} from "@earendil-works/p4/v1/server";
import { SshAccess } from "./access.ts";
import { type SshAddress, SshHost } from "./contract.ts";
import { messages } from "./messages.ts";
import { SshStore } from "./store.ts";

/** Serves the SSH host kind on `host`. */
export function serveSshHost(host: FacetHost<P4Principal>): void {
	thingServer(host, SshHost, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(SshStore, {});
			const access = self.get(SshAccess, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.hosts.at(thing);
			return {
				status: machineStatus(self, thing),
				address: () => self.derive([value], ([stored]) => stored.address),
				publicKey: () => self.derive([value], ([stored]) => stored.publicKey),
				setAddress: async ({ address, hostKeys }, ctx) => {
					// Edit is people's: the caller is a person (or the server, which may).
					await checkKey(address, caller.kind === "person" ? caller.person : undefined, ctx);
					await access.change({ machine: thing, address, hostKeys }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input, by }, ctx) => {
			// A person's make is checked as theirs; server code (a plugin's make) may use the machine's setup.
			await checkKey(input.address, by.kind === "person" ? by.person : undefined, ctx);
			await (await ctx.get(SshAccess, {})).create({ machine: thing, ...input }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(SshAccess, {})).forget({ machine: thing }, ctx);
		},
	});
}

/**
 * Refuses `address` to `person` when it uses this machine's own SSH setup and `person` is no owner; `undefined` is
 * server code, which may.
 */
async function checkKey(address: SshAddress, person: PersonId | undefined, ctx: Ctx<P4Principal>): Promise<void> {
	if (address.key.kind !== "system" || person === undefined) return;
	// A caller key reads the person's id alone (the name is no part of it).
	const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
	if (access.owner.value) return;
	throw forbidden("ssh: only an owner may use this machine's SSH setup", {
		message: messages.message("systemOwnerOnly"),
	});
}
