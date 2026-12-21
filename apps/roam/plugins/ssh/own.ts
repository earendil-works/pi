// The ssh plugin's own names, which its facets share: not its public API (its contract files), so no other plugin
// imports them.

import {
	arr,
	int,
	listOf,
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
} from "@earendil-works/pi-roam/v1";
import { SecretHandle, SignInChoice, SshAddress, SshHostId, SshHostKey, SshHostKeys } from "./contract.ts";
import { sshPlugin } from "./plugin.ts";

/** One step of Test connection. */
export const TestStepName = oneOf("reach", "hostKey", "signIn", "pi");

/**
 * What a step found, each fact a field the page names in its own words: the address and port reached (Reach), the
 * host's system, home and round trip in milliseconds (Pi on the host).
 */
export const StepFacts = obj({
	address: opt(str()),
	port: opt(int()),
	system: opt(str()),
	home: opt(str()),
	roundTripMs: opt(int()),
});

/** What a step found (see `StepFacts`). */
export type StepFacts = Static<typeof StepFacts>;

/** A step's fields (`TestStep`'s; a draft's rows list them beside the row's run and place). */
const STEP_FIELDS = {
	step: TestStepName,
	status: oneOf("waiting", "running", "passed", "failed", "attention", "skipped"),
	message: union([MessageSchema, nul()]),
	details: str(),
	facts: StepFacts,
};

/** One step of Test connection: its state, what it says, ssh's own words when it failed (`""`: none), its facts. */
export const TestStep = obj(STEP_FIELDS);

/** One step of Test connection (see `TestStep`). */
export type TestStep = Static<typeof TestStep>;

/** A presented key's fields (`PresentedKey`'s; a draft's rows list them beside the row's run and place). */
const PRESENTED_FIELDS = { key: SshHostKey, type: str(), fingerprint: str() };

/** A presented host key: the key as a make trusts it, with its type and fingerprint. */
export const PresentedKey = obj(PRESENTED_FIELDS);

/**
 * Whether the keys the host presents are the ones trusted already (`trusted`), new but matching the server user's
 * `~/.ssh/known_hosts` (`known`), new (`new`), or different from a trusted key of the same type (`changed`).
 */
export const HostKeyMatch = oneOf("trusted", "known", "new", "changed");

/**
 * A Test connection's overall state: running; `checked`, the host key only, trusted (no sign-in was tested);
 * `attention`, a new key waiting for Trust; `failed`; `passed`, every step through Pi on the host.
 */
export const RunStatus = oneOf("running", "checked", "attention", "failed", "passed");

/**
 * A Test connection, as the server runs it: its id, overall state, steps in order, and the host-key step's finding
 * once it has one (the match and the keys presented).
 */
export const TestRun = obj({
	run: str(),
	status: RunStatus,
	steps: arr(TestStep),
	hostKey: union([obj({ match: HostKeyMatch, presented: arr(PresentedKey) }), nul()]),
});

/** A Test connection (see `TestRun`). */
export type TestRun = Static<typeof TestRun>;

/** A draft's subject: a make in a workspace (`""`) or the SSH host whose Settings it serves. */
export const DraftMachine = str<SshHostId | "">({ max: 200 });

/** Which of a person's drafts: its workspace and machine (`""`: a make), its params. */
export const DraftOf = obj({ workspace: WorkspaceId, machine: DraftMachine });

/** Which of a person's drafts (see `DraftOf`). */
export type DraftOf = Static<typeof DraftOf>;

/** A person's last Test connection with the draft it was asked through. */
export const KeptRun = obj({ draft: DraftOf, test: TestRun });

/** A person's last Test connection (see `KeptRun`). */
export type KeptRun = Static<typeof KeptRun>;

/**
 * What Test connection checks: the address, the host keys trusted for the test (in Settings, none: the host's own
 * while its host and port stay), the sign-in (in Settings `"saved"`: the host's own; none: the host key only), and
 * Pi's key to install with a staged password first. The host tested is the draft's own (its `machine`).
 */
export const TestArgs = obj({
	address: SshAddress,
	hostKeys: SshHostKeys,
	signIn: opt(union([SignInChoice, obj({ kind: lit("saved") })])),
	install: opt(obj({ key: SecretHandle, password: SecretHandle })),
});

/** What Test connection checks (see `TestArgs`). */
export type TestArgs = Static<typeof TestArgs>;

/** A staged password or passphrase's most characters. */
export const PHRASE_MAX = 1024;

/** A pasted private key (OpenSSH or PEM) and its passphrase, if any. */
const PastedKey = obj({ key: str({ min: 1, max: 32_768 }), passphrase: opt(str({ min: 1, max: PHRASE_MAX })) });

/** A staged key's handle, and its public key's type and fingerprint (and, for Pi's key, the public key itself). */
export const StagedKey = obj({ handle: SecretHandle, publicKey: str(), type: str(), fingerprint: str() });

/** What a staged password is for: the sign-in itself, or installing Pi's key once. */
export const PasswordUse = oneOf("signIn", "install");

/** The last test's run as a draft shows it: its id, state and the host-key match (`null`: no finding yet). */
export const ShownRun = obj({ run: str(), status: RunStatus, match: union([HostKeyMatch, nul()]) });

/** The last test's run as a draft shows it (see `ShownRun`). */
export type ShownRun = Static<typeof ShownRun>;

/** A step as a draft lists it: its run, its place in the run, and the step. */
export const StepRow = obj({ run: str(), position: int(), ...STEP_FIELDS });

/** A step as a draft lists it (see `StepRow`). */
export type StepRow = Static<typeof StepRow>;

/** A presented key as a draft lists it: its run, its place among the run's keys, and the key. */
export const PresentedRow = obj({ run: str(), position: int(), ...PRESENTED_FIELDS });

/** A presented key as a draft lists it (see `PresentedRow`). */
export type PresentedRow = Static<typeof PresentedRow>;

/**
 * A person's own draft of one SSH host, on their page: of a make in `workspace` (`machine` `""`) or of SSH host
 * `machine`'s Settings. Secrets staged for it (each under a one-time handle, kept a while on the server, then dropped;
 * one per use and draft, a few at a time) and its last Test connection, live: `run` its state, `steps` and
 * `presented` (the keys the host showed) its rows. For a person who may make SSH hosts in `workspace` (a make) or holds
 * Edit on `machine`; Make or Edit is checked again where a handle is used and where a test runs. Version 3: the
 * machine is a param, the run's steps and presented keys lists of their own (version 2's holders are refused).
 */
export const SshDraft = sshPlugin.remote("draft", {
	version: 3,
	params: { workspace: WorkspaceId, machine: DraftMachine },
	hostAddress: () => Server(),
	admission: obj({}),
	state: { run: union([ShownRun, nul()]), steps: listOf(StepRow), presented: listOf(PresentedRow) },
	methods: {
		/** Stages a password for its `use`, replacing the draft's last one for it; its handle. */
		stagePassword: method(obj({ password: str({ min: 1, max: PHRASE_MAX }), use: PasswordUse }), SecretHandle),
		/** Stages a pasted private key with its passphrase, checked (it must open): its handle and public key. */
		stageKey: method(PastedKey, StagedKey),
		/** Pi's key for this draft, staged: the one staged already while it waits, else a new one. */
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
