import { execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { chmod, mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import type { FileInfo } from "@earendil-works/pi-durable/env";
import {
	acceptHostKey,
	type Connection,
	connectSsh,
	deployDaemon,
	detectPlatform,
	forgetHostKey,
	HostKeyChangedError,
	HostKeyUnknownError,
	nodePlatform,
	packagedDaemon,
	RemoteExecutionEnv,
	type RemotePlatform,
	runDaemon,
	type SshTarget,
	scanHostKey,
} from "@earendil-works/pi-env";
import { compile } from "@earendil-works/pi-schema";
import { BACKGROUND_CONTEXT } from "@p2/app/v1";
import { type OwnerRadius, ownerRadiusAccess, readRadiusConfig, remotePaths, value } from "@p2/app/v1/node";
import {
	ENV_NAME,
	type EnvConfig,
	envId,
	envRevision,
	type GondolinEnvConfig,
	loadEnvs,
	machineEntries,
	type RadiusEnvConfig,
	type SshEnvConfig,
	saveEnv,
	syncMachineEnvs,
} from "./config.ts";
import { connectionRevision } from "./connection-revision.ts";
import type {
	DirectoryListing,
	Enrollment,
	EnvSummary,
	EnvTest,
	Installed,
	MachineListing,
	SandboxStatus,
	SandboxSupport,
} from "./contract.ts";
import { installedServer, recordInstall } from "./installs.ts";
import { enrollMachine, INSTALL_TIMEOUT_MS, installAgent, listMachines, removeMachine } from "./radius-machines.ts";
import { envConnection, type RemoteSession, remoteSession, sandboxHost, sshOptions } from "./remote-env.ts";
import { launcherCommand, sandboxArgument, sandboxKey, sandboxRevision } from "./sandbox-host.ts";
import { LauncherCheckSchema, LauncherStatusSchema } from "./sandbox-schema.ts";
import { deleteSecret, listSecrets, type SecretInfo, sandboxSecrets, saveSecret } from "./secrets.ts";

const errorMessage = (error: unknown): string => (error instanceof Error ? error.message : String(error));

const context = BACKGROUND_CONTEXT;
/** Directory browsing keeps a connection this long after its last use: a new one costs several ssh handshakes. */
const IDLE_MS = 600_000;
/** Most entries one listing reads; the first 1,000 directories are shown, as for local directories. */
const LISTING_SCAN = 10_000;
const LISTING_LIMIT = 1000;
/** Largest private key accepted by upload. */
const MAX_KEY_BYTES = 16 * 1024;

const run = promisify(execFile);
const checkReport = compile(LauncherCheckSchema);
const statusReport = compile(LauncherStatusSchema);

type Browser = { revision: string; session: RemoteSession; timer?: ReturnType<typeof setTimeout> };

/** Owner management of `envs.json`, host keys, connection tests and remote directory browsing for new sessions. */
export class EnvManager {
	readonly directory: string;
	private readonly uses: (name: string) => Promise<number>;
	private readonly tests = new Map<string, EnvTest>();
	private readonly browsers = new Map<string, Browser>();

	private readonly session: (name: string, config: EnvConfig) => RemoteSession;
	/** The sandbox launcher's source directory (this plugin's sandbox/). */
	private readonly launcher: string;
	/** The owner at Radius: machines running `pi-env agent` and their enrollment. */
	private readonly radius: () => Promise<OwnerRadius>;
	/** The last work queued for each Radius machine's agent (`withAgent`). */
	private readonly agentWork = new Map<string, Promise<void>>();
	/** SSH environments `install` is running on: one install at a time each. */
	private readonly installing = new Set<string>();
	/** The owner's machines at Radius as last listed (`refreshMachines`), and who hears of each new listing. */
	private listing: MachineListing = { kind: "reading" };
	private readonly listeners = new Set<(listing: MachineListing) => void>();
	/** The listing in flight: a refresh asked for meanwhile shares it. */
	private refreshing: Promise<MachineListing> | undefined;

	/** `session` replaces SSH for tests: the environment that browses an env's directories. */
	constructor(
		directory: string,
		uses: (name: string) => Promise<number>,
		launcher: string,
		session: (name: string, config: EnvConfig) => RemoteSession = (name, config) =>
			remoteSession(directory, name, config, "/", { launcher }),
	) {
		this.directory = directory;
		this.uses = uses;
		this.launcher = launcher;
		this.session = session;
		this.radius = ownerRadiusAccess(directory);
	}

	async config(name: string): Promise<EnvConfig> {
		const configs = await loadEnvs(this.directory);
		const config = Object.hasOwn(configs, name) ? configs[name] : undefined;
		if (!config) throw new Error(`Environment "${name}" is not configured`);
		return config;
	}

	/** An SSH env's configuration; sandboxes and Radius machines have no host keys or SSH keys of their own. */
	async sshConfig(name: string): Promise<SshEnvConfig> {
		const config = await this.config(name);
		if (config.type === "gondolin") throw new Error(`"${name}" is a sandbox; manage its host's SSH settings instead`);
		if (config.type !== "ssh") throw new Error(`"${name}" is reached through Radius, not over SSH`);
		return config;
	}

	/**
	 * A pi-env connection to env `name` configured as `config` (a sandbox: through its host), with p2's key and known
	 * hosts, deploying the daemon pi-env ships. It starts at its first request; the caller closes it.
	 */
	connection(name: string, config: EnvConfig): Connection {
		return envConnection(this.directory, name, config, { launcher: this.launcher }).connection;
	}

	async list(): Promise<EnvSummary[]> {
		const envs = await loadEnvs(this.directory);
		return Promise.all(
			Object.entries(envs)
				.sort(([a], [b]) => a.localeCompare(b))
				.map(async ([name, config]) => {
					const test = this.tests.get(`${name}@${envRevision(config)}`);
					return { name, config, sessions: await this.uses(name), ...(test ? { test } : {}) };
				}),
		);
	}

	/**
	 * Other changes of a sandbox apply when its VM restarts; moving it to another host stops the VM on the old one first
	 * (nothing could reach it afterwards), refusing the change when that fails. A Radius machine saved under `name` (an
	 * SSH environment switched to its agent) replaces the machine's other entry, unless sessions use that one.
	 * `withoutRadius` (pages that cannot see Radius machines) refuses to replace one.
	 */
	async save(name: string, config: EnvConfig, options: { withoutRadius?: boolean } = {}): Promise<void> {
		const configs = await loadEnvs(this.directory);
		const previous = Object.hasOwn(configs, name) ? configs[name] : undefined;
		if (previous?.type === "radius" && options.withoutRadius)
			throw new Error(`"${name}" is a Radius machine; reload this page to change it`);
		if (config.type === "radius")
			for (const other of machineEntries(configs, config.server)) {
				const uses = other === name ? 0 : await this.uses(other);
				if (uses > 0)
					throw new Error(
						`This machine is environment "${other}" already, used by ${uses} session${uses === 1 ? "" : "s"}`,
					);
			}
		if (previous?.type === "gondolin" && (config.type !== "gondolin" || config.host !== previous.host))
			await this.sandboxStop(name).catch((error: unknown) => {
				throw new Error(
					`Could not stop sandbox ${name}'s VM on "${previous.host}", so it was not moved: ${errorMessage(error)}`,
				);
			});
		await saveEnv(this.directory, name, config);
		this.release(name);
	}

	/**
	 * Refused while any session, archived or not, references the env, unless `force`: sessions never fall back to local
	 * tools, so theirs refuse to run until they move. A sandbox's VM is stopped and its run directory removed first
	 * (nothing could stop it once its configuration is gone); deleting is refused when that fails. A Radius machine is
	 * removed at Radius first (its credentials revoked, its agent disconnected): otherwise the next listing would add it
	 * again.
	 */
	async delete(name: string, force = false, withoutRadius = false): Promise<void> {
		const configs = await loadEnvs(this.directory);
		const config = Object.hasOwn(configs, name) ? configs[name] : undefined;
		if (withoutRadius && config?.type === "radius")
			throw new Error(`"${name}" is a Radius machine; reload this page to delete it`);
		const uses = await this.uses(name);
		if (uses > 0 && !force) throw new Error(`${uses} session${uses === 1 ? "" : "s"} still use "${name}"`);
		if (config?.type === "gondolin")
			await this.sandboxCommand(name, "forget").catch((error: unknown) => {
				throw new Error(`Could not stop sandbox ${name}'s VM, so it was not deleted: ${errorMessage(error)}`);
			});
		// Signed out, nothing can reach the machine nor list it: its entry goes, and a sign-in lists it again.
		if (config?.type === "radius" && (await readRadiusConfig(this.directory)) !== undefined) {
			// A listing from before the removal would add the machine again.
			await this.refreshing;
			await removeMachine(this.radius, config.server);
		}
		await saveEnv(this.directory, name, undefined);
		await recordInstall(this.directory, name, undefined);
		this.release(name);
		if (config?.type === "radius") await this.refreshMachines();
		await deleteSecret(this.directory, name);
		// A key p2 generated or stored for this env goes with it.
		const key = this.keyPath(name);
		await rm(key, { force: true });
		await rm(`${key}.pub`, { force: true });
	}

	/**
	 * Where p2 keeps an env's private key, in the private data directory. Keyed by name, so a key can be made
	 * while the env is still being created.
	 */
	keyPath(name: string): string {
		if (!ENV_NAME.test(name)) throw new Error("Invalid environment name");
		return join(this.directory, "ssh", "keys", name);
	}

	/** The public key of the env's managed private key, if p2 keeps one. */
	async publicKey(name: string): Promise<string | undefined> {
		return (await readFile(`${this.keyPath(name)}.pub`, "utf8").catch(() => undefined))?.trim();
	}

	/** A saved env uses `path` as its identity file from now on; an env being created gets it from its form. */
	private async adoptKey(name: string, path: string): Promise<void> {
		const configs = await loadEnvs(this.directory);
		const config = Object.hasOwn(configs, name) ? configs[name] : undefined;
		if (config?.type === "ssh" && config.identityFile !== path)
			await this.save(name, { ...config, identityFile: path });
	}

	/**
	 * A new ed25519 key for the env, kept in p2's data directory and used as its identity file; returns the
	 * public key to install on the host. An existing managed key is kept, so generating twice never locks you out.
	 */
	async generateKey(name: string): Promise<string> {
		const path = this.keyPath(name);
		if ((await this.publicKey(name)) === undefined) {
			await mkdir(join(this.directory, "ssh", "keys"), { recursive: true, mode: 0o700 });
			await rm(path, { force: true });
			await run("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-C", `p2-${name}`, "-f", path]);
			await chmod(path, 0o600);
		}
		await this.adoptKey(name, path);
		const publicKey = await this.publicKey(name);
		if (publicKey === undefined) throw new Error("Could not generate a key");
		return publicKey;
	}

	/**
	 * Keep an existing private key (OpenSSH or PEM text) for the env and use it as its identity file; returns its public
	 * key. Keys with a passphrase are refused: nothing could type it when a session connects.
	 */
	async uploadKey(name: string, key: string): Promise<string> {
		this.keyPath(name);
		if (Buffer.byteLength(key) > MAX_KEY_BYTES || !key.includes("PRIVATE KEY")) throw new Error("Not a private key");
		const directory = join(this.directory, "ssh", "keys");
		await mkdir(directory, { recursive: true, mode: 0o700 });
		const temporary = join(directory, `.upload-${randomBytes(6).toString("hex")}`);
		try {
			await writeFile(temporary, key.endsWith("\n") ? key : `${key}\n`, { mode: 0o600, flag: "wx" });
			let publicKey: string;
			try {
				// An empty passphrase: a protected key fails here instead of when a session connects.
				publicKey = (await run("ssh-keygen", ["-y", "-P", "", "-f", temporary])).stdout.trim();
			} catch {
				throw new Error("The key is protected by a passphrase or is not a valid private key");
			}
			const path = this.keyPath(name);
			await rename(temporary, path);
			await writeFile(`${path}.pub`, `${publicKey}\n`, { mode: 0o600 });
			await this.adoptKey(name, path);
			return publicKey;
		} finally {
			await rm(temporary, { force: true });
		}
	}

	/**
	 * Connect as a session would (detect, deploy, start; a sandbox: start its VM), then measure what the Envs panel
	 * shows. An SSH env's test also reports whether it can host sandboxes.
	 */
	async test(name: string): Promise<EnvTest> {
		const config = await this.config(name);
		const key = `${name}@${envRevision(config)}`;
		const result =
			config.type === "ssh"
				? await this.testSsh(name, config)
				: config.type === "radius"
					? await this.testRadius(name, config)
					: await this.testSandbox(name, config);
		this.tests.set(key, result);
		return result;
	}

	/** Measure a started connection: its home, round trip and watch mode. */
	private async measure(
		name: string,
		config: EnvConfig,
		connection: Connection,
		remote: { platform: string; arch: string },
		warnings: string[],
	): Promise<EnvTest> {
		const info = await connection.info();
		const env = new RemoteExecutionEnv({ connection, id: envId(name, config), cwd: info.home });
		const started = performance.now();
		value(await env.fileInfo(info.home, context));
		const latencyMs = Math.round(performance.now() - started);
		const watcher = value(await env.watch([{ path: info.home }], () => {}, context));
		const watchMode = watcher.mode;
		await watcher.stop(context);
		return {
			ok: true,
			testedAt: Date.now(),
			platform: remote.platform,
			arch: remote.arch,
			home: info.home,
			version: info.version,
			latencyMs,
			watchMode,
			warnings,
		};
	}

	private async testSandbox(name: string, config: GondolinEnvConfig): Promise<EnvTest> {
		const { connection } = envConnection(this.directory, name, config, {
			launcher: this.launcher,
			onLog: () => {},
		});
		try {
			const info = await connection.info();
			return await this.measure(name, config, connection, { platform: "linux", arch: info.arch }, []);
		} catch (error) {
			return { ok: false, testedAt: Date.now(), error: errorMessage(error) };
		} finally {
			connection.close();
		}
	}

	/** A machine through Radius reports its system in `hello`, in the daemon's spelling (`macos`, `aarch64`). */
	private async testRadius(name: string, config: RadiusEnvConfig): Promise<EnvTest> {
		const { connection } = envConnection(this.directory, name, config, { onLog: () => {} });
		try {
			const info = await connection.info();
			const platform = info.os === "macos" ? "darwin" : info.os;
			return await this.measure(name, config, connection, { platform, arch: nodePlatform(info).arch }, []);
		} catch (error) {
			return { ok: false, testedAt: Date.now(), error: errorMessage(error) };
		} finally {
			connection.close();
		}
	}

	/** The owner's machines at Radius as last listed. */
	get machines(): MachineListing {
		return this.listing;
	}

	/** `listener` hears of every new listing from now on; the result stops it. */
	subscribeMachines(listener: (listing: MachineListing) => void): () => void {
		this.listeners.add(listener);
		return () => this.listeners.delete(listener);
	}

	/**
	 * Lists the owner's machines at Radius now and makes envs.json follow (`syncMachineEnvs`): a new machine becomes an
	 * environment, a removed one's goes unless sessions use it. A failed listing changes nothing and is the listing's
	 * state, as is not being signed in.
	 */
	refreshMachines(): Promise<MachineListing> {
		this.refreshing ??= this.readMachines().finally(() => {
			this.refreshing = undefined;
		});
		return this.refreshing;
	}

	private async readMachines(): Promise<MachineListing> {
		let listing: MachineListing;
		try {
			if ((await readRadiusConfig(this.directory)) === undefined) listing = { kind: "signedOut" };
			else {
				const machines = await listMachines(this.radius);
				const configs = await loadEnvs(this.directory);
				const inUse = new Set<string>();
				for (const [name, config] of Object.entries(configs))
					if (config.type === "radius" && (await this.uses(name)) > 0) inUse.add(name);
				await syncMachineEnvs(this.directory, machines, inUse);
				listing = { kind: "listed", machines };
			}
		} catch (error) {
			listing = { kind: "failed", error: errorMessage(error) };
		}
		// Every few minutes the same listing: open pages hear of a change only.
		if (sameListing(listing, this.listing)) return this.listing;
		this.listing = listing;
		for (const listener of this.listeners) listener(listing);
		return listing;
	}

	/** A new enrollment code and the commands that install `pi-env agent` with it, for a machine named `name`. */
	enroll(name: string | undefined): Promise<Enrollment> {
		return enrollMachine(this.radius, name);
	}

	/**
	 * Installs `pi-env agent` as a service on SSH environment `name`, enrolled with Radius under that name, and returns
	 * the machine's server ID. The environment stays an SSH environment until the owner saves it as a Radius machine. The
	 * install is recorded with the host it reached (`installs.ts`): installing on that host again re-enrolls the same
	 * machine.
	 */
	async install(name: string): Promise<Installed> {
		if (this.installing.has(name)) throw new Error(`pi-env agent is being installed on "${name}" already`);
		this.installing.add(name);
		try {
			const config = await this.sshConfig(name);
			const options = sshOptions(this.directory, name, config);
			const target = `${config.user ?? ""}@${config.host}:${config.port ?? 22}`;
			const remote = await detectPlatform(options);
			const file = await deployDaemon(options, remote, packagedDaemon(remote));
			const installed = await installAgent(
				this.radius,
				(args, stdin) =>
					runDaemon(options, remote, file, args, {
						...(stdin === undefined ? {} : { stdin }),
						timeoutMs: INSTALL_TIMEOUT_MS,
					}),
				name,
				await installedServer(this.directory, name, target),
			);
			await recordInstall(this.directory, name, { target, server: installed.server });
			return installed;
		} finally {
			this.installing.delete(name);
		}
	}

	/**
	 * Runs `work` with requests to the agent of Radius machine `name` on the shared browsing connection, for what only an
	 * agent serves (its port forwards: `forwards`, `forwardSet`, `forwardRemove`). One `work` at a time per machine, so a
	 * read and the write that follows it never interleave with another's.
	 */
	async withAgent<T>(
		name: string,
		work: (request: (op: string, json: Record<string, unknown>) => Promise<Record<string, unknown>>) => Promise<T>,
	): Promise<T> {
		const previous = this.agentWork.get(name) ?? Promise.resolve();
		const run = previous.then(async () => {
			const config = await this.config(name);
			if (config.type !== "radius") throw new Error(`"${name}" is not a machine reached through Radius`);
			const session = await this.browser(name);
			return work(async (op, json) => (await session.connection.request(op, json)).json);
		});
		// The queue goes on after a failure; the failure is this work's caller's.
		const settled = run.then(
			() => undefined,
			() => undefined,
		);
		this.agentWork.set(name, settled);
		void settled.then(() => {
			if (this.agentWork.get(name) === settled) this.agentWork.delete(name);
		});
		return run;
	}

	private async testSsh(name: string, config: SshEnvConfig): Promise<EnvTest> {
		const options = sshOptions(this.directory, name, config);
		let result: EnvTest;
		try {
			const { connection, remote } = await connectSsh({ ...options, onLog: () => {} });
			try {
				result = await this.measure(name, config, connection, remote, [...remote.warnings]);
				if (result.ok) result.sandboxes = await sandboxSupport(options, remote, this.launcher);
			} finally {
				connection.close();
			}
		} catch (error) {
			result = { ok: false, testedAt: Date.now(), error: errorMessage(error) };
			if (error instanceof HostKeyUnknownError || error instanceof HostKeyChangedError) {
				// Show what the host presents now; accepting it is the owner's decision.
				const scanned = await scanHostKey(options).catch(() => undefined);
				result.hostKey = {
					state: error instanceof HostKeyUnknownError ? "unknown" : "changed",
					fingerprints: scanned?.fingerprints ?? [],
					lines: scanned?.lines ?? [],
				};
			}
		}
		return result;
	}

	/** The host of sandbox `name` and the system it runs (Linux, or the error saying otherwise). */
	private async sandboxTarget(
		name: string,
	): Promise<{ config: GondolinEnvConfig; target: SshTarget; remote: RemotePlatform }> {
		const config = await this.config(name);
		if (config.type !== "gondolin") throw new Error(`"${name}" is not a sandbox`);
		const target = await sandboxHost(this.directory, name, config.host);
		const remote = await detectPlatform(target);
		if (remote.platform !== "linux")
			throw new Error(`Sandboxes need a Linux host; "${config.host}" runs ${remote.platform}`);
		return { config, target, remote };
	}

	/** Run a launcher command for sandbox `name` on its host and read the VM's state from its answer. */
	private async sandboxCommand(
		name: string,
		command: "status" | "start" | "stop" | "reset" | "forget",
	): Promise<SandboxStatus> {
		const { config, target, remote } = await this.sandboxTarget(name);
		const key = sandboxKey(this.directory, name);
		const secrets = await sandboxSecrets(this.directory, name);
		const args = command === "start" ? [command, key, sandboxArgument(config, secrets.meta)] : [command, key];
		const input = command === "start" ? JSON.stringify(secrets.values) : undefined;
		const report = await launcherCommand(target, remote, this.launcher, args, input);
		// The host's answer is wire input.
		if (!statusReport.check(report)) throw new Error("Unexpected answer from the sandbox launcher");
		if (report.state === "stopped") return { state: "stopped" };
		return {
			state: "running",
			startedAt: report.startedAt,
			cpus: report.cpus,
			memoryMb: report.memoryMb,
			current: report.revision === sandboxRevision(config, secrets.meta),
		};
	}

	sandboxStatus(name: string): Promise<SandboxStatus> {
		return this.sandboxCommand(name, "status");
	}

	async sandboxStart(name: string): Promise<SandboxStatus> {
		return this.sandboxCommand(name, "start");
	}

	/** Stops the VM; the browsing connection goes with it. */
	async sandboxStop(name: string): Promise<SandboxStatus> {
		this.release(name);
		return this.sandboxCommand(name, "stop");
	}

	/** Stops the VM and removes its disk: the next start begins from the guest image again. */
	async sandboxResetDisk(name: string): Promise<SandboxStatus> {
		this.release(name);
		return this.sandboxCommand(name, "reset");
	}

	/** Sandbox `name`'s secrets, without values. */
	async secrets(name: string): Promise<SecretInfo[]> {
		const config = await this.config(name);
		if (config.type !== "gondolin") throw new Error(`"${name}" is not a sandbox`);
		return listSecrets(this.directory, name);
	}

	/**
	 * Set a secret of sandbox `name`; `addHosts` first adds its hosts the sandbox does not allow yet. Applies when the VM
	 * starts next (the configuration's revision changes).
	 */
	async setSecret(
		name: string,
		secret: { name: string; value?: string; hosts: string[]; preset?: string },
		addHosts: boolean,
	): Promise<void> {
		let config = await this.config(name);
		if (config.type !== "gondolin") throw new Error(`"${name}" is not a sandbox`);
		const allowed = config.allowHosts ?? [];
		const missing = secret.hosts.filter((host) => !allowed.includes(host));
		if (missing.length && addHosts) {
			config = { ...config, allowHosts: [...allowed, ...missing] };
			await this.save(name, config);
		}
		const { name: secretName, ...change } = secret;
		await saveSecret(this.directory, name, secretName, change, config.allowHosts ?? []);
	}

	async deleteSecret(name: string, secret: string): Promise<void> {
		await deleteSecret(this.directory, name, secret);
	}

	async acceptHostKey(name: string, lines: readonly string[]): Promise<void> {
		await acceptHostKey(sshOptions(this.directory, name, await this.sshConfig(name)), lines);
		this.release(name);
	}

	async forgetHostKey(name: string): Promise<void> {
		await forgetHostKey(sshOptions(this.directory, name, await this.sshConfig(name)));
		this.release(name);
	}

	/** A connection for browsing an env's directories, shared and closed after a while without use. */
	private async browser(name: string): Promise<RemoteSession> {
		const configs = await loadEnvs(this.directory);
		const config = await this.config(name);
		// A sandbox's connection goes through its host: an edit of either starts a new one.
		const revision = connectionRevision(configs, config);
		let browser = this.browsers.get(name);
		if (browser?.revision !== revision) {
			this.release(name);
			browser = { revision, session: this.session(name, config) };
			this.browsers.set(name, browser);
		}
		const current = browser;
		clearTimeout(current.timer);
		current.timer = setTimeout(() => {
			if (this.browsers.get(name) !== current) return;
			this.browsers.delete(name);
			current.session.connection.close();
		}, IDLE_MS);
		current.timer.unref();
		return current.session;
	}

	private release(name: string): void {
		const browser = this.browsers.get(name);
		if (!browser) return;
		this.browsers.delete(name);
		clearTimeout(browser.timer);
		browser.session.connection.close();
	}

	/** An absolute path on the env: `~` is the remote home, a relative path is relative to it. */
	private async resolve(session: RemoteSession, path: string): Promise<string> {
		const { home } = await session.connection.info();
		const paths = await remotePaths(session.connection);
		const absolute = path === "~" || path.startsWith("~/") || paths.isAbsolute(path) ? path : paths.join(home, path);
		return value(await session.env.absolutePath(absolute, context));
	}

	/**
	 * Start the connections of every SSH env and Radius machine in the background, so the first listing does not wait for
	 * them. Sandboxes are left alone: connecting to one starts its VM.
	 */
	async warm(): Promise<void> {
		for (const [name, config] of Object.entries(await loadEnvs(this.directory)))
			if (config.type !== "gondolin")
				void this.browser(name)
					.then((session) => session.connection.info())
					.catch(() => {});
	}

	/**
	 * Subdirectories of `path` on the env, following symbolic links to directories, as for local directories. Two round
	 * trips: opening fails for anything but a directory, one page holds most folders, and the close is not waited for.
	 */
	async listDirectory(name: string, path: string): Promise<DirectoryListing> {
		const session = await this.browser(name);
		const paths = await remotePaths(session.connection);
		const resolved = await this.resolve(session, path);
		const opened = await session.env.openDirReader(resolved, context);
		if (!opened.ok)
			throw new Error(
				opened.error.code === "not_directory" ? "Working directory is not a directory" : opened.error.message,
			);
		const reader = opened.value;
		const entries: FileInfo[] = [];
		let complete = false;
		try {
			while (entries.length < LISTING_SCAN) {
				const page = value(await reader.next(1000, context));
				entries.push(...page.entries);
				if (page.done) {
					complete = true;
					break;
				}
			}
		} finally {
			void reader.close(context);
		}
		const directories = (
			await Promise.all(
				entries.map(async (entry) => {
					if (entry.kind === "directory") return entry.path;
					if (entry.kind !== "symlink") return undefined;
					// fileInfo does not follow links (lstat): resolve first. All links resolve in parallel.
					const target = await session.env.canonicalPath(entry.path, context);
					if (!target.ok) return undefined;
					const followed = await session.env.fileInfo(target.value, context);
					return followed.ok && followed.value.kind === "directory" ? entry.path : undefined;
				}),
			)
		)
			.filter((entry) => entry !== undefined)
			.toSorted((a, b) => a.localeCompare(b));
		const parent = paths.dirname(resolved);
		return {
			path: resolved,
			parent: parent === resolved ? null : parent,
			directories: directories.slice(0, LISTING_LIMIT),
			truncated: !complete || directories.length > LISTING_LIMIT,
		};
	}

	/** A session's working directory on the env: resolved, optionally created, and checked to be a directory. */
	async workingDirectory(name: string, path: string, create = false): Promise<string> {
		const session = await this.browser(name);
		const resolved = await this.resolve(session, path);
		if (create) value(await session.env.createDir(resolved, { recursive: true }, context));
		const info = value(
			await session.env.fileInfo(value(await session.env.canonicalPath(resolved, context)), context),
		);
		if (info.kind !== "directory") throw new Error("Working directory is not a directory");
		return resolved;
	}

	close(): void {
		for (const name of [...this.browsers.keys()]) this.release(name);
	}
}

/** Whether two listings of the owner's machines say the same. */
function sameListing(a: MachineListing, b: MachineListing): boolean {
	if (a.kind === "failed" && b.kind === "failed") return a.error === b.error;
	if (a.kind !== "listed" || b.kind !== "listed") return a.kind === b.kind;
	return (
		a.machines.length === b.machines.length &&
		a.machines.every((machine, index) => {
			const other = b.machines[index];
			return (
				other !== undefined &&
				machine.server === other.server &&
				machine.name === other.name &&
				machine.status === other.status &&
				machine.lastSeenAt === other.lastSeenAt
			);
		})
	);
}

/** Whether the host can run sandboxes, from the launcher's `check`; a failed check is a "none" with its error. */
async function sandboxSupport(target: SshTarget, remote: RemotePlatform, launcher: string): Promise<SandboxSupport> {
	if (remote.platform !== "linux")
		return { runtime: "none", detail: `Sandboxes need Linux; this host runs ${remote.platform}.` };
	let report: unknown;
	try {
		report = await launcherCommand(target, remote, launcher, ["check"]);
	} catch (error) {
		return { runtime: "none", detail: `The sandbox check failed: ${errorMessage(error)}` };
	}
	// The host's answer is wire input.
	if (!checkReport.check(report)) return { runtime: "none", detail: "The sandbox check answered unexpectedly." };
	if (report.runtime === "native")
		return { runtime: "native", detail: `Gondolin runs with QEMU ${report.qemu}, Node ${report.node} and KVM.` };
	const [major = 0, minor = 0] = report.qemu.split(".").map(Number);
	const missing: string[] = [];
	if (!report.kvm) missing.push(report.kvmDevice ? "/dev/kvm is not accessible to this user" : "there is no /dev/kvm");
	if (!report.qemu) missing.push("QEMU is not installed (on the PATH or in ~/.local/bin)");
	else if (major < 7 || (major === 7 && minor < 2))
		missing.push(`QEMU ${report.qemu} is too old (Gondolin needs 7.2)`);
	if (!report.node || Number(report.node.split(".")[0]) < 22)
		missing.push("Node 22 or newer is not installed (on the PATH or in ~/.local/bin)");
	return { runtime: "none", detail: `This host cannot run sandboxes: ${missing.join(", ")}.` };
}
