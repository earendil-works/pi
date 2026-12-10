// The SSH host (target §7): the ssh plugin's kind `pi.ssh.host`, a machine reached over SSH, implementing
// `pi.environments.machine`. Its address (host, port, user) and its sign-in (a password, Pi's key, a pasted private key,
// or the server machine's own SSH setup, an owner's to hand out) are its own data, which Edit gives with `setAddress`
// and `setSignIn`, people only; the interface gives `status`, Read, Use and Work. People make hosts and change them as
// Editors. A make hands over the address, the host keys the maker trusted and the sign-in chosen: a secret (a password,
// a key, a passphrase) only as the one-time handle `SshDraft` staged it under, never itself. `SshDraft` (each person's
// own) stages secrets and runs Test connection; `SshConfigHosts` lists the server user's ssh aliases for owners;
// `SshTargets { workspace, machine }` hands a session's worker what its own connection needs, for an agent with Work
// there. Version 2 changed the address and the sign-in: version 1's holders are refused (it never shipped). Data only:
// every facet imports it.

import {
	arr,
	bool,
	editor,
	type IdOf,
	int,
	lit,
	MessageSchema,
	method,
	nul,
	obj,
	oneOf,
	opt,
	Server,
	type Static,
	str,
	union,
	WorkspaceId,
} from "@earendil-works/p4/v1";
import { MachineV1 } from "@earendil-works/p4/v1/environments";
import { messages } from "./messages.ts";
import { sshPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations-de`).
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

/** Version 1's address: the host, user, port and the key (Pi's or the machine's). */
const SshAddressV1 = obj({
	host: SshHostName,
	user: opt(SshUser),
	port: opt(SshPort),
	key: union([obj({ kind: lit("managed") }), obj({ kind: lit("system"), identityFile: opt(IdentityFile) })]),
});

/** Version 1 of the SSH host: kept as the base of its history only (its holders are refused). */
const SshHostV1 = sshPlugin.thing("host", {
	implements: MachineV1,
	version: 1,
	make: { atLeast: editor, for: "people" },
	state: { address: SshAddressV1, publicKey: str() },
	methods: { setAddress: method(obj({ address: SshAddressV1, hostKeys: SshHostKeys })) },
	ticks: {
		edit: {
			label: messages.message("tickEdit"),
			for: "people",
			gives: ["address", "publicKey", "setAddress"],
			atLeast: editor,
		},
	},
	input: obj({ address: SshAddressV1, hostKeys: arr(SshHostKey, { min: 1, max: 16 }) }),
});

/** Where an SSH host is: its host, the port (22 without one) and the user (ssh's default without one). */
export const SshAddress = obj({ host: SshHostName, port: opt(SshPort), user: opt(SshUser) });

/** Where an SSH host is (see `SshAddress`). */
export type SshAddress = Static<typeof SshAddress>;

/** A secret staged in the person's `SshDraft`: a one-time handle, never the secret. */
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

/**
 * What went wrong with a connection: in plain words with what to do (`message`), and ssh's own words for the person to
 * expand or copy (`details`, `""`: none).
 */
export const Problem = obj({ message: MessageSchema, details: str() });

/** What went wrong with a connection (see `Problem`). */
export type Problem = Static<typeof Problem>;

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
 * fingerprints, the last problem connecting to it, and `setAddress` and `setSignIn`.
 */
export const SshHost = SshHostV1.evolve(
	(e) =>
		e
			.state("address", SshAddress)
			.removeState("publicKey")
			.addState("signIn", SignInView)
			.addState("hostKey", arr(KeyFacts))
			.addState("problem", union([Problem, nul()]))
			/**
			 * Changes the address and, with `hostKeys`, the trusted keys (empty: the same ones, at the same host and
			 * port). A new host or port needs newly trusted keys; on a password or pasted-key host a new host, port or
			 * keys also needs the sign-in again (`signIn`): a saved secret never goes to another destination. The
			 * connection starts over.
			 */
			.method("setAddress", obj({ address: SshAddress, hostKeys: SshHostKeys, signIn: opt(SignInChoice) }), nul())
			/** Changes the sign-in (a staged secret's handle, or the machine's own setup). The connection starts over. */
			.addMethod("setSignIn", obj({ signIn: SignInChoice }), nul())
			.changeTick("edit", {
				gives: ["address", "signIn", "hostKey", "problem", "setAddress", "setSignIn"],
			}),
	{ input: SshHostInput },
);

/** An SSH host's id. */
export type SshHostId = IdOf<typeof SshHost>;
export const SshHostId = str<SshHostId>();

/** One step of Test connection. */
export const TestStepName = oneOf("reach", "hostKey", "signIn", "pi");

/**
 * One step of Test connection: its state, what it says, ssh's own words when it failed (`""`: none), and the facts it
 * found (label and value).
 */
export const TestStep = obj({
	step: TestStepName,
	status: oneOf("waiting", "running", "passed", "failed", "attention", "skipped"),
	message: union([MessageSchema, nul()]),
	details: str(),
	facts: arr(obj({ label: MessageSchema, value: str() })),
});

/** A presented host key: the key as a make trusts it, with its type and fingerprint. */
export const PresentedKey = obj({ key: SshHostKey, type: str(), fingerprint: str() });

/**
 * What the host-key step found: the keys the host presents, and whether they are the ones trusted already
 * (`trusted`), new but matching the server user's `~/.ssh/known_hosts` (`known`), new (`new`), or different from a
 * trusted key of the same type (`changed`, with the trusted fingerprints).
 */
export const HostKeyFinding = obj({
	match: oneOf("trusted", "known", "new", "changed"),
	presented: arr(PresentedKey),
	trusted: arr(KeyFacts),
});

/** A Test connection: its id, overall state, steps in order, and the host-key finding once it has one. */
export const TestRun = obj({
	run: str(),
	status: oneOf("running", "passed", "failed", "attention"),
	steps: arr(TestStep),
	hostKey: union([HostKeyFinding, nul()]),
});

/** A Test connection (see `TestRun`). */
export type TestRun = Static<typeof TestRun>;

/**
 * What Test connection checks: the host in Settings (`machine`), the address, the host keys trusted for
 * the test (in Settings, none: the host's own while its host and port stay), the sign-in (in Settings `"saved"`: the
 * host's own; none: the host key only, before a sign-in is chosen), and Pi's key to install with a staged password
 * first.
 */
export const TestArgs = obj({
	machine: opt(SshHostId),
	address: SshAddress,
	hostKeys: SshHostKeys,
	signIn: opt(union([SignInChoice, obj({ kind: lit("saved") })])),
	install: opt(obj({ key: SecretHandle, password: SecretHandle })),
});

/** What Test connection checks (see `TestArgs`). */
export type TestArgs = Static<typeof TestArgs>;

/** A pasted private key (OpenSSH or PEM) and its passphrase, if any. */
const PastedKey = obj({ key: str({ min: 1, max: 32_768 }), passphrase: opt(str({ min: 1, max: 1024 })) });

/** A staged key's handle, and its public key's type and fingerprint (and, for Pi's key, the public key itself). */
const StagedKey = obj({ handle: SecretHandle, publicKey: str(), type: str(), fingerprint: str() });

/**
 * A person's own drafts of SSH hosts, on their page in `workspace`: secrets staged for one make or sign-in change (each
 * under a one-time handle, kept a while on the server, then dropped; a few at a time), and their Test connection, live.
 * For a person who may make SSH hosts in `workspace` or holds Edit on one there; Make or Edit is checked again where a
 * handle is used and where a test runs.
 */
export const SshDraft = sshPlugin.remote("draft", {
	version: 2,
	params: { workspace: WorkspaceId },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { run: union([TestRun, nul()]) },
	methods: {
		/** Stages a password; its handle. */
		stagePassword: method(obj({ password: str({ min: 1, max: 1024 }) }), SecretHandle),
		/** Stages a pasted private key with its passphrase, checked (it must open): its handle and public key. */
		stageKey: method(PastedKey, StagedKey),
		/** Makes Pi's key for a new host, staged: its handle and public key. */
		stageManagedKey: method(undefined, StagedKey),
		/** Runs Test connection, replacing the person's last one; its run's id (follow `run`). */
		test: method(TestArgs, str()),
	},
});

/** An alias of the server user's ssh configuration, with the port and user it gives. */
export const ConfigHost = obj({ alias: str(), port: opt(int()), user: opt(str()) });

/** The `Host` aliases of the server user's `~/.ssh/config` (patterns left out), for the owners' Host field. */
export const SshConfigHosts = sshPlugin.remote("config-hosts", {
	version: 1,
	params: {},
	hostAddress: () => Server(),
	admission: obj({}),
	methods: { list: method(undefined, arr(ConfigHost)) },
});

/**
 * What a connection to an SSH host needs on the server's machine: the address, the known-hosts file and alias its keys
 * are trusted under, for a key its public key file, the agent holding it (never the key) and the ssh configuration
 * with only the host's route, for a password the server's master connection (`controlPath`), and the host's revision
 * (a change of its trust or sign-in replaces a connection made before).
 */
export const SshTarget = obj({
	host: str(),
	user: opt(str()),
	port: opt(int()),
	identityFile: opt(str()),
	identityAgent: opt(str()),
	configFile: opt(str()),
	controlPath: opt(str()),
	knownHostsFile: str(),
	hostKeyAlias: str(),
	revision: int(),
});

/** What a connection to an SSH host needs (see `SshTarget`). */
export type SshTarget = Static<typeof SshTarget>;

/**
 * A session's worker's way to its SSH hosts: for the session's agent with Work on `machine` in `workspace` (the machine
 * rule), `target` prepares the host on the server (its trusted keys, its key in the agent or its master connection) and
 * answers its `SshTarget`.
 */
export const SshTargets = sshPlugin.remote("targets", {
	version: 2,
	params: { workspace: WorkspaceId, machine: SshHostId },
	hostAddress: () => Server(),
	admission: obj({}),
	methods: {
		target: method(undefined, SshTarget),
	},
});
