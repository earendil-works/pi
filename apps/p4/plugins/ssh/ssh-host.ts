// The SSH host kind on the server (`thingServer`): its object over the store (the address, the sign-in as shown, the
// trusted keys' fingerprints and the last connection problem, live, under Edit; `status` the keeper's), and its hooks.
// Every write goes through the hosts' one writer (`SshAccess`, one at a time per host): a make stores the address, the
// trusted keys and the sign-in (a staged secret of the maker's, into the vault) before the make commits; `setAddress`
// and `setSignIn` change them and start the connection over (`reconnectMachine`); `deleted` drops the connection
// (`machineGone`) and what the server keeps for the host. The writer checks who may: this machine's own SSH setup (the
// server user's configuration, agent and key files) is an owner's, and a saved secret never goes to a new destination.

import type { FacetHost, P4Principal } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { machineGone, machineStatus, reconnectMachine } from "@earendil-works/p4/v1/server/environments";
import { SshAccess } from "./access.ts";
import { type SignInView, SshHost } from "./contract.ts";
import { fingerprintOf } from "./fingerprint.ts";
import { SshStore, type StoredSignIn } from "./store.ts";

/** Serves the SSH host kind on `host`. */
export function serveSshHost(host: FacetHost<P4Principal>): void {
	thingServer(host, SshHost, {
		implement: ({ thing, caller, self }) => {
			const store = self.get(SshStore, {});
			const access = self.get(SshAccess, {});
			// Pinned for this object: loaded before it goes live, kept while it lives.
			const value = store.hosts.at(thing);
			const problem = access.problems.at(thing);
			// Edit is people's: the caller is a person (or the server, which may anything).
			const person = caller.kind === "person" ? caller.person : undefined;
			return {
				status: machineStatus(self, thing),
				address: () => self.derive([value], ([stored]) => stored.address),
				signIn: () => self.derive([value], ([stored]) => viewOf(stored.signIn)),
				hostKey: () => self.derive([value], ([stored]) => stored.hostKeys.map(fingerprintOf)),
				problem: () => self.derive([problem], ([last]) => last.problem),
				setAddress: async ({ address, hostKeys, signIn }, ctx) => {
					const fresh = signIn === undefined ? {} : { signIn };
					const who = person === undefined ? {} : { person };
					await access.change({ machine: thing, address, hostKeys, ...fresh, ...who }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
				setSignIn: async ({ signIn }, ctx) => {
					await access.changeSignIn({ machine: thing, signIn, ...(person === undefined ? {} : { person }) }, ctx);
					await reconnectMachine(thing, ctx);
					return null;
				},
			};
		},
		making: async ({ thing, input, by }, ctx) => {
			// A person's make is checked as theirs; server code (a plugin's make) may use the machine's setup.
			const person = by.kind === "person" ? by.person : undefined;
			const access = await ctx.get(SshAccess, {});
			await access.create({ machine: thing, ...input, ...(person === undefined ? {} : { person }) }, ctx);
		},
		deleted: async (thing, ctx) => {
			await machineGone(thing, ctx);
			await (await ctx.get(SshAccess, {})).forget({ machine: thing }, ctx);
		},
	});
}

/** A stored sign-in as Edit holders see it: no secret, no token. */
function viewOf(signIn: StoredSignIn): SignInView {
	switch (signIn.kind) {
		case "password":
			return { kind: "password" };
		case "managed":
			return { kind: "managed", publicKey: signIn.publicKey, ...fingerprintOf(signIn.publicKey) };
		case "pasted":
			return { kind: "pasted", ...fingerprintOf(signIn.publicKey), passphrase: signIn.passphrase !== "" };
		case "system":
			return signIn;
	}
}
