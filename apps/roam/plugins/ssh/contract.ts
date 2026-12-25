// The SSH host's contract (`@earendil-works/pi-roam/v1/ssh`, target §7): the kind `pi.ssh.host`, a machine reached over SSH.
// A make hands over a secret (a password, a key, a passphrase) only as the one-time handle the plugin's draft staged it
// under (`SecretHandle`), never itself. Signing in with the server machine's own SSH setup is an owner's to hand out.

import {
	admin,
	arr,
	bool,
	editor,
	type IdOf,
	int,
	listOf,
	lit,
	method,
	nul,
	obj,
	opt,
	Problem,
	type Static,
	str,
	union,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { messages } from "./messages.ts";
import { sshPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** Text `ssh` takes as one word: no leading `-` (an option), no whitespace or control characters. */
const SSH_WORD = "^[^\\s\\x00-\\x1f\\x7f-][^\\s\\x00-\\x1f\\x7f]*$";

/** A host name, an address or an alias of the server machine's `~/.ssh/config`. */
export const SshHostName = str({ min: 1, max: 255, pattern: SSH_WORD });

/** A user name on the host. */
const SshUser = str({ min: 1, max: 255, pattern: SSH_WORD });

/** A port. */
const SshPort = int({ min: 1, max: 65_535 });

/** A private key file on the server's machine. */
const IdentityFile = str({ min: 1, max: 4096, pattern: '^[^"\\x00-\\x1f\\x7f]+$' });

/** One host key as the person trusted it: its type and its key, as a known-hosts line has them after the host. */
export const SshHostKey = str({
	max: 16_384,
	pattern: "^(ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9-]+|sk-[a-z0-9@.-]+) [A-Za-z0-9+/]+={0,2}$",
});

/** The host keys a person trusted (a host presents one per key type). */
export const SshHostKeys = arr(SshHostKey, { max: 16 });

/** Where an SSH host is: its host, the port (22 without one) and the user (ssh's default without one). */
export const SshAddress = obj({ host: SshHostName, port: opt(SshPort), user: opt(SshUser) });

/** Where an SSH host is (see `SshAddress`). */
export type SshAddress = Static<typeof SshAddress>;

/** A secret staged in the person's draft: a one-time handle, never the secret. */
export const SecretHandle = str({ min: 1, max: 100 });

/**
 * How the host is signed in to, as a make or `setSignIn` chooses it: a staged password, Pi's key staged for it, a
 * pasted private key (with its passphrase) staged, or this machine's own SSH setup (owners only).
 */
export const SignInChoice = union([
	obj({ kind: lit("password"), handle: SecretHandle }),
	obj({ kind: lit("managed"), handle: SecretHandle }),
	obj({ kind: lit("pasted"), handle: SecretHandle }),
	obj({ kind: lit("system"), identityFile: opt(IdentityFile) }),
]);

/** How the host is signed in to, as chosen (see `SignInChoice`). */
export type SignInChoice = Static<typeof SignInChoice>;

/** A public key's type and fingerprint (`SHA256:...`). */
export const KeyFacts = obj({ type: str(), fingerprint: str() });

/** How the host is signed in to, as Edit holders see it: never a secret, only what tells the key apart. */
export const SignInView = union([
	obj({ kind: lit("password") }),
	obj({ kind: lit("managed"), publicKey: str(), type: str(), fingerprint: str() }),
	obj({ kind: lit("pasted"), type: str(), fingerprint: str(), passphrase: bool() }),
	obj({ kind: lit("system"), identityFile: opt(str()) }),
]);

/** How the host is signed in to, as shown (see `SignInView`). */
export type SignInView = Static<typeof SignInView>;

/** What a make hands over: the address, the host keys the maker trusted (none: saved before a test) and the sign-in. */
export const SshHostInput = obj({ address: SshAddress, hostKeys: SshHostKeys, signIn: SignInChoice });

/** What a make hands over (see `SshHostInput`). */
export type SshHostInput = Static<typeof SshHostInput>;

/**
 * An SSH host: a machine reached over SSH. Edit gives its address, its sign-in (as shown), its trusted host keys'
 * fingerprints (a list, by key type: a change of the host's other data sends none of it), the last problem connecting
 * to it, and `setAddress` and `setSignIn`.
 */
export const SshHost = sshPlugin.thing("host", {
	implements: Machine,
	version: 1,
	make: { atLeast: editor, for: "people" },
	placeAtLeast: { people: editor, agents: admin },
	state: {
		address: SshAddress,
		signIn: SignInView,
		hostKey: listOf(KeyFacts),
		problem: union([Problem, nul()]),
	},
	methods: {
		/**
		 * Changes the address and, with `hostKeys`, the trusted keys (empty: the same ones, at the same host and port). A
		 * new host or port needs newly trusted keys; on a password or pasted-key host a new host, port or keys also needs
		 * the sign-in again (`signIn`): a saved secret never goes to another destination. The connection starts over.
		 */
		setAddress: method(obj({ address: SshAddress, hostKeys: SshHostKeys, signIn: opt(SignInChoice) }), nul()),
		/** Changes the sign-in (a staged secret's handle, or the machine's own setup). The connection starts over. */
		setSignIn: method(obj({ signIn: SignInChoice }), nul()),
	},
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["address", "signIn", "hostKey", "problem", "setAddress", "setSignIn"],
			atLeast: editor,
		},
	},
	input: SshHostInput,
});

/** An SSH host's id. */
export type SshHostId = IdOf<typeof SshHost>;

/** An SSH host's id as a schema (see `SshHost`). */
export const SshHostId = str<SshHostId>();
