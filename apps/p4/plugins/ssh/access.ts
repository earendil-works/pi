// The SSH hosts' one writer on the server (`SshAccess`): every make, save, connection's preparation and delete of a host
// runs here, one at a time per host (a promise chain per host), so a save never sees another's half (a token whose
// secret a concurrent save removed), a preparation never puts back a key a save or delete just took out, and the
// known-hosts file always holds the pins the store holds. Trust takes effect at the write: a make or a save that brings
// host keys replaces the host's pins in Pi's known-hosts file under its own alias at once. A key Pi makes is made here,
// its private key put into the vault; a preparation loads it into Pi's private agent (`agent.ts`) and writes the host's
// route without the machine's own credentials (`route.ts`). A key replaced (by a new key, or by the machine's own) is
// listed in the store as retired until it left the agent and the vault, so a failed cleanup is finished by the next
// write or preparation. Every change of the trusted keys or the key raises the host's revision, which a worker compares
// to replace a connection made before. The server's connector and a worker's `SshTargets` both prepare here, so only the
// server writes the known-hosts file (pi-env orders one process's writes; two processes could lose one).

import { mkdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import {
	type Ctx,
	type FacetHost,
	invalid,
	method,
	obj,
	type P4Principal,
	type Reference,
} from "@earendil-works/p4/v1";
import {
	acceptHostKey,
	forgetHostKey,
	type SshTarget as PiEnvTarget,
	Secrets,
	ServerRuntime,
	withSecret,
} from "@earendil-works/p4/v1/server";
import { Agent, agentPaths } from "./agent.ts";
import { SshAddress, SshHostId, SshHostKeys, SshTarget } from "./contract.ts";
import { makeManagedKey } from "./managed-key.ts";
import { messages } from "./messages.ts";
import { sshPlugin } from "./plugin.ts";
import { writeRoute } from "./route.ts";
import { SshStore, type StoredHost } from "./store.ts";

/** The SSH hosts' one writer: see the file's head. */
export const SshAccess = sshPlugin.local("access", {
	version: 1,
	params: {},
	members: {
		/** Stores a new SSH host `machine` (in its `making`): its address, its trusted keys, Pi's key if chosen. */
		create: method(obj({ machine: SshHostId, address: SshAddress, hostKeys: SshHostKeys })),
		/** Changes SSH host `machine`'s address (see `SshHost.setAddress`). */
		change: method(obj({ machine: SshHostId, address: SshAddress, hostKeys: SshHostKeys })),
		/** Prepares SSH host `machine` for a connection and answers what the connection needs. */
		prepare: method(obj({ machine: SshHostId }), SshTarget),
		/** Forgets SSH host `machine` (it is gone): its pins, its keys in the agent, its files, its data. Safe to repeat. */
		forget: method(obj({ machine: SshHostId })),
	},
});

/** The alias SSH host `machine`'s keys are trusted under: its own, so another host's trust never applies to it. */
export function hostKeyAlias(machine: SshHostId): string {
	return `p4-ssh-${machine}`;
}

/** The key fields of a host reached with the machine's own key: none. */
const NO_KEY = { token: "", publicKey: "" };

/** Serves `SshAccess` on `host`. */
export function serveAccess(host: FacetHost<P4Principal>): void {
	host.serve(SshAccess, (_params, self) => {
		const store = self.get(SshStore, {});
		const secrets = self.get(Secrets, {});
		const runtime = self.registry(ServerRuntime);
		const agent = self.open(
			async () => new Agent(agentPaths(runtime.value.dataDir)),
			(opened) => opened.close(),
		);
		const files = filesOf(() => runtime.value.dataDir);
		const chains = new Map<SshHostId, Promise<unknown>>();
		// The pins and routes this object's life wrote, by host: a new life writes each host's once more at its first
		// preparation; a route again for each new address (a stored value is a new object after each write).
		const trusted = new Map<SshHostId, readonly string[]>();
		const routed = new Map<SshHostId, SshAddress>();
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
		/** Takes `stored`'s retired keys out of the agent and the vault, then off the list. */
		const cleanUp = async (machine: SshHostId, stored: StoredHost, ctx: Ctx<P4Principal>): Promise<StoredHost> => {
			if (stored.retired.length === 0) return stored;
			for (const { token, publicKey } of stored.retired) {
				await agent.value.remove(machine, publicKey);
				await secrets.remove({ thing: machine, token }, ctx);
			}
			const cleaned = { ...stored, retired: [] };
			await store.set({ thing: machine, host: cleaned }, ctx);
			return cleaned;
		};
		return {
			create: ({ machine, address, hostKeys }, ctx) =>
				locked(machine, async () => {
					const key = address.key.kind === "managed" ? await managedKey(secrets, machine, ctx) : NO_KEY;
					await store.set({ thing: machine, host: { address, hostKeys, ...key, revision: 1, retired: [] } }, ctx);
					await trust(machine, address, hostKeys);
					return null;
				}),
			change: ({ machine, address, hostKeys }, ctx) =>
				locked(machine, async () => {
					const old = await store.hosts.get(machine, ctx);
					// A host whose data is gone (deleted a moment ago) changes nothing.
					if (old === undefined) return null;
					const moved = old.address.host !== address.host || old.address.port !== address.port;
					if (moved && hostKeys.length === 0) {
						throw invalid("args", `ssh: ${machine} moved to ${address.host} without trusted host keys`, {
							message: messages.message("scanAgain"),
						});
					}
					const keepKey = address.key.kind === "managed" && old.token !== "";
					const key =
						address.key.kind === "system" ? NO_KEY : keepKey ? old : await managedKey(secrets, machine, ctx);
					const keyChanged = key.token !== old.token;
					const next: StoredHost = {
						address,
						hostKeys: hostKeys.length > 0 ? hostKeys : old.hostKeys,
						token: key.token,
						publicKey: key.publicKey,
						revision: old.revision + (keyChanged || hostKeys.length > 0 ? 1 : 0),
						retired:
							keyChanged && old.token !== ""
								? [...old.retired, { token: old.token, publicKey: old.publicKey }]
								: old.retired,
					};
					await store.set({ thing: machine, host: next }, ctx);
					if (hostKeys.length > 0) await trust(machine, address, hostKeys);
					await cleanUp(machine, next, ctx);
					return null;
				}),
			prepare: ({ machine }, ctx) =>
				locked(machine, async () => {
					const found = await store.hosts.get(machine, ctx);
					if (found === undefined) throw new Error(`ssh: no SSH host ${machine}`);
					const stored = await cleanUp(machine, found, ctx);
					if (!sameKeys(trusted.get(machine), stored.hostKeys))
						await trust(machine, stored.address, stored.hostKeys);
					const base = {
						...addressOf(stored.address),
						knownHostsFile: files.knownHosts,
						hostKeyAlias: hostKeyAlias(machine),
						revision: stored.revision,
					};
					const { key } = stored.address;
					if (key.kind === "system") {
						return key.identityFile === undefined ? base : { ...base, identityFile: key.identityFile };
					}
					const socket = await agent.value.socket();
					if (!(await agent.value.holds(machine, stored.publicKey))) {
						await mkdir(files.keys, { recursive: true, mode: 0o700 });
						await writeFile(files.publicKey(machine), `${stored.publicKey}\n`, { mode: 0o600 });
						await withSecret(
							secrets,
							{ thing: machine, token: stored.token },
							(bytes) => agent.value.load(machine, stored.publicKey, bytes),
							ctx,
						);
					}
					if (routed.get(machine) !== stored.address) {
						await writeRoute(files.route(machine), stored.address);
						routed.set(machine, stored.address);
					}
					return {
						...base,
						identityFile: files.publicKey(machine),
						identityAgent: socket,
						configFile: files.route(machine),
					};
				}),
			forget: ({ machine }, ctx) =>
				locked(machine, async () => {
					const stored = await store.hosts.get(machine, ctx);
					// The vault's secrets go with the thing; the agent's keys go here, confirmed.
					for (const { publicKey } of [...(stored?.retired ?? []), ...(stored === undefined ? [] : [stored])]) {
						if (publicKey !== "") await agent.value.remove(machine, publicKey);
					}
					trusted.delete(machine);
					routed.delete(machine);
					const alias = hostKeyAlias(machine);
					// Only the alias and the file are read to forget.
					await forgetHostKey({ host: alias, knownHostsFile: files.knownHosts, hostKeyAlias: alias });
					await rm(files.publicKey(machine), { force: true });
					await rm(files.route(machine), { force: true });
					await store.clear({ thing: machine }, ctx);
					return null;
				}),
		};
	});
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

/** Makes a key for SSH host `thing`, puts its private key into the vault and clears it: its token and public key. */
async function managedKey(
	secrets: Reference<typeof Secrets>,
	thing: SshHostId,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly token: string; readonly publicKey: string }> {
	const { privateKey, publicKey } = makeManagedKey(`p4-ssh-${thing}`);
	try {
		const token = await secrets.put({ thing, value: privateKey }, ctx);
		return { token, publicKey };
	} finally {
		privateKey.fill(0);
	}
}
