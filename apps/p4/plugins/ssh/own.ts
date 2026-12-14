// The ssh plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
	bytes,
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
import { KeyFacts, SecretHandle, SignInChoice, SshAddress, SshHostId, SshHostKey, SshHostKeys } from "./contract.ts";
import { sshPlugin } from "./plugin.ts";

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

/**
 * A carried password or passphrase's most bytes: every one `SshDraft` stages (1,024 characters), at UTF-8's 4 bytes a
 * character at most.
 */
const CARRIED_PHRASE_BYTES = 4 * 1024;

/** A carried private key's most bytes: the vault's most for one value (`MAX_SECRET_VALUE_BYTES`), every stored key. */
const CARRIED_KEY_BYTES = 64 * 1024;

/**
 * A sign-in a restore carries over (`restore-carry-over.ts`), with its secrets themselves: a password, Pi's key or a
 * pasted key (with its passphrase) as bytes, or this machine's own SSH setup. Server only, never stored as such: the
 * hosts' writer puts the secrets into the vault (`SshAccess.adopt`, `SshAccess.stageCarried`).
 */
export const CarriedSignIn = union([
	obj({ kind: lit("password"), password: bytes({ max: CARRIED_PHRASE_BYTES }) }),
	obj({ kind: lit("managed"), privateKey: bytes({ max: CARRIED_KEY_BYTES }), publicKey: str() }),
	obj({
		kind: lit("pasted"),
		privateKey: bytes({ max: CARRIED_KEY_BYTES }),
		publicKey: str(),
		passphrase: opt(bytes({ max: CARRIED_PHRASE_BYTES })),
	}),
	obj({ kind: lit("system"), identityFile: opt(str()) }),
]);

/** A sign-in a restore carries over (see `CarriedSignIn`). */
export type CarriedSignIn = Static<typeof CarriedSignIn>;
