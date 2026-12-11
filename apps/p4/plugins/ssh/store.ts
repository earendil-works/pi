// The ssh plugin's store (`pi.ssh.store`): each SSH host's own data, one keyed document per host (the key is its id):
// its address, the host keys its maker or editor trusted, its sign-in (for a password, a key or a passphrase only the
// vault's token, and a key's public key), the revision of its trust and sign-in, and the vault tokens replaced since
// that still wait to leave the agent and the vault. Read by key, never listed: a document, not a table. It checks no
// caller and orders nothing: `SshAccess` is its one writer. Server only; no secret itself ever reaches it. Version 2
// split the sign-in from the address (a password and a pasted key joined Pi's key and the machine's own); version 1's
// documents migrate when read.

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

/** Version 1's stored host: the key inside the address, Pi's key's token and public key beside it. */
export const StoredV1 = obj({
	address: obj({
		host: str(),
		user: opt(str()),
		port: opt(int()),
		key: union([obj({ kind: lit("managed") }), obj({ kind: lit("system"), identityFile: opt(str()) })]),
	}),
	hostKeys: arr(str()),
	token: str(),
	publicKey: str(),
	revision: int(),
	retired: arr(obj({ token: str(), publicKey: str() })),
});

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

/** Version 1's host as version 2 stores it: Pi's key or the machine's own, moved out of the address. */
export function migrateHost(old: Static<typeof StoredV1>): StoredHost {
	const { host, user, port, key } = old.address;
	const address = { host, ...(port === undefined ? {} : { port }), ...(user === undefined ? {} : { user }) };
	const signIn: StoredSignIn =
		key.kind === "managed"
			? { kind: "managed", token: old.token, publicKey: old.publicKey }
			: { kind: "system", ...(key.identityFile === undefined ? {} : { identityFile: key.identityFile }) };
	return { address, hostKeys: old.hostKeys, signIn, revision: old.revision, retired: old.retired };
}

/** Every SSH host's data, by its id; absent until made (`at` answers a blank host). */
const Hosts = sshPlugin.document("hosts", {
	schema: Stored,
	version: 2,
	keyed: true,
	persist: true,
	initial: () => ({
		address: { host: "" },
		hostKeys: [],
		signIn: { kind: "system" as const },
		revision: 0,
		retired: [],
	}),
	// The only older version is 1.
	migrate: (old) => migrateHost(old as Static<typeof StoredV1>),
	// Each write replaces the whole value: only the latest is kept, and a load replays nothing.
	checkpointWhen: () => true,
});

/** The SSH hosts' data and its writes. */
export const SshStore = sshPlugin.local("store", {
	version: 2,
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
