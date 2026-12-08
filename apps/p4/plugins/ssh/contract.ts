// The SSH host (target §7): the ssh plugin's kind `p4.ssh.host`, a machine reached over SSH, implementing
// `p4.environments.machine`. Its address (host, user, port, and which key: one Pi makes and keeps in the vault, or the
// server machine's own SSH setup, an owner's to hand out) is its own data, which Edit gives with `setAddress`, people
// only; the interface gives `status`, Read, Use and Work. People make hosts and change the address as Editors. A make
// hands over the address and the host keys the maker compared and trusted, never a secret. `SshHostKeyScan
// { workspace }` reads a host's keys for that step, for a person who may make an SSH host there; `SshTargets
// { workspace, machine }` hands a session's worker what its own connection needs, for an agent with Work there. Data
// only: every facet imports it.

import {
	arr,
	editor,
	type IdOf,
	int,
	lit,
	MachineV1,
	method,
	obj,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { messages } from "./messages.ts";
import { sshPlugin } from "./plugin.ts";

/** Text `ssh` takes as one word: no leading `-` (an option), no whitespace or control characters. */
const SSH_WORD = "^[^\\s\\x00-\\x1f\\x7f-][^\\s\\x00-\\x1f\\x7f]*$";

/** A host name, an address or an alias of the server machine's `~/.ssh/config`. */
export const SshHostName = str({ min: 1, max: 255, pattern: SSH_WORD });

/** Which key the host is reached with: one Pi makes (its private key in the vault), or the server machine's own. */
export const SshKey = union([
	obj({ kind: lit("managed") }),
	// ssh's own defaults, agent and `~/.ssh/config`, or a private key file on the server's machine.
	obj({ kind: lit("system"), identityFile: opt(str({ min: 1, max: 4096, pattern: '^[^"\\x00-\\x1f\\x7f]+$' })) }),
]);

/** Which key the host is reached with (see `SshKey`). */
export type SshKey = Static<typeof SshKey>;

/** Where an SSH host is: its host, the user (ssh's default without one), the port (22 without one) and its key. */
export const SshAddress = obj({
	host: SshHostName,
	user: opt(str({ min: 1, max: 255, pattern: SSH_WORD })),
	port: opt(int({ min: 1, max: 65_535 })),
	key: SshKey,
});

/** Where an SSH host is (see `SshAddress`). */
export type SshAddress = Static<typeof SshAddress>;

/** One host key as the person trusted it: its type and its key, as a known-hosts line has them after the host. */
export const SshHostKey = str({
	max: 16_384,
	pattern: "^(ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9-]+|sk-[a-z0-9@.-]+) [A-Za-z0-9+/]+={0,2}$",
});

/** The host keys a person trusted (a host presents one per key type). */
export const SshHostKeys = arr(SshHostKey, { max: 16 });

/** What a make hands over: the address, and the host keys the maker compared and trusted (never a secret). */
export const SshHostInput = obj({ address: SshAddress, hostKeys: arr(SshHostKey, { min: 1, max: 16 }) });

/** What a make hands over (see `SshHostInput`). */
export type SshHostInput = Static<typeof SshHostInput>;

/** An SSH host: a machine reached over SSH; Edit gives its address, its public key and `setAddress`. */
export const SshHost = sshPlugin.thing("host", {
	implements: MachineV1,
	version: 1,
	// People who make and configure in a place (Editor) add hosts; agents don't.
	make: { atLeast: editor, for: "people" },
	state: {
		address: SshAddress,
		/** The public key of the key Pi made for it, for the host's `authorized_keys`; `""` with the machine's own. */
		publicKey: str(),
	},
	methods: {
		/**
		 * Changes the address. A new host or port needs the host keys the person trusted for it (`hostKeys`); with the
		 * same ones, `hostKeys` empty keeps the trusted keys. The connection starts over.
		 */
		setAddress: method(obj({ address: SshAddress, hostKeys: SshHostKeys })),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["address", "publicKey", "setAddress"],
			atLeast: editor,
		},
	},
	input: SshHostInput,
});

/** An SSH host's id. */
export type SshHostId = IdOf<typeof SshHost>;
export const SshHostId = str<SshHostId>();

/** What a host key scan found: each key (as `SshHostKey`) and its fingerprint lines (`ssh-keygen -l`). */
export const ScannedKeys = obj({ keys: SshHostKeys, fingerprints: arr(str()) });

/** Where to scan: an address's host, user and port. */
export const ScanTarget = obj({
	host: SshHostName,
	user: opt(str({ min: 1, max: 255, pattern: SSH_WORD })),
	port: opt(int({ min: 1, max: 65_535 })),
});

/**
 * Reading a host's keys before a make or a new address, for a person who may make an SSH host in `workspace` (the
 * make's own rule): a scan is a network probe from the server's machine.
 */
export const SshHostKeyScan = sshPlugin.remote("host-keys", {
	version: 1,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		/** The keys the host at `host`, `user`, `port` presents, and their fingerprints; trusts nothing. */
		scan: method(ScanTarget, ScannedKeys),
	},
});

/**
 * What a connection to an SSH host needs on the server's machine: the address, the known-hosts file and alias its keys
 * are trusted under, for a key Pi made its public key file, the agent holding it (never the key) and the ssh
 * configuration with only the host's route, and the host's revision (a change of its trust or key replaces a
 * connection made before).
 */
export const SshTarget = obj({
	host: str(),
	user: opt(str()),
	port: opt(int()),
	identityFile: opt(str()),
	identityAgent: opt(str()),
	configFile: opt(str()),
	knownHostsFile: str(),
	hostKeyAlias: str(),
	revision: int(),
});

/** What a connection to an SSH host needs (see `SshTarget`). */
export type SshTarget = Static<typeof SshTarget>;

/**
 * A session's worker's way to its SSH hosts: for the session's agent with Work on `machine` in `workspace` (the machine
 * rule), `target` prepares the host on the server (its trusted keys, its key in the agent) and answers its `SshTarget`.
 */
export const SshTargets = sshPlugin.remote("targets", {
	version: 1,
	params: { workspace: WorkspaceId, machine: SshHostId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		target: method(undefined, SshTarget),
	},
});
