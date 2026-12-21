// A disposable sshd on this machine for the ssh plugin's tests: its own host key, `authorized_keys` and home, on a
// free loopback port, run as the test's own user (no root). Keys sign in; with `passwords`, it also offers password
// and keyboard-interactive sign-in, which refuse every password a test sends (a non-root sshd accepts only the OS
// account's own). Skipped where no sshd is installed, or no pi-env daemon for this machine is found.

import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { piEnvDaemons } from "@earendil-works/pi-roam/v1/server";
import { eventually } from "../../../test/until.ts";

/** This machine's sshd, if one is installed. */
const SSHD = ["/usr/sbin/sshd", "/usr/bin/sshd"].find((path) => existsSync(path));

/** Why the SSH cases can't run here: no sshd, or no pi-env daemon for this machine; `false`: they run. */
export const SSHD_SKIP: string | false =
	SSHD === undefined
		? "no sshd on this machine"
		: piEnvDaemons().local === undefined
			? "no pi-env daemon for this machine (npm run build:daemon in packages/env, or PI_ROAM_PI_ENV_DAEMONS)"
			: false;

/** A running sshd: its port, its folder and home, its host key's `<type> <key>`, and its end. */
export type Sshd = {
	readonly port: number;
	readonly root: string;
	readonly home: string;
	readonly hostKey: string;
	/** Lets `publicKey` sign in. */
	authorize(publicKey: string): Promise<void>;
	/** How many connections it has taken so far (from its log). */
	connections(): number;
	close(): Promise<void>;
};

/** Starts an sshd (offering passwords too with `passwords`); fails with its own words when it exits instead of listening. */
export async function startSshd(options: { readonly passwords?: boolean } = {}): Promise<Sshd> {
	const passwords = options.passwords === true ? "yes" : "no";
	if (SSHD === undefined) throw new Error("no sshd on this machine");
	const root = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-sshd-")));
	const home = join(root, "home");
	await mkdir(home);
	const port = await freePort();
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, "host_key")]);
	await writeFile(join(root, "authorized_keys"), "");
	await writeFile(
		join(root, "sshd_config"),
		[
			`Port ${port}`,
			"ListenAddress 127.0.0.1",
			`HostKey ${join(root, "host_key")}`,
			`AuthorizedKeysFile ${join(root, "authorized_keys")}`,
			`PidFile ${join(root, "sshd.pid")}`,
			`PasswordAuthentication ${passwords}`,
			`KbdInteractiveAuthentication ${passwords}`,
			"StrictModes no",
			// Cases fail logins on purpose: OpenSSH's penalties would then refuse this address a while.
			...(hasPenalties() ? ["PerSourcePenalties no"] : []),
			`SetEnv HOME=${home}`,
			// Each connection logged: a test counts them.
			"LogLevel VERBOSE",
			"",
		].join("\n"),
	);
	const server: ChildProcess = spawn(SSHD, ["-D", "-e", "-f", join(root, "sshd_config")], {
		stdio: ["ignore", "ignore", "pipe"],
	});
	let diagnostics = "";
	server.stderr?.on("data", (chunk: Buffer) => {
		diagnostics += chunk.toString("utf8");
	});
	const exited = new Promise<never>((_resolve, reject) =>
		server.once("exit", (code) => reject(new Error(`sshd exited (${code}): ${diagnostics.trim()}`))),
	);
	exited.catch(() => {});
	// An sshd that exits fails the start with what it said, rather than a wait for a port nobody opens.
	await Promise.race([listening(port), exited]);
	const hostKey = (await readFile(join(root, "host_key.pub"), "utf8")).trim().split(" ").slice(0, 2).join(" ");
	return {
		port,
		root,
		home,
		hostKey,
		authorize: (publicKey) => appendFile(join(root, "authorized_keys"), `${publicKey.trim()}\n`),
		connections: () => diagnostics.split("\n").filter((line) => line.includes("Connection from")).length,
		close: async () => {
			server.kill();
			await rm(root, { recursive: true, force: true });
		},
	};
}

/** Whether this machine's OpenSSH has per-source penalties (9.8 and newer), which the fixture turns off. */
function hasPenalties(): boolean {
	// `ssh -V` prints `OpenSSH_<major>.<minor>…` on stderr; sshd comes from the same OpenSSH.
	const version = /OpenSSH_(\d+)\.(\d+)/.exec(spawnSync("ssh", ["-V"], { encoding: "utf8" }).stderr);
	if (version === null) return false;
	const [major, minor] = [Number(version[1]), Number(version[2])];
	return major > 9 || (major === 9 && minor >= 8);
}

/** A free TCP port on the loopback. */
export function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

/** Waits until something listens on `port` (sshd says so through no watchable). */
async function listening(port: number): Promise<void> {
	await eventually(
		() =>
			new Promise<boolean>((resolve) => {
				const socket = new Socket();
				socket.once("connect", () => {
					socket.destroy();
					resolve(true);
				});
				socket.once("error", () => resolve(false));
				socket.connect(port, "127.0.0.1");
			}),
		(open) => open,
	);
}
