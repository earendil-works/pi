import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import {
	existsSync,
	mkdirSync,
	mkdtempSync,
	readdirSync,
	readFileSync,
	rmSync,
	statSync,
	writeFileSync,
} from "node:fs";
import { createServer, Socket } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT } from "@earendil-works/chord/context";
import { getOrThrow } from "@earendil-works/pi-durable/env";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Connection } from "../src/connection.ts";
import { LocalExecutionEnv } from "../src/list-files.ts";
import { remoteToolsDir } from "../src/paths.ts";
import { RemoteExecutionEnv } from "../src/remote-env.ts";
import {
	acceptHostKey,
	connectSsh,
	deployDaemon,
	detectPlatform,
	forgetHostKey,
	HostKeyChangedError,
	HostKeyUnknownError,
	runDaemon,
	type SshTarget,
	scanHostKey,
	sshArguments,
	sshConnection,
} from "../src/ssh.ts";
import { daemon } from "./daemon.ts";

/** The deployed daemon is named by its content. */
const deployedName = `pi-env-${createHash("sha256").update(readFileSync(daemon)).digest("hex").slice(0, 32)}`;
const context = BACKGROUND_CONTEXT;

function which(program: string): string | undefined {
	try {
		return execFileSync("sh", ["-c", `command -v ${program}`], { encoding: "utf8" }).trim() || undefined;
	} catch {
		return undefined;
	}
}

const sshd =
	process.platform === "win32"
		? undefined
		: (which("sshd") ?? (existsSync("/usr/sbin/sshd") ? "/usr/sbin/sshd" : undefined));

async function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

async function waitForPort(port: number): Promise<void> {
	for (let attempt = 0; attempt < 100; attempt++) {
		const open = await new Promise<boolean>((resolve) => {
			const socket = new Socket();
			socket.once("connect", () => resolve(true)).once("error", () => resolve(false));
			socket.connect(port, "127.0.0.1");
		}).finally(() => undefined);
		if (open) return;
		await new Promise((resolve) => setTimeout(resolve, 50));
	}
	throw new Error("sshd did not start");
}

// A disposable sshd on localhost with its own host key, client key and home directory.
describe.skipIf(sshd === undefined)("SSH bootstrap", () => {
	const root = mkdtempSync(join(tmpdir(), "pi-env-ssh-"));
	const home = join(root, "home");
	// The remote's data folder by its variable: Linux follows it; macOS reads none, and its Tools folder's path has a
	// space (Application Support), which every remote command must quote.
	const dataHome = join(root, "share");
	const tools =
		process.platform === "darwin"
			? join(home, "Library", "Application Support", "Pi", "Tools")
			: join(dataHome, "pi", "tools");
	let server: ChildProcess | undefined;
	let target: SshTarget;

	beforeAll(async () => {
		execFileSync("mkdir", ["-p", home]);
		execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, "host_key")]);
		execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, "client_key")]);
		writeFileSync(join(root, "authorized_keys"), readFileSync(join(root, "client_key.pub")));
		const port = await freePort();
		writeFileSync(
			join(root, "sshd_config"),
			[
				`Port ${port}`,
				"ListenAddress 127.0.0.1",
				`HostKey ${join(root, "host_key")}`,
				`AuthorizedKeysFile ${join(root, "authorized_keys")}`,
				`PidFile ${join(root, "sshd.pid")}`,
				"PasswordAuthentication no",
				"KbdInteractiveAuthentication no",
				"StrictModes no",
				`SetEnv HOME=${home} XDG_DATA_HOME=${dataHome}`,
				"",
			].join("\n"),
		);
		writeFileSync(join(root, "ssh_config"), "");
		server = spawn(sshd!, ["-D", "-e", "-f", join(root, "sshd_config")], { stdio: "ignore" });
		await waitForPort(port);
		target = {
			host: "127.0.0.1",
			port,
			user: userInfo().username,
			identityFile: join(root, "client_key"),
			knownHostsFile: join(root, "known_hosts"),
			hostKeyAlias: "pi-env-test",
			configFile: join(root, "ssh_config"),
		};
	});

	afterAll(() => {
		server?.kill();
		rmSync(root, { recursive: true, force: true });
	});

	it("refuses an untrusted host, then deploys and runs the daemon once its key is accepted", async () => {
		await expect(connectSsh({ ...target, binary: daemon })).rejects.toBeInstanceOf(HostKeyUnknownError);

		const scanned = await scanHostKey(target);
		const expected = execFileSync("ssh-keygen", ["-lf", join(root, "host_key.pub")], { encoding: "utf8" }).split(
			" ",
		)[1];
		expect(scanned.fingerprints.join("\n")).toContain(expected);
		await acceptHostKey(target, scanned.lines);

		mkdirSync(tools, { recursive: true });
		writeFileSync(join(tools, "pi-env-0123456789abcdef0123456789abcdef"), "old");
		// The old layout's Tools folder is left as it is.
		const oldTools = join(home, ".pi/mobile/tools");
		mkdirSync(oldTools, { recursive: true });
		writeFileSync(join(oldTools, "pi-env-0123456789abcdef0123456789abcdef"), "old");
		const { connection, remote } = await connectSsh({ ...target, binary: daemon });
		try {
			expect(remote.home).toBe(home);
			expect(remote.dataHome).toBe(process.platform === "darwin" ? undefined : dataHome);
			const deployed = readFileSync(join(tools, deployedName));
			expect(deployed.equals(readFileSync(daemon))).toBe(true);
			// Daemons of other contents are removed.
			expect(readdirSync(tools).filter((name) => name.startsWith("pi-env-"))).toEqual([deployedName]);
			expect(readdirSync(oldTools)).toEqual(["pi-env-0123456789abcdef0123456789abcdef"]);
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home });
			getOrThrow(await env.writeFile("over-ssh.txt", "hello", context));
			expect(getOrThrow(await env.readTextFile("over-ssh.txt", context))).toBe("hello");
			const output: string[] = [];
			const result = getOrThrow(
				await env.exec(["sh", "-c", 'printf "%s" "$HOME"'], { onOutput: (text) => output.push(text) }, context),
			);
			expect(result.exitCode).toBe(0);
			expect(output.join("")).toBe(home);
		} finally {
			connection.close();
		}
	}, 60_000);

	it("runs the deployed daemon once with arguments quoted for the remote shell", async () => {
		const remote = await detectPlatform(target);
		const file = await deployDaemon(target, remote, daemon);
		const state = join(root, "state with 'quotes' and $HOME");
		const output = await runDaemon(target, remote, file, ["status", "--state", state], { stdin: "unused\n" });
		expect(JSON.parse(output.trim().split("\n").at(-1) ?? "")).toMatchObject({ enrolled: false, stateDir: state });
		await expect(runDaemon(target, remote, file, ["no-such-command"])).rejects.toThrow(/exit code/);
	}, 60_000);

	it("reuses a verified daemon and replaces a tampered one", async () => {
		const file = join(tools, deployedName);
		const before = statSync(file).mtimeMs;
		(await connectSsh({ ...target, binary: daemon })).connection.close();
		expect(statSync(file).mtimeMs).toBe(before);

		writeFileSync(file, "tampered");
		const { connection } = await connectSsh({ ...target, binary: daemon });
		try {
			expect(readFileSync(file).equals(readFileSync(daemon))).toBe(true);
			expect((await connection.info()).home).toBe(home);
		} finally {
			connection.close();
		}
	}, 60_000);

	it("verifies the daemon again before starting it after a lost connection", async () => {
		const { connection } = await connectSsh({ ...target, binary: daemon });
		const file = join(tools, deployedName);
		try {
			const { pid } = await connection.info();
			process.kill(pid, "SIGKILL");
			await new Promise((done) => setTimeout(done, 300));
			// Linux refuses to write a running program's file.
			writeFileSync(file, "tampered");
			// The next start redeploys the verified binary instead of running whatever is there.
			expect((await connection.info()).pid).not.toBe(pid);
			expect(readFileSync(file).equals(readFileSync(daemon))).toBe(true);
		} finally {
			connection.close();
		}
	}, 60_000);

	it("lists files over SSH as the local environment lists them", async () => {
		const tree = join(home, "tree");
		for (const file of ["a/b.txt", "a/c/d.txt", ".hidden", "out/x.js", "skip/y.txt", ".git/HEAD"]) {
			mkdirSync(join(tree, file, ".."), { recursive: true });
			writeFileSync(join(tree, file), "");
		}
		mkdirSync(join(tree, "empty"));
		writeFileSync(join(tree, ".gitignore"), "out/\n");
		const { connection } = await connectSsh({ ...target, binary: daemon });
		const local = new Connection({ command: [daemon] });
		try {
			const remote = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home });
			const listing = getOrThrow(await remote.listFiles("tree", { exclude: ["skip"] }, context));
			expect(listing).toEqual({
				entries: [
					{ path: ".gitignore", kind: "file" },
					{ path: ".hidden", kind: "file" },
					{ path: "a", kind: "directory" },
					{ path: "a/b.txt", kind: "file" },
					{ path: "a/c", kind: "directory" },
					{ path: "a/c/d.txt", kind: "file" },
					{ path: "empty", kind: "directory" },
				],
				truncated: false,
			});
			const env = new LocalExecutionEnv({ connection: local, cwd: home });
			expect(getOrThrow(await env.listFiles("tree", { exclude: ["skip"] }, context))).toEqual(listing);
		} finally {
			connection.close();
			local.close();
		}
	}, 60_000);

	it("starts the daemon through the login shell only when asked", async () => {
		// The login shell is the account's shell: sh and bash read .profile, zsh (the macOS default) reads .zprofile.
		writeFileSync(join(home, ".profile"), "export PI_ENV_LOGIN=yes\n");
		writeFileSync(join(home, ".zprofile"), "export PI_ENV_LOGIN=yes\n");
		const login = async (loginShell: boolean) => {
			const { connection } = await connectSsh({ ...target, binary: daemon, loginShell });
			try {
				const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home });
				const output: string[] = [];
				getOrThrow(
					await env.exec(
						["sh", "-c", 'printf "%s" "$PI_ENV_LOGIN"'],
						{ onOutput: (text) => output.push(text) },
						context,
					),
				);
				return output.join("");
			} finally {
				connection.close();
			}
		};
		expect(await login(false)).toBe("");
		expect(await login(true)).toBe("yes");
	}, 60_000);

	it("connects lazily and reports a failed start as the error of the operation", async () => {
		const lazyTarget = { ...target, knownHostsFile: join(root, "lazy_known_hosts") };
		const { connection, remote } = sshConnection({ ...lazyTarget, binary: daemon });
		try {
			expect(remote()).toBeUndefined();
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home });
			// Nothing is trusted yet: each operation fails with the reason and tries again.
			const read = await env.readTextFile("missing.txt", context);
			expect(read.ok ? "ok" : read.error.message).toMatch(/not trusted/);
			const command = await env.exec(["sh", "-c", "exit 0"], undefined, context);
			expect(command.ok ? "ok" : command.error.code).toBe("spawn_error");
			await acceptHostKey(lazyTarget, (await scanHostKey(lazyTarget)).lines);
			const accepted = await env.exec(["sh", "-c", "exit 0"], undefined, context);
			expect(accepted.ok ? accepted.value.exitCode : accepted.error.message).toBe(0);
			expect(remote()?.home).toBe(home);
		} finally {
			connection.close();
		}
	}, 60_000);

	it("accepts only host keys for the alias and never replaces a trusted key silently", async () => {
		const knownHosts = join(root, "accept_known_hosts");
		const scoped = { ...target, knownHostsFile: knownHosts };
		const key = (name: string) => {
			const file = join(root, name);
			execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", file]);
			return readFileSync(`${file}.pub`, "utf8").split(" ").slice(0, 2).join(" ");
		};
		const first = key("accept_first");
		const second = key("accept_second");
		await expect(acceptHostKey(scoped, [`other-alias ${first}`])).rejects.toThrow();
		await expect(acceptHostKey(scoped, [`@cert-authority pi-env-test ${first}`])).rejects.toThrow();
		await Promise.all([
			acceptHostKey(scoped, [`pi-env-test ${first}`]),
			acceptHostKey(scoped, [`pi-env-test ${first}`]),
		]);
		expect(readFileSync(knownHosts, "utf8")).toBe(`pi-env-test ${first}\n`);
		await expect(acceptHostKey(scoped, [`pi-env-test ${second}`])).rejects.toBeInstanceOf(HostKeyChangedError);
		await forgetHostKey(scoped);
		await acceptHostKey(scoped, [`pi-env-test ${second}`]);
		expect(readFileSync(knownHosts, "utf8")).toBe(`pi-env-test ${second}\n`);
	});

	it("refuses a changed host key", async () => {
		const other = join(root, "other_key");
		execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", other]);
		const key = readFileSync(`${other}.pub`, "utf8").split(" ").slice(0, 2).join(" ");
		const knownHosts = join(root, "changed_known_hosts");
		writeFileSync(knownHosts, `pi-env-test ${key}\n`);
		await expect(connectSsh({ ...target, knownHostsFile: knownHosts, binary: daemon })).rejects.toBeInstanceOf(
			HostKeyChangedError,
		);
	}, 60_000);

	it("deploys the daemon a function picks for the detected system", async () => {
		const picked: { platform: string; arch: string }[] = [];
		const { connection, remote } = sshConnection({
			...target,
			binary: (system) => {
				picked.push({ platform: system.platform, arch: system.arch });
				return daemon;
			},
		});
		try {
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd: home });
			const ran = await env.exec(["sh", "-c", "exit 0"], undefined, context);
			expect(ran.ok ? ran.value.exitCode : ran.error.message).toBe(0);
			const detected = remote();
			expect(picked).toEqual([{ platform: detected?.platform, arch: detected?.arch }]);
		} finally {
			connection.close();
		}
	}, 60_000);

	it("runs over the application's master connection (controlPath), needing no credentials of its own", async () => {
		// ssh binds `<path>.<16 random characters>` first; under a deep TMPDIR (test.sh's on macOS) that passes the
		// 104-byte socket path limit and the master never listens, so the socket gets a short directory of its own.
		const socketDir = mkdtempSync("/tmp/pi-env-");
		const controlPath = join(socketDir, "m.sock");
		const master = spawn("ssh", ["-M", "-N", ...sshArguments({ ...target, controlPath })], { stdio: "ignore" });
		try {
			for (let attempt = 0; attempt < 200 && !existsSync(controlPath); attempt++) {
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			expect(existsSync(controlPath), "the master connection's socket").toBe(true);
			// No key of its own: only the master's session can sign this connection in.
			const muxed = { ...target, identityFile: join(root, "no-such-key"), controlPath };
			const { connection } = await connectSsh({ ...muxed, binary: daemon });
			connection.close();
			master.kill();
			await new Promise((resolve) => master.once("exit", resolve));
			await expect(connectSsh({ ...muxed, binary: daemon })).rejects.toThrow();
		} finally {
			master.kill();
			rmSync(socketDir, { recursive: true, force: true });
		}
	}, 60_000);

	it("authenticates with the agent key the public identity file names (IdentityAgent)", async () => {
		const socket = join(root, "agent.sock");
		const agent = spawn("ssh-agent", ["-D", "-a", socket], { stdio: "ignore" });
		try {
			for (let attempt = 0; attempt < 100 && !existsSync(socket); attempt++) {
				await new Promise((resolve) => setTimeout(resolve, 20));
			}
			// The private key reaches the agent on stdin only.
			execFileSync("ssh-add", ["-q", "-"], {
				input: readFileSync(join(root, "client_key")),
				env: { ...process.env, SSH_AUTH_SOCK: socket },
			});
			const agentTarget = { ...target, identityFile: join(root, "client_key.pub"), identityAgent: socket };
			const { connection } = await connectSsh({ ...agentTarget, binary: daemon });
			connection.close();
			// Without the agent the public file alone authenticates nothing.
			const noAgent = { ...agentTarget, identityAgent: join(root, "no-agent.sock") };
			await expect(connectSsh({ ...noAgent, binary: daemon })).rejects.toThrow();
		} finally {
			agent.kill();
		}
	}, 60_000);
});

describe("closing an SSH connection while it starts", () => {
	it.skipIf(process.platform === "win32")("stops the detection's ssh and resolves once it exited", async () => {
		const dir = mkdtempSync(join(tmpdir(), "pi-env-ssh-stop-"));
		const ready = join(dir, "ready");
		const exited = join(dir, "exited");
		// An ssh that never answers and takes a moment to exit when stopped.
		const ssh = join(dir, "ssh");
		writeFileSync(
			ssh,
			`#!/bin/sh\ntrap 'sleep 0.3; touch ${exited}; kill $!; exit 143' TERM\nsleep 30 &\ntouch ${ready}\nwait\n`,
			{ mode: 0o755 },
		);
		try {
			const { connection } = sshConnection({
				host: "example.invalid",
				knownHostsFile: join(dir, "known_hosts"),
				hostKeyAlias: "pi-env-stop",
				ssh,
			});
			const starting = connection.info().catch((error: unknown) => error);
			while (!existsSync(ready)) await new Promise((resolve) => setTimeout(resolve, 10));
			await connection.close();
			expect(existsSync(exited)).toBe(true);
			expect((await starting) as Error).toMatchObject({ message: "Connection closed" });
		} finally {
			rmSync(dir, { recursive: true, force: true });
		}
	});
});

// The probe's answer is a trust boundary: a fake `ssh` answers as a remote system would.
describe.skipIf(process.platform === "win32")("detecting a remote system", () => {
	/** A target whose `ssh` answers the POSIX probe with `posix`, else (Windows) the PowerShell probe with `windows`. */
	function fakeRemote(answers: { posix?: string[]; windows?: string[] }): { target: SshTarget; cleanup(): void } {
		const dir = mkdtempSync(join(tmpdir(), "pi-env-ssh-probe-"));
		const answer = (lines: string[] | undefined) =>
			lines === undefined ? "exit 1" : `printf '%s\\n' ${lines.map((line) => `'${line}'`).join(" ")}`;
		const ssh = join(dir, "ssh");
		writeFileSync(
			ssh,
			[
				"#!/bin/sh",
				"for last; do :; done",
				'case "$last" in',
				'"echo %OS%") echo Windows_NT ;;',
				`powershell*) ${answer(answers.windows)} ;;`,
				`"sh -c "*) ${answer(answers.posix)} ;;`,
				"*) exit 1 ;;",
				"esac",
				"",
			].join("\n"),
			{ mode: 0o755 },
		);
		return {
			target: { host: "probe.invalid", knownHostsFile: join(dir, "known_hosts"), hostKeyAlias: "pi-env-probe", ssh },
			cleanup: () => rmSync(dir, { recursive: true, force: true }),
		};
	}

	const windows = (home: string, localAppData: string) => [
		"PI-ENV-PROBE",
		"Windows",
		"X64",
		"-",
		home,
		"-",
		"-",
		localAppData,
	];

	it("takes the remote's LOCALAPPDATA and XDG_DATA_HOME only as absolute paths a shell takes literally", async () => {
		const cases: { answers: { posix?: string[]; windows?: string[] }; dataHome: string | undefined }[] = [
			{ answers: { windows: windows("C:\\Users\\ada", "D:\\Local") }, dataHome: "D:\\Local" },
			{ answers: { windows: windows("C:\\Users\\ada", "D:\\a&b") }, dataHome: undefined },
			{ answers: { windows: windows("C:\\Users\\ada", "D:\\100%") }, dataHome: undefined },
			{ answers: { windows: windows("C:\\Users\\ada", "Local") }, dataHome: undefined },
			{
				answers: { posix: ["PI-ENV-PROBE", "Linux", "x86_64", "GNU/Linux", "/home/ada", "-", "-", "/srv/share"] },
				dataHome: "/srv/share",
			},
			{
				answers: { posix: ["PI-ENV-PROBE", "Linux", "x86_64", "GNU/Linux", "/home/ada", "-", "-", "share"] },
				dataHome: undefined,
			},
		];
		for (const { answers, dataHome } of cases) {
			const remote = fakeRemote(answers);
			try {
				expect((await detectPlatform(remote.target)).dataHome).toBe(dataHome);
			} finally {
				remote.cleanup();
			}
		}
	});

	it("refuses a home that is not an absolute path", async () => {
		for (const answers of [
			{ posix: ["PI-ENV-PROBE", "Linux", "x86_64", "GNU/Linux", "", "-", "-", "-"] },
			{ posix: ["PI-ENV-PROBE", "Darwin", "arm64", "-", "home", "-", "-", "-"] },
			{ windows: windows("Users\\ada", "-") },
		]) {
			const remote = fakeRemote(answers);
			try {
				await expect(detectPlatform(remote.target)).rejects.toThrow(/no usable home directory/);
			} finally {
				remote.cleanup();
			}
		}
	});

	it("refuses to start a daemon at a path cmd.exe would interpret", async () => {
		const remote = fakeRemote({ windows: windows("C:\\Users\\a&b", "-") });
		try {
			const detected = await detectPlatform(remote.target);
			expect(detected).toMatchObject({ platform: "windows", shell: "cmd" });
			const file = `${remoteToolsDir(detected)}\\pi-env-0.exe`;
			await expect(runDaemon(remote.target, detected, file, ["status"])).rejects.toThrow(
				/cmd.exe cannot start pi-env/,
			);
		} finally {
			remote.cleanup();
		}
	});
});

describe("sshArguments", () => {
	it.skipIf(which("ssh") === undefined)(
		"win over a configuration that weakens trust or authentication (ssh -G)",
		() => {
			const dir = mkdtempSync(join(tmpdir(), "pi-env-ssh-g-"));
			try {
				const config = join(dir, "config");
				writeFileSync(
					config,
					[
						"Host box",
						"  KnownHostsCommand /bin/echo pin",
						"  VerifyHostKeyDNS yes",
						"  UpdateHostKeys yes",
						"  GlobalKnownHostsFile /etc/ssh/other",
						"  UserKnownHostsFile /tmp/other",
						"  StrictHostKeyChecking no",
						"  IdentityAgent /tmp/user-agent.sock",
						"  PreferredAuthentications password",
						"  GSSAPIAuthentication yes",
						"  HostbasedAuthentication yes",
						"  PKCS11Provider /lib/p11.so",
						"  AddKeysToAgent yes",
						"",
					].join("\n"),
				);
				const target = {
					host: "box",
					configFile: config,
					knownHostsFile: join(dir, "known_hosts"),
					hostKeyAlias: "pi-env-box",
					identityFile: join(dir, "key.pub"),
					identityAgent: join(dir, "agent.sock"),
				};
				const args = sshArguments(target);
				// `-G` prints the options ssh would use and connects nowhere.
				const printed = execFileSync("ssh", ["-G", ...args], { encoding: "utf8" });
				const effective = new Map<string, string[]>();
				for (const line of printed.split("\n")) {
					const [key, ...value] = line.split(" ");
					if (key !== undefined && key !== "")
						effective.set(key, [...(effective.get(key) ?? []), value.join(" ")]);
				}
				expect({
					stricthostkeychecking: effective.get("stricthostkeychecking"),
					userknownhostsfile: effective.get("userknownhostsfile"),
					globalknownhostsfile: effective.get("globalknownhostsfile"),
					knownhostscommand: effective.get("knownhostscommand"),
					verifyhostkeydns: effective.get("verifyhostkeydns"),
					updatehostkeys: effective.get("updatehostkeys"),
					identityagent: effective.get("identityagent"),
					preferredauthentications: effective.get("preferredauthentications"),
					gssapiauthentication: effective.get("gssapiauthentication"),
					hostbasedauthentication: effective.get("hostbasedauthentication"),
					pkcs11provider: effective.get("pkcs11provider"),
					addkeystoagent: effective.get("addkeystoagent"),
				}).toEqual({
					stricthostkeychecking: ["true"],
					userknownhostsfile: [target.knownHostsFile],
					globalknownhostsfile: ["none"],
					knownhostscommand: undefined,
					verifyhostkeydns: ["false"],
					updatehostkeys: ["false"],
					identityagent: [target.identityAgent],
					preferredauthentications: ["publickey"],
					gssapiauthentication: ["no"],
					hostbasedauthentication: ["no"],
					pkcs11provider: undefined,
					addkeystoagent: ["false"],
				});
			} finally {
				rmSync(dir, { recursive: true, force: true });
			}
		},
	);

	it("passes the identity agent quoted, after the identity file", () => {
		const args = sshArguments({
			host: "box",
			knownHostsFile: "/k",
			hostKeyAlias: "pi-env-box",
			identityFile: "/keys/box.pub",
			identityAgent: "/run/agent 100%.sock",
		});
		expect(args).toContain('IdentityAgent="/run/agent 100%%.sock"');
		expect(args.indexOf('IdentityAgent="/run/agent 100%%.sock"')).toBeGreaterThan(args.indexOf("IdentitiesOnly=yes"));
		expect(() =>
			sshArguments({ host: "box", knownHostsFile: "/k", hostKeyAlias: "a", identityAgent: '/a"b' }),
		).toThrow();
	});
});
