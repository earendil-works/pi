// The ssh plugin's store (`pi.ssh.store`): each SSH host's own data, one document per host keyed by its id.
// Read by key, never listed: a document, not a table. It checks no caller and orders nothing: `SshAccess` is its one
// writer. No secret itself ever reaches it, only the vault's tokens; replaced ones wait here until they left the agent
// and the vault.

import {
	arr,
	type FacetHost,
	int,
	keyed,
	lit,
	method,
	obj,
	opt,
	type PiRoamPrincipal,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { SshHostId } from "./contract.ts";
import { sshPlugin } from "./plugin.ts";

/** A host's sign-in as stored: the vault's tokens (`passphrase`: `""` for a key without one), never a secret. */
const StoredSignIn = union([
	obj({ kind: lit("password"), token: str() }),
	obj({ kind: lit("managed"), token: str(), publicKey: str() }),
	obj({ kind: lit("pasted"), token: str(), publicKey: str(), passphrase: str() }),
	obj({ kind: lit("system"), identityFile: opt(str()) }),
]);

/** A host's sign-in as stored (see `StoredSignIn`). */
export type StoredSignIn = Static<typeof StoredSignIn>;

/** An SSH host's stored data: the contract's address and host keys, unbounded (the arguments' schemas bound them). */
const Stored = obj({
	address: obj({ host: str(), port: opt(int()), user: opt(str()) }),
	hostKeys: arr(str()),
	signIn: StoredSignIn,
	/** Counts the changes of the trusted keys and the sign-in: a connection made before one is out of date. */
	revision: int(),
	/**
	 * Vault tokens replaced: each leaves the agent (a key, by its public key; `""` for a password or a passphrase), then
	 * the vault, then this list (a retry finishes it).
	 */
	retired: arr(obj({ token: str(), publicKey: str() })),
});

/** An SSH host's stored data (see `Stored`). */
export type StoredHost = Static<typeof Stored>;

/** Every SSH host's data, by its id; absent until made (`at` answers a blank host). */
const Hosts = sshPlugin.document("hosts", {
	schema: Stored,
	version: 1,
	keyed: true,
	persist: true,
	initial: () => ({
		address: { host: "" },
		hostKeys: [],
		signIn: { kind: "system" as const },
		revision: 0,
		retired: [],
	}),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The SSH hosts' data and its writes. */
export const SshStore = sshPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** SSH host `key`'s data: `get` answers `undefined` until it is made, `at` a blank host. */
		hosts: keyed(Stored),
		/** Writes SSH host `thing`'s whole data. */
		set: method(obj({ thing: SshHostId, host: Stored })),
		/** Removes SSH host `thing`'s data. Safe to repeat. */
		clear: method(obj({ thing: SshHostId })),
	},
});

/** Serves `SshStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SshStore, (_params, self) => {
		const hosts = self.document(Hosts);
		return {
			hosts,
			set: async ({ thing, host: value }, ctx) => {
				await hosts.change(
					thing,
					(draft) => {
						draft.address = value.address;
						draft.hostKeys = value.hostKeys;
						draft.signIn = value.signIn;
						draft.revision = value.revision;
						draft.retired = value.retired;
					},
					ctx,
				);
				return null;
			},
			clear: async ({ thing }, ctx) => {
				await hosts.retire(thing, ctx);
				return null;
			},
		};
	});
}
