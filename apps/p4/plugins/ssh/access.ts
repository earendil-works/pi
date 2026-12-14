// The SSH hosts' one writer on the server (`SshAccess`): every make, change, connection's preparation and delete of a
// host runs here, one at a time per host (a promise chain per host), so a change never sees another's half, a
// preparation never puts back a key a change or delete just took out, and the known-hosts file always holds the pins
// the store holds. Trust takes effect at the write: a make or a change that brings host keys replaces the host's pins in
// Pi's known-hosts file under its own alias at once. Secrets come in staged (`staging.ts`: a person's one-time handles)
// and go into the vault at the make or sign-in change that takes them. A preparation readies the sign-in: a key (Pi's
// or a pasted one, its passphrase through the askpass broker) loaded into Pi's private agent (`agent.ts`) with the
// host's route without the machine's own credentials (`route.ts`); a password signed in once by the server's master
// connection (`runtime.ts`), which the workers' connections run over, so no worker ever needs the password; the
// machine's own setup as ssh has it. A replaced secret is listed in the store as retired until it left the agent and
// the vault, so a failed cleanup is finished by the next write or preparation. Every change of the trusted keys or the
// sign-in raises the host's revision, which a worker compares to replace a connection made before. Test connection runs
// here too (`tester.ts`), each person's last run kept in memory for their page; so does each host's last connection
// problem, for its Settings. The server's connector and a worker's `SshTargets` both prepare here, so only the server
// writes the known-hosts file (pi-env orders one process's writes; two processes could lose one).
// A restore's carry-over writes here too: `adopt` puts a carried host's address, pins and sign-in on a host in Pi, and
// `stageCarried` stages a carried sign-in for the owner's make of one.

import { randomBytes } from "node:crypto";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	BACKGROUND_CONTEXT,
	bool,
	bytes,
	type Ctx,
	type FacetHost,
	forbidden,
	int,
	invalid,
	keyed,
	lit,
	method,
	nul,
	obj,
	opt,
	type P4Principal,
	PersonId,
	Problem,
	type Reference,
	reportError,
	type Static,
	str,
	union,
	untilAborted,
} from "@earendil-works/p4/v1";
import {
	acceptHostKey,
	callerKey,
	forgetHostKey,
	OwnerAccess,
	type SshTarget as PiEnvTarget,
	piEnvDaemons,
	ServerRuntime,
} from "@earendil-works/p4/v1/server";
import { MAX_SECRET_VALUE_BYTES, Secrets, valueUnavailable, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { Agent, agentPaths } from "./agent.ts";
import { SecretHandle, SignInChoice, SshAddress, SshHostId, SshHostKeys } from "./contract.ts";
import { fingerprintOf } from "./fingerprint.ts";
import { makeManagedKey } from "./managed-key.ts";
import { mastersSupported } from "./master.ts";
import { messages } from "./messages.ts";
import { DraftOf, KeptRun, PasswordUse, PHRASE_MAX, SshTarget, StagedKey, TestArgs, type TestRun } from "./own.ts";
import { sshPlugin } from "./plugin.ts";
import { problemOf } from "./problems.ts";
import { type RouteAuth, writeRoute } from "./route.ts";
import { HostRuntime } from "./runtime.ts";
import { checkKey, clearStaged, type Staged, type StagedFor, Staging } from "./staging.ts";
import { SshStore, type StoredHost, type StoredSignIn } from "./store.ts";
import { runTest, type TestPlan, type TestSignIn } from "./tester.ts";

/**
 * A carried password or passphrase's most bytes: every one `SshDraft` stages (`PHRASE_MAX` characters), at UTF-8's 4
 * bytes a character at most.
 */
export const CARRIED_PHRASE_BYTES = 4 * PHRASE_MAX;

/** A carried private key's most bytes: the vault's most for one value, every stored key. */
export const CARRIED_KEY_BYTES = MAX_SECRET_VALUE_BYTES;

/**
 * A sign-in a restore carries over (`restore-carry-over.ts`), with its secrets themselves: a password, Pi's key or a
 * pasted key (with its passphrase) as bytes, or this machine's own SSH setup. Never stored as such: the hosts' writer
 * puts the secrets into the vault (`SshAccess.adopt`, `SshAccess.stageCarried`).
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

/** The SSH hosts' one writer: see the file's head. */
export const SshAccess = sshPlugin.local("access", {
	// 5: `adopt`, `stageCarried`, `dropStaged`, `prepareServed`, `stale`.
	version: 5,
	params: {},
	members: {
		/** Each person's last Test connection with the draft it was asked through (`null`: none), by person, in memory. */
		runs: keyed(obj({ run: union([KeptRun, nul()]) })),
		/** Each host's last connection problem (`null`: its last connection worked), by host, in memory. */
		problems: keyed(obj({ problem: union([Problem, nul()]) })),
		/**
		 * Stores a new SSH host `machine` (in its `making`): its address, its trusted keys, its sign-in (a staged secret
		 * of `person`, the maker, taken into the vault).
		 */
		create: method(
			obj({
				machine: SshHostId,
				address: SshAddress,
				hostKeys: SshHostKeys,
				signIn: SignInChoice,
				person: opt(PersonId),
			}),
		),
		/**
		 * Changes SSH host `machine`'s address and trusted keys, with a new sign-in (a staged secret of `person`) where
		 * the stored one may not go along (see `SshHost.setAddress`).
		 */
		change: method(
			obj({
				machine: SshHostId,
				address: SshAddress,
				hostKeys: SshHostKeys,
				signIn: opt(SignInChoice),
				person: opt(PersonId),
			}),
		),
		/** Changes SSH host `machine`'s sign-in, taking a staged secret of `person` (see `SshHost.setSignIn`). */
		changeSignIn: method(obj({ machine: SshHostId, signIn: SignInChoice, person: opt(PersonId) })),
		/**
		 * Puts what a restore carried over on SSH host `machine` (`restore-carry-over.ts`): its address, its trusted keys
		 * (none: none, so the host waits for a trust check as it did on the new Pi; another installation's pins never
		 * vouch for its secret) and its sign-in, the secrets themselves taken into the vault; the sign-in it had is
		 * retired. Server code only, no person: the new Pi's owner chose it before the restore. Whether it changed the
		 * host: a host that holds all of it already (the carry-over applied again) and a host gone meanwhile change
		 * nothing, so its revision and connections stay. Either way the host's vault tokens are reconciled with its
		 * sign-in's (an earlier try's that stopped before its write, or whose sweep failed, leave).
		 */
		adopt: method(
			obj({ machine: SshHostId, address: SshAddress, hostKeys: SshHostKeys, signIn: CarriedSignIn }),
			bool(),
		),
		/**
		 * Stages a carried sign-in's secrets (copied) for `person`, the new Pi's owner, so a restore's make of a host takes
		 * it as theirs (`restore-carry-over.ts`), under no draft (so it never replaces a secret the owner staged, even in
		 * the Settings of a restored host of the carried host's id): the sign-in as a make chooses it (the machine's own
		 * setup as it is). The caller drops it (`dropStaged`) once the make is done.
		 */
		stageCarried: method(obj({ person: PersonId, signIn: CarriedSignIn }), SignInChoice),
		/** Drops `person`'s staged secret under `handle`: whether it was still there (no make or change took it). */
		dropStaged: method(obj({ person: PersonId, handle: SecretHandle }), bool()),
		/** Prepares SSH host `machine` for a connection and answers what the connection needs. */
		prepare: method(obj({ machine: SshHostId }), SshTarget),
		/** `prepare` for the server's connection of SSH host `machine` (the keeper's connector): `stale` checks it. */
		prepareServed: method(obj({ machine: SshHostId }), SshTarget),
		/**
		 * Whether the server's connection of SSH host `machine` (prepared by `prepareServed`) was prepared at a revision
		 * older than the host's: one to drop. None prepared since this server started: none held.
		 */
		stale: method(obj({ machine: SshHostId }), bool()),
		/**
		 * Records SSH host `machine`'s last connection problem (`null`: it worked), from a connection prepared at
		 * `revision`: dropped once the host changed since (a newer connection's word stands) or is gone. A preparation
		 * that fails records its own problem.
		 */
		report: method(obj({ machine: SshHostId, revision: int(), problem: union([Problem, nul()]) })),
		/** Forgets SSH host `machine` (it is gone): its pins, its keys, its master, its files, its data. Safe to repeat. */
		forget: method(obj({ machine: SshHostId })),
		/** Stages `person`'s password for `use` in their draft `draft`, replacing its last one; its handle. */
		stagePassword: method(obj({ person: PersonId, draft: DraftOf, use: PasswordUse, password: str() }), SecretHandle),
		/**
		 * Stages `person`'s pasted private key (checked: it must open) in their draft `draft`, replacing its last one; its
		 * handle and public key.
		 */
		stageKey: method(obj({ person: PersonId, draft: DraftOf, key: str(), passphrase: opt(str()) }), StagedKey),
		/** Pi's key for `person`'s draft `draft`, staged: the one staged already while it waits, else a new one. */
		stageManagedKey: method(obj({ person: PersonId, draft: DraftOf }), StagedKey),
		/**
		 * Runs `person`'s Test connection through their draft `draft` (their rights checked by the caller); its id (its
		 * states go to `runs`).
		 */
		test: method(obj({ person: PersonId, draft: DraftOf, args: TestArgs }), str()),
	},
});

/** What a restore's carried sign-in is staged for: no draft (see `StagedFor`). */
const CARRIED: StagedFor = { carried: true };

/** The alias SSH host `machine`'s keys are trusted under: its own, so another host's trust never applies to it. */
export function hostKeyAlias(machine: SshHostId): string {
	return `p4-ssh-${machine}`;
}

/** Each person's last Test connection, in memory: a page follows it; a restart forgets it. */
const Runs = sshPlugin.document("runs", {
	schema: obj({ run: union([KeptRun, nul()]) }),
	// 3: the run names the draft it was asked through. Kept in memory only, so nothing older is ever read.
	version: 3,
	keyed: true,
	initial: () => ({ run: null }),
});

/** Each host's last connection problem, in memory: a restart forgets it until the next connection. */
const Problems = sshPlugin.document("problems", {
	schema: obj({ problem: union([Problem, nul()]) }),
	version: 2,
	keyed: true,
	initial: () => ({ problem: null }),
});

/** Serves `SshAccess` on `host`. */
export function serveAccess(host: FacetHost<P4Principal>): void {
	host.serve(SshAccess, (_params, self) => {
		const store = self.get(SshStore, {});
		const secrets = self.get(Secrets, {});
		const serverRuntime = self.registry(ServerRuntime);
		const runs = self.document(Runs);
		const problems = self.document(Problems);
		const agent = self.open(
			async () => new Agent(agentPaths(serverRuntime.value.dataDir)),
			(opened) => opened.close(),
		);
		const runtime = self.open(
			() => HostRuntime.start(serverRuntime.value.dataDir),
			(opened) => opened.close(),
		);
		const staging = new Staging();
		// The object's own context while it is live: what a test reports under, after `test` answered.
		const live = Promise.withResolvers<Ctx<P4Principal>>();
		self.onLive(async (ctx) => {
			live.resolve(ctx);
			await untilAborted(ctx).finally(async () => {
				staging.close();
				// The tests' children stop with the object: ended, and awaited, also those a newer test ended that still
				// unwind.
				for (const { stop } of tests.values()) stop.abort();
				await Promise.all([...running]);
			});
		});
		const files = filesOf(() => serverRuntime.value.dataDir);
		const chains = new Map<SshHostId, Promise<unknown>>();
		// The pins and routes this object's life wrote, by host: a new life writes each host's once more at its first
		// preparation; a route again for each new address (a stored value is a new object after each write).
		const trusted = new Map<SshHostId, readonly string[]>();
		// The revision each host's server connection was last prepared at (`prepareServed`), in memory: a restart
		// holds no connection.
		const served = new Map<SshHostId, number>();
		const routed = new Map<SshHostId, SshAddress>();
		/** Host `machine`'s route file for `address`, written again for each new address: its path. */
		const route = async (machine: SshHostId, address: SshAddress, auth: RouteAuth): Promise<string> => {
			if (routed.get(machine) !== address) {
				await writeRoute(files.route(machine), address, auth);
				routed.set(machine, address);
			}
			return files.route(machine);
		};
		// Each person's running test, ended by the next, its deadline, or the object's end; and every test still
		// unwinding (one a newer test ended stops its children before it settles).
		const tests = new Map<PersonId, { readonly stop: AbortController }>();
		const running = new Set<Promise<unknown>>();
		/** Runs `step` for host `machine` once every earlier step for it settled. */
		const locked = <T>(machine: SshHostId, step: () => Promise<T>): Promise<T> => {
			const next = (chains.get(machine) ?? Promise.resolve()).catch(() => {}).then(step);
			chains.set(machine, next);
			void next
				.finally(() => {
					if (chains.get(machine) === next) chains.delete(machine);
				})
				.catch(() => {});
			return next;
		};
		const trust = async (machine: SshHostId, address: SshAddress, hostKeys: readonly string[]) => {
			const target = {
				...addressOf(address),
				knownHostsFile: files.knownHosts,
				hostKeyAlias: hostKeyAlias(machine),
			};
			// The alias's pins are replaced: a changed key is never accepted beside the old one.
			await forgetHostKey(target);
			await acceptHostKey(
				target,
				hostKeys.map((key) => `${target.hostKeyAlias} ${key}`),
			);
			trusted.set(machine, hostKeys);
		};
		/** Takes `stored`'s retired secrets out of the agent and the vault, then off the list. */
		const cleanUp = async (machine: SshHostId, stored: StoredHost, ctx: Ctx<P4Principal>): Promise<StoredHost> => {
			if (stored.retired.length === 0) return stored;
			for (const { token, publicKey } of stored.retired) {
				if (publicKey !== "") await agent.value.remove(publicKey);
				await secrets.remove({ thing: machine, token }, ctx);
			}
			const cleaned = { ...stored, retired: [] };
			await store.set({ thing: machine, host: cleaned }, ctx);
			return cleaned;
		};
		/** Records host `machine`'s last connection problem, unless a newer one's stands (see `report`). */
		const recordProblem = (machine: SshHostId, problem: Problem | null, ctx: Ctx<P4Principal>) =>
			problems.change(
				machine,
				(draft) => {
					draft.problem = problem;
				},
				ctx,
			);
		/** `choice` as stored: a staged secret of `person` taken into the vault for host `machine`. */
		const signInOf = async (
			machine: SshHostId,
			choice: SignInChoice,
			person: PersonId | undefined,
			ctx: Ctx<P4Principal>,
		): Promise<StoredSignIn> => {
			if (choice.kind === "system") return choice;
			if (choice.kind === "password" && !mastersSupported()) throw noPasswordHere();
			// A plugin's make (no person) stages nothing.
			if (person === undefined) throw staleHandle();
			const staged = staging.take(person, choice.handle);
			try {
				return await vaulted(secrets, machine, choice.kind, staged, ctx);
			} finally {
				clearStaged(staged);
			}
		};
		/**
		 * A test's sign-in: a staged secret of `person`, or host `machine`'s own from the vault (`saved`), only at its
		 * stored host and port (a saved secret never goes to another destination), and the machine's own setup only for
		 * an owner (also when it is the host's saved one).
		 */
		const testSignIn = async (
			choice: NonNullable<TestArgs["signIn"]>,
			args: TestArgs,
			machine: DraftOf["machine"],
			person: PersonId,
			ctx: Ctx<P4Principal>,
		): Promise<TestSignIn> => {
			switch (choice.kind) {
				case "system":
					await ownerOnly(person, ctx);
					return { kind: "system", identityFile: choice.identityFile };
				case "password":
				case "managed":
				case "pasted":
					return copyOf(staging.peek(person, choice.handle));
				case "saved": {
					const stored = machine === "" ? undefined : await store.hosts.get(machine, ctx);
					if (machine === "" || stored === undefined) throw staleHandle();
					if (stored.signIn.kind === "system") await ownerOnly(person, ctx);
					const elsewhere =
						stored.address.host !== args.address.host ||
						stored.address.port !== args.address.port ||
						// A saved password or pasted key doesn't go to a host presenting other keys either.
						((stored.signIn.kind === "password" || stored.signIn.kind === "pasted") &&
							args.hostKeys.length > 0 &&
							!sameKeys(args.hostKeys, stored.hostKeys));
					if (elsewhere) {
						throw invalid("args", `ssh: ${machine}'s saved sign-in tested elsewhere`, {
							message: messages.message("savedElsewhere"),
						});
					}
					return savedSignIn(secrets, machine, stored.signIn, ctx);
				}
			}
		};
		/** Stored SSH host `machine`; an error if there is none. */
		const hostOf = async (machine: SshHostId, ctx: Ctx<P4Principal>): Promise<StoredHost> => {
			const found = await store.hosts.get(machine, ctx);
			if (found === undefined) throw new Error(`ssh: no SSH host ${machine}`);
			return found;
		};
		/**
		 * `prepared`, a failure recorded as the host's last problem: in its lock, in order with the writes, so a change
		 * made since never gets an older preparation's word.
		 */
		const recorded = (machine: SshHostId, found: StoredHost, ctx: Ctx<P4Principal>): Promise<SshTarget> =>
			prepared(machine, found, ctx).catch(async (error: unknown) => {
				await recordProblem(machine, problemOf(error), ctx);
				throw error;
			});
		/** Prepares host `machine`, stored as `found`, for a connection (`prepare`, `prepareServed`), in its lock. */
		const prepared = async (machine: SshHostId, found: StoredHost, ctx: Ctx<P4Principal>): Promise<SshTarget> => {
			const stored = await cleanUp(machine, found, ctx);
			if (!sameKeys(trusted.get(machine), stored.hostKeys)) await trust(machine, stored.address, stored.hostKeys);
			const base = {
				...addressOf(stored.address),
				knownHostsFile: files.knownHosts,
				hostKeyAlias: hostKeyAlias(machine),
				revision: stored.revision,
			};
			const { signIn } = stored;
			switch (signIn.kind) {
				case "system":
					return signIn.identityFile === undefined ? base : { ...base, identityFile: signIn.identityFile };
				case "password": {
					if (!mastersSupported()) throw noPasswordHere();
					const routed = await route(machine, stored.address, "password");
					const password = () =>
						withSecret(secrets, { thing: machine, token: signIn.token }, (bytes) => Buffer.from(bytes), ctx);
					const target = { ...base, configFile: routed };
					const master = await runtime.value.master(machine, stored.revision, target, password);
					return { ...target, controlPath: master.controlPath };
				}
				case "managed":
				case "pasted": {
					const socket = await agent.value.socket();
					if (!(await agent.value.holds(machine, signIn.publicKey))) {
						await mkdir(files.keys, { recursive: true, mode: 0o700 });
						await writeFile(files.publicKey(machine), `${signIn.publicKey}\n`, { mode: 0o600 });
						await loadKey(secrets, runtime.value, agent.value, machine, signIn, ctx);
					}
					return {
						...base,
						identityFile: files.publicKey(machine),
						identityAgent: socket,
						configFile: await route(machine, stored.address, "key"),
					};
				}
			}
		};
		/** Refuses `person` this machine's own SSH setup unless they are an owner. */
		const ownerOnly = async (person: PersonId, ctx: Ctx<P4Principal>): Promise<void> => {
			// A caller key reads the person's id alone (the name is no part of it).
			const access = await ctx.get(OwnerAccess, { callerKey: callerKey({ kind: "person", person, name: "" }) });
			if (access.owner.value) return;
			throw forbidden("ssh: only an owner may use this machine's SSH setup", {
				message: messages.message("systemOwnerOnly"),
			});
		};
		/** Settings' test without new keys: host `machine`'s own pins, while the test keeps its host and port. */
		const ownPins = async (
			args: TestArgs,
			machine: DraftOf["machine"],
			ctx: Ctx<P4Principal>,
		): Promise<readonly string[]> => {
			const stored = machine === "" ? undefined : await store.hosts.get(machine, ctx);
			if (stored === undefined) return [];
			const same = stored.address.host === args.address.host && stored.address.port === args.address.port;
			return same ? stored.hostKeys : [];
		};
		return {
			runs,
			problems,
			create: ({ machine, address, hostKeys, signIn, person }, ctx) =>
				locked(machine, async () => {
					oneKeyPerType(hostKeys);
					if (signIn.kind === "system" && person !== undefined) await ownerOnly(person, ctx);
					const stored = await signInOf(machine, signIn, person, ctx);
					// Trusted before the row: a trust that fails leaves no host behind.
					if (hostKeys.length > 0) await trust(machine, address, hostKeys);
					await store.set(
						{ thing: machine, host: { address, hostKeys, signIn: stored, revision: 1, retired: [] } },
						ctx,
					);
					return null;
				}),
			change: ({ machine, address, hostKeys, signIn, person }, ctx) =>
				locked(machine, async () => {
					const old = await store.hosts.get(machine, ctx);
					// A host whose data is gone (deleted a moment ago) changes nothing.
					if (old === undefined) return null;
					oneKeyPerType(hostKeys);
					const moved = old.address.host !== address.host || old.address.port !== address.port;
					if (moved && hostKeys.length === 0) {
						throw invalid("args", `ssh: ${machine} moved to ${address.host} without trusted host keys`, {
							message: messages.message("scanAgain"),
						});
					}
					// The machine's own setup stays an owner's: checked on the sign-in the host will have.
					const kind = signIn?.kind ?? old.signIn.kind;
					if (kind === "system" && person !== undefined) await ownerOnly(person, ctx);
					// A saved password or pasted key never goes to another destination: a new one comes with the change.
					const secret = old.signIn.kind === "password" || old.signIn.kind === "pasted";
					if (secret && (moved || hostKeys.length > 0) && signIn === undefined) {
						throw invalid("args", `ssh: ${machine}'s saved secret would go to a new destination`, {
							message: messages.message("credentialsAgain"),
						});
					}
					const stored = signIn === undefined ? old.signIn : await signInOf(machine, signIn, person, ctx);
					if (hostKeys.length > 0) await trust(machine, address, hostKeys);
					const next: StoredHost = {
						...old,
						address,
						hostKeys: hostKeys.length > 0 ? hostKeys : old.hostKeys,
						signIn: stored,
						revision: old.revision + 1,
						retired: signIn === undefined ? old.retired : [...old.retired, ...retiredOf(old.signIn)],
					};
					await store.set({ thing: machine, host: next }, ctx);
					await runtime.value.forget(machine);
					await cleanUp(machine, next, ctx);
					return null;
				}),
			changeSignIn: ({ machine, signIn, person }, ctx) =>
				locked(machine, async () => {
					const old = await store.hosts.get(machine, ctx);
					if (old === undefined) return null;
					if (signIn.kind === "system" && person !== undefined) await ownerOnly(person, ctx);
					const stored = await signInOf(machine, signIn, person, ctx);
					const next: StoredHost = {
						...old,
						signIn: stored,
						revision: old.revision + 1,
						retired: [...old.retired, ...retiredOf(old.signIn)],
					};
					await store.set({ thing: machine, host: next }, ctx);
					await runtime.value.forget(machine);
					await cleanUp(machine, next, ctx);
					return null;
				}),
			adopt: ({ machine, address, hostKeys, signIn }, ctx) =>
				locked(machine, async () => {
					const old = await store.hosts.get(machine, ctx);
					if (old === undefined) return false;
					oneKeyPerType(hostKeys);
					if (signIn.kind === "password" && !mastersSupported()) throw noPasswordHere();
					// The carried keys alone: none carried leaves the host untrusted (its pins cleared), never the restored
					// host's pins approving the carried secret.
					// Every token but the host's sign-in's (and its retired ones still leaving) goes.
					const reconcile = async (host: StoredHost) =>
						secrets.keepOnly(
							{ thing: machine, tokens: [...retiredOf(host.signIn), ...host.retired].map(({ token }) => token) },
							ctx,
						);
					if (await holds(secrets, machine, old, { address, hostKeys, signIn }, ctx)) {
						await reconcile(await cleanUp(machine, old, ctx));
						return false;
					}
					// Trusted before the secrets go in: a trust that fails leaves no token behind.
					await trust(machine, address, hostKeys);
					const stored = await carried(secrets, machine, signIn, ctx);
					const next: StoredHost = {
						address,
						hostKeys,
						signIn: stored,
						revision: old.revision + 1,
						retired: [...old.retired, ...retiredOf(old.signIn)],
					};
					try {
						await store.set({ thing: machine, host: next }, ctx);
					} catch (error) {
						await removeAll(secrets, machine, retiredOf(stored), ctx);
						throw error;
					}
					await runtime.value.drop(machine);
					await reconcile(await cleanUp(machine, next, ctx));
					return true;
				}),
			stageCarried: async ({ person, signIn }) => {
				switch (signIn.kind) {
					case "system":
						return signIn;
					case "password": {
						if (!mastersSupported()) throw noPasswordHere();
						const handle = staging.put(person, CARRIED, {
							kind: "password",
							password: Buffer.from(signIn.password),
						});
						return { kind: "password", handle };
					}
					case "managed":
					case "pasted": {
						const managed = signIn.kind === "managed";
						const passphrase = signIn.kind === "pasted" ? signIn.passphrase : undefined;
						const staged: Staged = {
							kind: "key",
							managed,
							privateKey: Buffer.from(signIn.privateKey),
							passphrase: passphrase === undefined ? undefined : Buffer.from(passphrase),
							publicKey: signIn.publicKey,
						};
						return { kind: signIn.kind, handle: staging.put(person, CARRIED, staged) };
					}
				}
			},
			dropStaged: async ({ person, handle }) => staging.drop(person, handle),
			prepare: ({ machine }, ctx) => locked(machine, async () => recorded(machine, await hostOf(machine, ctx), ctx)),
			prepareServed: ({ machine }, ctx) =>
				locked(machine, async () => {
					const found = await hostOf(machine, ctx);
					served.set(machine, found.revision);
					return recorded(machine, found, ctx);
				}),
			stale: ({ machine }, ctx) =>
				locked(machine, async () => {
					const at = served.get(machine);
					const stored = await store.hosts.get(machine, ctx);
					return at !== undefined && stored !== undefined && at < stored.revision;
				}),
			report: ({ machine, revision, problem }, ctx) =>
				locked(machine, async () => {
					const stored = await store.hosts.get(machine, ctx);
					// A host gone, or changed since this connection was prepared: a newer connection tells.
					if (stored?.revision !== revision) return null;
					await recordProblem(machine, problem, ctx);
					return null;
				}),
			forget: ({ machine }, ctx) =>
				locked(machine, async () => {
					const stored = await store.hosts.get(machine, ctx);
					// The vault's secrets go with the thing; the agent's keys go here, confirmed.
					const keys = [...(stored?.retired ?? []), ...(stored === undefined ? [] : retiredOf(stored.signIn))];
					for (const { publicKey } of keys) {
						if (publicKey !== "") await agent.value.remove(publicKey);
					}
					await runtime.value.forget(machine);
					trusted.delete(machine);
					served.delete(machine);
					routed.delete(machine);
					const alias = hostKeyAlias(machine);
					// Only the alias and the file are read to forget.
					await forgetHostKey({ host: alias, knownHostsFile: files.knownHosts, hostKeyAlias: alias });
					await rm(files.publicKey(machine), { force: true });
					await rm(files.route(machine), { force: true });
					await problems.retire(machine, ctx);
					await store.clear({ thing: machine }, ctx);
					return null;
				}),
			stagePassword: async ({ person, draft, use, password }) => {
				if (!mastersSupported()) throw noPasswordHere();
				return staging.put(person, { draft, use }, { kind: "password", password: Buffer.from(password) });
			},
			stageKey: async ({ person, draft, key, passphrase }) => {
				const use: StagedFor = { draft, use: "pasted" };
				staging.room(person, use);
				const privateKey = Buffer.from(`${key.replaceAll("\r\n", "\n").trim()}\n`);
				const phrase = passphrase === undefined ? undefined : Buffer.from(passphrase);
				const publicKey = await checkKey(privateKey, phrase, runtime.value.broker, runtime.value.dir).catch(
					(error: unknown) => {
						privateKey.fill(0);
						phrase?.fill(0);
						throw error;
					},
				);
				const staged: Staged = { kind: "key", managed: false, privateKey, passphrase: phrase, publicKey };
				return { handle: staging.put(person, use, staged), publicKey, ...fingerprintOf(publicKey) };
			},
			stageManagedKey: async ({ person, draft }) => {
				const use: StagedFor = { draft, use: "managed" };
				// The key this draft shows already, while it waits: a form opened again shows the same key.
				const kept = staging.waiting(person, use);
				if (kept?.staged.kind === "key") {
					return {
						handle: kept.handle,
						publicKey: kept.staged.publicKey,
						...fingerprintOf(kept.staged.publicKey),
					};
				}
				const { privateKey, publicKey } = makeManagedKey("p4-ssh");
				const staged: Staged = {
					kind: "key",
					managed: true,
					privateKey: Buffer.from(privateKey),
					passphrase: undefined,
					publicKey,
				};
				privateKey.fill(0);
				return { handle: staging.put(person, use, staged), publicKey, ...fingerprintOf(publicKey) };
			},
			test: async ({ person, draft, args }, ctx) => {
				oneKeyPerType(args.hostKeys);
				const signIn =
					args.signIn === undefined ? undefined : await testSignIn(args.signIn, args, draft.machine, person, ctx);
				const hostKeys = args.hostKeys.length > 0 ? args.hostKeys : await ownPins(args, draft.machine, ctx);
				const installKey = args.install === undefined ? undefined : staging.peek(person, args.install.key);
				const installPassword =
					args.install === undefined ? undefined : staging.peek(person, args.install.password);
				const install =
					installKey?.kind === "key" && installPassword?.kind === "password"
						? { publicKey: installKey.publicKey, password: Buffer.from(installPassword.password) }
						: undefined;
				const plan: TestPlan = { address: args.address, hostKeys, signIn, install };
				const id = randomBytes(8).toString("hex");
				// A newer test ends the person's last one; a test ends at its deadline too.
				tests.get(person)?.stop.abort();
				const stop = new AbortController();
				const deadline = setTimeout(() => stop.abort(), TEST_MS);
				// Only the person's current test reports: one a newer test ended may still be unwinding, and its end
				// would replace the newer run. The current one's deadline ends it with a report, its steps still
				// unwinding after that tell nothing.
				const current = () => tests.get(person)?.stop === stop;
				const show = async (test: TestRun) => {
					if (!current() || (stop.signal.aborted && test.status === "running")) return;
					const own = await live.promise;
					if (!current()) return;
					await runs.change(
						person,
						(kept) => {
							kept.run = { draft, test };
						},
						own,
					);
				};
				const tools = { broker: runtime.value.broker, dir: runtime.value.dir, daemons: piEnvDaemons };
				// Runs after this call answers: the page follows `runs`. It never rejects; a failure here is ours.
				const done = runTest(id, plan, tools, (run) => void show(run).catch(() => {}), stop.signal)
					.catch((error: unknown) => reportError("ssh: a test connection failed", error, BACKGROUND_CONTEXT))
					.finally(() => {
						clearTimeout(deadline);
						if (signIn !== undefined) clearTest(signIn);
						install?.password.fill(0);
						if (tests.get(person)?.stop === stop) tests.delete(person);
						running.delete(done);
					});
				tests.set(person, { stop });
				running.add(done);
				return id;
			},
		};
	});
}

/** How long a test may run before it is stopped (a host that hangs, a deploy that never ends). */
const TEST_MS = 120_000;

/** Refuses trusted keys with two of one type: ssh would never accept them both (a changed key isn't a second one). */
function oneKeyPerType(hostKeys: readonly string[]): void {
	const types = new Set(hostKeys.map((key) => key.split(" ")[0]));
	if (types.size === hostKeys.length) return;
	throw invalid("args", "ssh: two trusted host keys of one type", { message: messages.message("duplicateKeyType") });
}

/** A staged secret as a test uses it: a copy (the test clears it; the staged one stays for the make). */
function copyOf(staged: Staged): TestSignIn {
	if (staged.kind === "password") return { kind: "password", password: Buffer.from(staged.password) };
	return {
		kind: "key",
		privateKey: Buffer.from(staged.privateKey),
		passphrase: staged.passphrase === undefined ? undefined : Buffer.from(staged.passphrase),
		publicKey: staged.publicKey,
	};
}

/** Clears a test's secrets. */
function clearTest(signIn: TestSignIn): void {
	if (signIn.kind === "password") signIn.password.fill(0);
	else if (signIn.kind === "key") {
		signIn.privateKey.fill(0);
		signIn.passphrase?.fill(0);
	}
}

/** Host `machine`'s stored sign-in as a test uses it, its secrets read from the vault. */
async function savedSignIn(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	signIn: StoredSignIn,
	ctx: Ctx<P4Principal>,
): Promise<TestSignIn> {
	const read = (token: string) => withSecret(secrets, { thing: machine, token }, (bytes) => Buffer.from(bytes), ctx);
	switch (signIn.kind) {
		case "system":
			return { kind: "system", identityFile: signIn.identityFile };
		case "password":
			return { kind: "password", password: await read(signIn.token) };
		case "managed":
			return {
				kind: "key",
				privateKey: await read(signIn.token),
				passphrase: undefined,
				publicKey: signIn.publicKey,
			};
		case "pasted":
			return {
				kind: "key",
				privateKey: await read(signIn.token),
				passphrase: signIn.passphrase === "" ? undefined : await read(signIn.passphrase),
				publicKey: signIn.publicKey,
			};
	}
}

/** Puts host `machine`'s key from the vault into `agent`, a pasted key's passphrase through askpass. */
async function loadKey(
	secrets: Reference<typeof Secrets>,
	runtime: HostRuntime,
	agent: Agent,
	machine: SshHostId,
	signIn: Extract<StoredSignIn, { kind: "managed" | "pasted" }>,
	ctx: Ctx<P4Principal>,
): Promise<void> {
	const passphrase = signIn.kind === "pasted" ? signIn.passphrase : "";
	const grant =
		passphrase === ""
			? undefined
			: await withSecret(
					secrets,
					{ thing: machine, token: passphrase },
					(bytes) => runtime.broker.grant(bytes),
					ctx,
				);
	try {
		await withSecret(
			secrets,
			{ thing: machine, token: signIn.token },
			(bytes) => agent.load(machine, signIn.publicKey, bytes, grant?.env),
			ctx,
		);
	} finally {
		grant?.revoke();
	}
}

/** A staged secret put into the vault for host `machine` as `kind` chose it: its stored sign-in. */
async function vaulted(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	kind: "password" | "managed" | "pasted",
	staged: Staged,
	ctx: Ctx<P4Principal>,
): Promise<StoredSignIn> {
	if (kind === "password") {
		if (staged.kind !== "password") throw staleHandle();
		return { kind, token: await secrets.put({ thing: machine, value: staged.password }, ctx) };
	}
	// A pasted key's handle is no Pi's key, nor the reverse.
	if (staged.kind !== "key" || staged.managed !== (kind === "managed")) throw staleHandle();
	const token = await secrets.put({ thing: machine, value: staged.privateKey }, ctx);
	if (kind === "managed") return { kind, token, publicKey: staged.publicKey };
	const passphrase =
		staged.passphrase === undefined ? "" : await secrets.put({ thing: machine, value: staged.passphrase }, ctx);
	return { kind, token, publicKey: staged.publicKey, passphrase };
}

/** A carried sign-in put into the vault for host `machine`: its stored sign-in. A put that fails takes the earlier out. */
async function carried(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	signIn: CarriedSignIn,
	ctx: Ctx<P4Principal>,
): Promise<StoredSignIn> {
	const put = (value: Uint8Array) => secrets.put({ thing: machine, value }, ctx);
	switch (signIn.kind) {
		case "system":
			return signIn;
		case "password":
			return { kind: "password", token: await put(signIn.password) };
		case "managed":
			return { kind: "managed", token: await put(signIn.privateKey), publicKey: signIn.publicKey };
		case "pasted": {
			const token = await put(signIn.privateKey);
			try {
				const passphrase = signIn.passphrase === undefined ? "" : await put(signIn.passphrase);
				return { kind: "pasted", token, publicKey: signIn.publicKey, passphrase };
			} catch (error) {
				await removeAll(secrets, machine, [{ token }], ctx);
				throw error;
			}
		}
	}
}

/** Takes `tokens` of host `machine` out of the vault, as far as it can: the caller's failure is the one it reports. */
async function removeAll(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	tokens: readonly { readonly token: string }[],
	ctx: Ctx<P4Principal>,
): Promise<void> {
	for (const { token } of tokens) await secrets.remove({ thing: machine, token }, ctx).catch(() => {});
}

/**
 * Whether host `machine`'s stored data `old` holds `carried` already: its address, its trusted keys and its sign-in,
 * the secrets the same bytes (one the vault can't give here is not held; a vault failing passes on).
 */
async function holds(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	old: StoredHost,
	carried: { readonly address: SshAddress; readonly hostKeys: readonly string[]; readonly signIn: CarriedSignIn },
	ctx: Ctx<P4Principal>,
): Promise<boolean> {
	if (!sameAddress(old.address, carried.address) || !sameKeys(old.hostKeys, carried.hostKeys)) return false;
	const same = (token: string, value: Uint8Array) =>
		withSecret(
			secrets,
			{ thing: machine, token },
			(bytes) => Buffer.from(value.buffer, value.byteOffset, value.byteLength).equals(bytes),
			ctx,
		).catch((error: unknown) => {
			if (valueUnavailable(error)) return false;
			throw error;
		});
	const { signIn } = carried;
	const was = old.signIn;
	switch (signIn.kind) {
		case "system":
			return was.kind === "system" && was.identityFile === signIn.identityFile;
		case "password":
			return was.kind === "password" && (await same(was.token, signIn.password));
		case "managed":
			return (
				was.kind === "managed" && was.publicKey === signIn.publicKey && (await same(was.token, signIn.privateKey))
			);
		case "pasted": {
			if (was.kind !== "pasted" || was.publicKey !== signIn.publicKey) return false;
			const phrase =
				signIn.passphrase === undefined
					? was.passphrase === ""
					: was.passphrase !== "" && (await same(was.passphrase, signIn.passphrase));
			return phrase && (await same(was.token, signIn.privateKey));
		}
	}
}

/** Whether two addresses are the same: host, port and user, an omitted port only the same as an omitted one. */
export function sameAddress(a: SshAddress, b: SshAddress): boolean {
	// An omitted port is the one the server user's ssh configuration gives the host (`route.ts`), not always 22.
	return a.host === b.host && a.port === b.port && a.user === b.user;
}

/** The vault tokens (with a key's public key) a replaced sign-in leaves to clean up. */
function retiredOf(signIn: StoredSignIn): { readonly token: string; readonly publicKey: string }[] {
	switch (signIn.kind) {
		case "system":
			return [];
		case "password":
			return [{ token: signIn.token, publicKey: "" }];
		case "managed":
			return [{ token: signIn.token, publicKey: signIn.publicKey }];
		case "pasted":
			return [
				{ token: signIn.token, publicKey: signIn.publicKey },
				...(signIn.passphrase === "" ? [] : [{ token: signIn.passphrase, publicKey: "" }]),
			];
	}
}

/** The refusal of a staged secret that is gone. */
function staleHandle(): Error {
	return invalid("args", "ssh: no such staged secret", { message: messages.message("staleHandle") });
}

/** The refusal of a password where this server keeps no master connections. */
function noPasswordHere(): Error {
	return invalid("args", "ssh: no password sign-in on this server", { message: messages.message("noPasswordHere") });
}

/** The ssh plugin's files in Pi's data directory (`dataDir()`, read at each use). */
function filesOf(dataDir: () => string) {
	const dir = () => join(dataDir(), "ssh");
	return {
		get knownHosts() {
			return join(dir(), "known_hosts");
		},
		get keys() {
			return join(dir(), "keys");
		},
		publicKey: (machine: SshHostId) => join(dir(), "keys", `${machine}.pub`),
		route: (machine: SshHostId) => join(dir(), "routes", machine),
	};
}

/** An address as pi-env's target takes it (no key). */
function addressOf(address: SshAddress): Pick<PiEnvTarget, "host" | "user" | "port"> {
	const { host, user, port } = address;
	return { host, ...(user === undefined ? {} : { user }), ...(port === undefined ? {} : { port }) };
}

/** Whether two lists of trusted keys are the same, key by key. */
function sameKeys(a: readonly string[] | undefined, b: readonly string[]): boolean {
	return a !== undefined && a.length === b.length && a.every((key, i) => key === b[i]);
}
