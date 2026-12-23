// What the server keeps running for its SSH hosts, for one life of the hosts' writer (`SshAccess`).
// The private folder is a socket folder (`socketFolder`: Unix socket paths take about 100 bytes, and ssh adds a suffix
// while it makes one), derived from the data directory, so the next server finds and replaces it. Test connection
// works in it too (`tester.ts`): no socket path below it is longer than `SOCKET_BYTES`. Each master's pid is in
// `<dataDir>/ssh/masters/<host>` from its spawn on, so a server starting after a crash stops the masters the crashed
// one left. A master is made again, before anyone connects, when its host's revision changed or it exited; a
// sign-in the host refused waits for a new revision.
//
// Not on Windows yet (the askpass broker is a Unix socket with a shell script, and Windows' OpenSSH has no master
// connections): the start refuses there for good (`broken`: nothing retries it).

import { createHash } from "node:crypto";
import { mkdir, readdir, rm, writeFile } from "node:fs/promises";
import { join } from "node:path";
import { broken, invalid } from "@earendil-works/pi-roam/v1";
import type { SshTarget as PiEnvTarget } from "@earendil-works/pi-roam/v1/server";
import { AskpassBroker } from "./askpass.ts";
import type { SshHostId } from "./contract.ts";
import { type Master, MasterError, masterSocket, PASSWORD_ASKS, startMaster } from "./master.ts";
import { messages } from "./messages.ts";
import { socketFolder } from "./socket-folder.ts";
import { readPid, stopStale } from "./stale.ts";

/**
 * The most bytes a socket path takes below the runtime's folder: a master's (`masterSocket`), `/m-<8 hex>`, and the
 * 17-byte suffix (`.` and 16 characters) ssh adds while it binds. Test connection's other sockets take fewer: its
 * agents' `/t-<8 hex>/a/agent.sock` (24), a pasted key's check `/k-<8 hex>/agent.sock` (22), the broker's
 * `/askpass.sock` (13).
 */
export const SOCKET_BYTES = 11 + 17;

/** A kept master: the connection, and the host revision it was made for. */
type Kept = { readonly master: Master; readonly revision: number };

/** The server's running SSH helpers: see the file's head. */
export class HostRuntime {
	readonly dir: string;
	readonly broker: AskpassBroker;
	readonly #pids: string;
	readonly #masters = new Map<SshHostId, Kept>();
	// Each host's sign-in refused at a revision, with ssh's words.
	readonly #refused = new Map<SshHostId, { readonly revision: number; readonly words: string }>();

	private constructor(dir: string, broker: AskpassBroker, pids: string) {
		this.dir = dir;
		this.broker = broker;
		this.#pids = pids;
	}

	/** Starts the runtime of the Pi whose data directory is `dataDir`, after stopping what a crashed server left. */
	static async start(dataDir: string): Promise<HostRuntime> {
		if (process.platform === "win32") {
			throw broken(
				invalid(
					"args",
					"ssh: SSH hosts aren't available on Windows yet: Pi Roam on Windows is in progress (ERNDL-1059)",
					{
						message: messages.message("notOnWindows"),
					},
				),
			);
		}
		const pids = join(dataDir, "ssh", "masters");
		await mkdir(pids, { recursive: true, mode: 0o700 });
		for (const name of await readdir(pids)) await stopStale(join(pids, name), "ssh");
		const dir = await socketFolder(
			`pi-ssh-${createHash("sha256").update(dataDir).digest("hex").slice(0, 8)}`,
			SOCKET_BYTES,
		);
		await rm(dir, { recursive: true, force: true });
		// Not recursive: made new, private, by this process (one left in its place fails the start).
		await mkdir(dir, { mode: 0o700 });
		return new HostRuntime(dir, await AskpassBroker.start(dir), pids);
	}

	/**
	 * Host `machine`'s master connection at `revision`, made with `password()` (the password's bytes, cleared after)
	 * when none runs for it; rejects with ssh's own words when it can't sign in. A sign-in the host refused is not
	 * tried again at the same revision (a password tried on every connection could lock the account): it is refused
	 * here until the sign-in or the address changes.
	 */
	async master(
		machine: SshHostId,
		revision: number,
		target: PiEnvTarget,
		password: () => Promise<Buffer>,
	): Promise<Master> {
		const kept = this.#masters.get(machine);
		if (kept !== undefined && kept.revision === revision && kept.master.process.exitCode === null) return kept.master;
		const refused = this.#refused.get(machine);
		if (refused !== undefined && refused.revision === revision) {
			throw invalid("args", `ssh: ${machine}'s sign-in was refused before: ${refused.words}`, {
				message: messages.message("refusedBefore"),
			});
		}
		await this.drop(machine);
		const secret = await password();
		const grant = this.broker.grant(secret, PASSWORD_ASKS);
		secret.fill(0);
		// A file per host, by its whole id; the pid from the spawn on, so a crash after it leaves nothing unowned.
		const pidFile = join(this.#pids, machine);
		let master: Master;
		try {
			master = await startMaster(target, masterSocket(this.dir), grant.env, (child) =>
				writeFile(pidFile, `${child.pid}\n`, { mode: 0o600 }),
			);
		} catch (error) {
			await rm(pidFile, { force: true });
			if (error instanceof MasterError && /Permission denied/.test(error.message)) {
				this.#refused.set(machine, { revision, words: error.message });
			}
			throw error;
		} finally {
			grant.revoke();
		}
		this.#refused.delete(machine);
		const entry = { master, revision };
		this.#masters.set(machine, entry);
		void master.exited.then(async () => {
			if (this.#masters.get(machine) === entry) this.#masters.delete(machine);
			// A master made since for the host wrote its own pid there.
			if ((await readPid(pidFile)) === master.process.pid) await rm(pidFile, { force: true });
		});
		return master;
	}

	/** Ends host `machine`'s master connection, if one runs (its connections end with it). */
	async drop(machine: SshHostId): Promise<void> {
		const kept = this.#masters.get(machine);
		if (kept === undefined) return;
		this.#masters.delete(machine);
		await kept.master.close();
	}

	/**
	 * Forgets host `machine`'s sign-in state (it changed or is gone): its master ends and a sign-in refused before is
	 * forgotten, so a deleted host keeps nothing here.
	 */
	async forget(machine: SshHostId): Promise<void> {
		this.#refused.delete(machine);
		await this.drop(machine);
	}

	/** Ends every master and the broker, and removes the folder. */
	async close(): Promise<void> {
		for (const machine of [...this.#masters.keys()]) await this.drop(machine);
		await this.broker.close();
		await rm(this.dir, { recursive: true, force: true });
	}
}
