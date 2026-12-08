// The ssh plugin's store (`p4.ssh.store`): each SSH host's own data, one keyed document per host (the key is its id):
// its address, the host keys its maker or editor trusted, for a key Pi made the vault's token for its private key and
// its public key, the revision of its trust and key, and the keys Pi made it that still wait to leave the agent and the
// vault. Read by key, never listed: a document, not a table. It checks no caller and orders nothing: `SshAccess` is its
// one writer. Server only; the private key itself never reaches it.

import {
	arr,
	type FacetHost,
	int,
	keyed,
	lit,
	method,
	obj,
	opt,
	type P4Principal,
	type Static,
	str,
	union,
} from "@earendil-works/p4/v1";
import { SshHostId } from "./contract.ts";
import { sshPlugin } from "./plugin.ts";

/** An SSH host's stored data: the contract's address and host keys, unbounded (the arguments' schemas bound them). */
const Stored = obj({
	address: obj({
		host: str(),
		user: opt(str()),
		port: opt(int()),
		key: union([obj({ kind: lit("managed") }), obj({ kind: lit("system"), identityFile: opt(str()) })]),
	}),
	hostKeys: arr(str()),
	/** The vault's token for the private key Pi made; `""` with the machine's own key. */
	token: str(),
	/** That key's public key, an `authorized_keys` line; `""` with the machine's own key. */
	publicKey: str(),
	/** Counts the changes of the trusted keys and the key: a connection made before one is out of date. */
	revision: int(),
	/** Keys Pi made the host and replaced: each leaves the agent, then the vault, then this list (a retry finishes it). */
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
		address: { host: "", key: { kind: "system" as const } },
		hostKeys: [],
		token: "",
		publicKey: "",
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
export function serveStore(host: FacetHost<P4Principal>): void {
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
						draft.token = value.token;
						draft.publicKey = value.publicKey;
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
