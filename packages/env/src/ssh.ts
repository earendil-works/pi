import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, statSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join, posix, win32 } from "node:path";
import { fileURLToPath } from "node:url";
import { Connection, type ConnectionOptions } from "./connection.ts";
import { remoteToolsDir } from "./paths.ts";

/** A remote system the package ships a daemon for. */
export type RemotePlatform = {
	platform: "linux" | "android" | "darwin" | "windows";
	arch: "x64" | "arm64";
	/** The remote home directory, in the remote system's own spelling. */
	home: string;
	/**
	 * The folder the remote system keeps the user's data in when a variable moves it: `XDG_DATA_HOME` on Linux and
	 * Android, `LOCALAPPDATA` on Windows, only when an absolute path; never on macOS. `remoteToolsDir` places the
	 * daemon by it.
	 */
	dataHome?: string;
	/** Windows: the shell `sshd` runs commands with (`DefaultShell`). */
	shell?: "cmd" | "powershell";
	/** Problems worth telling the owner about, such as Termux without `termux-exec`. */
	warnings: string[];
};

/** How to reach a machine with the system `ssh`. */
export interface SshTarget {
	/** Host name or `~/.ssh/config` alias. */
	host: string;
	user?: string;
	port?: number;
	identityFile?: string;
	/**
	 * The agent socket keys come from (`IdentityAgent`), e.g. an application's own `ssh-agent`; with `identityFile`
	 * naming the public key, only that agent key is offered. Authentication is then public keys only: no GSSAPI, host
	 * based, PKCS#11 or keyboard methods a configuration turns on, and no key added to the agent. `IdentityFile` and
	 * `CertificateFile` lines of the configuration still add to it (ssh has no way to take them back): an application
	 * isolating a key gives `configFile` without them.
	 */
	identityAgent?: string;
	/** Host keys this application trusts; `acceptHostKey` adds to it. */
	knownHostsFile: string;
	/** The name keys are stored under, independent of aliases, ports and jump hosts, e.g. `pi-env-<env name>`. */
	hostKeyAlias: string;
	/** The `ssh` program; default `ssh`. */
	ssh?: string;
	/** An `ssh` configuration file instead of `~/.ssh/config` (`-F`). */
	configFile?: string;
	/**
	 * The socket of a master connection the application keeps (`ControlPath`): this connection runs over it and opens
	 * none of its own (`ControlMaster=no`), so it needs no credentials; without a master there, ssh connects itself as
	 * the other options say. Default: no shared connection.
	 */
	controlPath?: string;
}

/** The remote host's key is not in `knownHostsFile`; `scanHostKey` shows it so the owner can accept it. */
export class HostKeyUnknownError extends Error {}

/** The remote host's key differs from the one in `knownHostsFile`; it is never accepted automatically. */
export class HostKeyChangedError extends Error {}

/** An `ssh` invocation that failed for another reason, with its exit code and diagnostics. */
export class SshError extends Error {
	readonly exitCode: number | null;
	readonly stderr: string;

	constructor(message: string, exitCode: number | null, stderr: string) {
		super(message);
		this.exitCode = exitCode;
		this.stderr = stderr;
	}
}

const packageRoot = fileURLToPath(new URL("..", import.meta.url));

/** No leading `-` (it would be read as an `ssh` option) and no whitespace or control characters. */
function checkField(name: string, value: string): void {
	if (value === "" || value.startsWith("-") || /[\s\x00-\x1f\x7f]/.test(value)) {
		throw new Error(`Invalid ${name}: ${JSON.stringify(value)}`);
	}
}

/** A path for an `ssh` option that expands `%` tokens: quoted, with `%` literal. */
function configPath(name: string, path: string): string {
	if (path === "" || /["\x00-\x1f\x7f]/.test(path)) throw new Error(`Invalid ${name}: ${JSON.stringify(path)}`);
	return `"${path.replaceAll("%", "%%")}"`;
}

/**
 * Arguments for `ssh` up to the host: no prompts, no forwarding of any kind, no shared connections (but over the
 * application's own master, `controlPath`), no commands from
 * the configuration, no locale forwarding (the remote uses its own), and host keys checked strictly against the
 * application's own file under a fixed alias, with every other source of trust off (no global file, no known-hosts
 * command, no DNS fingerprints) and no automatic changes to the pins (`UpdateHostKeys`). ssh takes the first value of
 * an option, so these win over the configuration's.
 */
export function sshArguments(
	target: SshTarget,
	strictHostKeys = true,
	knownHostsFile = target.knownHostsFile,
): string[] {
	checkField("host", target.host);
	checkField("host key alias", target.hostKeyAlias);
	if (target.user !== undefined) checkField("user", target.user);
	if (target.port !== undefined && (!Number.isInteger(target.port) || target.port < 1 || target.port > 65535)) {
		throw new Error(`Invalid port: ${target.port}`);
	}
	const option = (setting: string) => ["-o", setting];
	return [
		...(target.configFile === undefined ? [] : ["-F", target.configFile]),
		"-T",
		"-a",
		"-x",
		...option("BatchMode=yes"),
		...option("ClearAllForwardings=yes"),
		...option("ForwardAgent=no"),
		...option("ForwardX11=no"),
		...option("ControlMaster=no"),
		...option(
			`ControlPath=${target.controlPath === undefined ? "none" : configPath("control path", target.controlPath)}`,
		),
		...option("RemoteCommand=none"),
		...option("PermitLocalCommand=no"),
		...option("SendEnv=-*"),
		// A host that is down or rebooting fails a connection attempt within 15 s, instead of the system's TCP timeout
		// (about two minutes on Linux); keepalives end an established connection whose host stopped answering.
		...option("ConnectTimeout=15"),
		...option("ServerAliveInterval=15"),
		...option(`StrictHostKeyChecking=${strictHostKeys ? "yes" : "accept-new"}`),
		...option(`UserKnownHostsFile=${configPath("known hosts file", knownHostsFile)}`),
		...option("GlobalKnownHostsFile=none"),
		// An ssh older than the option (8.5) has no known-hosts command to turn off.
		...option("IgnoreUnknown=KnownHostsCommand"),
		...option("KnownHostsCommand=none"),
		...option("VerifyHostKeyDNS=no"),
		...option("UpdateHostKeys=no"),
		...option("HashKnownHosts=no"),
		...option(`HostKeyAlias=${target.hostKeyAlias}`),
		...(target.user === undefined ? [] : ["-l", target.user]),
		...(target.port === undefined ? [] : ["-p", String(target.port)]),
		...(target.identityFile === undefined
			? []
			: [
					...option(`IdentityFile=${configPath("identity file", target.identityFile)}`),
					...option("IdentitiesOnly=yes"),
				]),
		...(target.identityAgent === undefined
			? []
			: [
					...option(`IdentityAgent=${configPath("identity agent", target.identityAgent)}`),
					...option("PreferredAuthentications=publickey"),
					...option("GSSAPIAuthentication=no"),
					...option("HostbasedAuthentication=no"),
					...option("PKCS11Provider=none"),
					...option("AddKeysToAgent=no"),
				]),
		"--",
		target.host,
	];
}

/** How long a detection, check or upload over `ssh` may take before it is abandoned. */
const SSH_TIMEOUT_MS = 60_000;
const UPLOAD_TIMEOUT_MS = 300_000;

/**
 * Run one remote command over `ssh`, optionally feeding stdin; resolves with stdout, rejects on failure. Its timeout
 * and `signal` stop ssh; it settles only once ssh exited.
 */
function runSsh(
	target: SshTarget,
	command: string,
	options: { stdin?: Uint8Array; args?: string[]; timeoutMs?: number; signal?: AbortSignal } = {},
): Promise<string> {
	return new Promise((resolve, reject) => {
		const { signal } = options;
		if (signal?.aborted) return reject(stopped(target, ""));
		const args = options.args ?? sshArguments(target);
		const child = spawn(target.ssh ?? "ssh", [...args, command], { stdio: ["pipe", "pipe", "pipe"] });
		const timeoutMs = options.timeoutMs ?? SSH_TIMEOUT_MS;
		// Why ssh was stopped, told once it exited.
		let failure: ((diagnostics: string) => Error) | undefined;
		const stop = (why: (diagnostics: string) => Error) => {
			failure ??= why;
			child.kill();
		};
		const timer = setTimeout(
			() =>
				stop(
					(diagnostics) =>
						new SshError(
							`ssh ${target.host} did not finish within ${timeoutMs / 1000} s: ${diagnostics.trim()}`,
							null,
							diagnostics,
						),
				),
			timeoutMs,
		);
		const onAbort = () => stop((diagnostics) => stopped(target, diagnostics));
		signal?.addEventListener("abort", onAbort, { once: true });
		const stdout: Buffer[] = [];
		const stderr: Buffer[] = [];
		child.stdout.on("data", (chunk: Buffer) => stdout.push(chunk));
		child.stderr.on("data", (chunk: Buffer) => stderr.push(chunk));
		child.stdin.on("error", () => {});
		child.on("error", (error) => {
			// A program that never started tells no `close`; a started one's `close` comes after.
			if (child.pid !== undefined) return;
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			reject(new SshError(error.message, null, ""));
		});
		child.on("close", (code) => {
			clearTimeout(timer);
			signal?.removeEventListener("abort", onAbort);
			const output = Buffer.concat(stdout).toString("utf8");
			const diagnostics = Buffer.concat(stderr).toString("utf8");
			if (failure !== undefined) return reject(failure(diagnostics));
			if (code === 0) return resolve(output);
			if (/REMOTE HOST IDENTIFICATION HAS CHANGED/.test(diagnostics)) {
				return reject(
					new HostKeyChangedError(`The host key of ${target.host} changed; remove the old key to continue`),
				);
			}
			if (/Host key verification failed|No .* host key is known/.test(diagnostics)) {
				return reject(new HostKeyUnknownError(`The host key of ${target.host} is not trusted yet`));
			}
			reject(
				new SshError(`ssh ${target.host} failed with exit code ${code}: ${diagnostics.trim()}`, code, diagnostics),
			);
		});
		child.stdin.end(options.stdin ?? new Uint8Array(0));
	});
}

/** An `ssh` to `target` its caller stopped, with what it had said. */
function stopped(target: SshTarget, diagnostics: string): SshError {
	return new SshError(`ssh ${target.host} was stopped`, null, diagnostics);
}

/**
 * Connect once with `accept-new` against a temporary known-hosts file to capture the key the host presents, through
 * the same route (`~/.ssh/config`, jump hosts) as real connections. Returns its known-hosts lines and fingerprints.
 * Showing a fingerprint is not authentication: compare it with one obtained out of band before accepting it.
 */
export async function scanHostKey(target: SshTarget): Promise<{ lines: string[]; fingerprints: string[] }> {
	const directory = await mkdtemp(join(tmpdir(), "pi-env-hostkey-"));
	try {
		const scanned = join(directory, "known_hosts");
		// Authentication may fail without the key; the key is recorded before authentication.
		await runSsh(target, "exit 0", { args: sshArguments(target, false, scanned) }).catch((error: unknown) => {
			if (!(error instanceof SshError) && !(error instanceof HostKeyUnknownError)) throw error;
		});
		const lines = existsSync(scanned)
			? (await readFile(scanned, "utf8")).split("\n").filter((line) => line.trim() !== "")
			: [];
		if (lines.length === 0) throw new Error(`No host key received from ${target.host}`);
		const fingerprints = await new Promise<string[]>((resolve, reject) => {
			const child = spawn("ssh-keygen", ["-lf", scanned], { stdio: ["ignore", "pipe", "pipe"] });
			let output = "";
			child.stdout.on("data", (chunk: Buffer) => {
				output += chunk.toString("utf8");
			});
			child.on("error", reject);
			child.on("close", () => resolve(output.split("\n").filter((line) => line.trim() !== "")));
		});
		return { lines, fingerprints };
	} finally {
		await rm(directory, { recursive: true, force: true });
	}
}

/** A known-hosts line for `alias`: `alias type key [comment]`, no markers, patterns or hashed names. */
function parseHostKeyLine(alias: string, line: string): { type: string; key: string } {
	const [host, type, key] = line.trim().split(/\s+/);
	if (
		host !== alias ||
		type === undefined ||
		key === undefined ||
		!/^(ssh-[a-z0-9-]+|ecdsa-sha2-[a-z0-9-]+|sk-[a-z0-9@.-]+)$/.test(type) ||
		!/^[A-Za-z0-9+/]+={0,2}$/.test(key)
	) {
		throw new Error(`Not a host key line for ${alias}: ${JSON.stringify(line)}`);
	}
	return { type, key };
}

/** Known-hosts files being changed, so changes to one file happen one at a time. */
const knownHostsChanges = new Map<string, Promise<unknown>>();

/** Rewrite the known-hosts file one change at a time, atomically. */
async function changeKnownHosts(file: string, change: (lines: string[]) => string[]): Promise<void> {
	const previous = knownHostsChanges.get(file) ?? Promise.resolve();
	const next = previous
		.catch(() => {})
		.then(async () => {
			await mkdir(dirname(file), { recursive: true, mode: 0o700 });
			const existing = existsSync(file)
				? (await readFile(file, "utf8")).split("\n").filter((line) => line !== "")
				: [];
			const lines = change(existing);
			const temporary = `${file}.${randomBytes(6).toString("hex")}.tmp`;
			await writeFile(temporary, lines.length === 0 ? "" : `${lines.join("\n")}\n`, { mode: 0o600, flag: "wx" });
			await rename(temporary, file).catch(async (error: unknown) => {
				await rm(temporary, { force: true });
				throw error;
			});
		});
	knownHostsChanges.set(file, next);
	try {
		await next;
	} finally {
		if (knownHostsChanges.get(file) === next) knownHostsChanges.delete(file);
	}
}

/**
 * Trust host-key lines from `scanHostKey` by adding them to the target's known-hosts file. Only plain lines for the
 * target's alias are accepted. A key that differs from a trusted key of the same type is refused with
 * `HostKeyChangedError`; `forgetHostKey` must remove the old keys first.
 */
export async function acceptHostKey(target: SshTarget, lines: readonly string[]): Promise<void> {
	const alias = target.hostKeyAlias;
	const accepted = lines.map((line) => ({ line: line.trim(), ...parseHostKeyLine(alias, line) }));
	await changeKnownHosts(target.knownHostsFile, (existing) => {
		const trusted = new Map<string, string>();
		for (const line of existing) {
			const [host, type, key] = line.trim().split(/\s+/);
			if (host === alias && type !== undefined && key !== undefined) trusted.set(type, key);
		}
		const added: string[] = [];
		for (const { line, type, key } of accepted) {
			const known = trusted.get(type);
			if (known === key) continue;
			if (known !== undefined) {
				throw new HostKeyChangedError(`The ${type} host key of ${target.host} changed; forget the old key first`);
			}
			trusted.set(type, key);
			added.push(line);
		}
		return [...existing, ...added];
	});
}

/** Stop trusting every key stored for the target's alias, e.g. after the owner confirmed a changed host key. */
export async function forgetHostKey(target: SshTarget): Promise<void> {
	await changeKnownHosts(target.knownHostsFile, (existing) =>
		existing.filter((line) => line.trim().split(/\s+/)[0] !== target.hostKeyAlias),
	);
}

/** POSIX detection, run by the remote login shell; a Windows host answers through PowerShell instead. */
const POSIX_PROBE = `sh -c 'echo PI-ENV-PROBE; uname -s; uname -m; uname -o 2>/dev/null || echo -; printf "%s\\n" "$HOME" "\${TMPDIR:--}" "\${LD_PRELOAD:--}" "\${XDG_DATA_HOME:--}"'`;

function powershell(script: string): string {
	return `powershell -NoProfile -NonInteractive -EncodedCommand ${Buffer.from(script, "utf16le").toString("base64")}`;
}

const WINDOWS_PROBE = powershell(
	"'PI-ENV-PROBE'; 'Windows'; [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture.ToString(); '-'; $HOME; '-'; '-'; if ($env:LOCALAPPDATA) { $env:LOCALAPPDATA } else { '-' }",
);

function normalizeArch(machine: string): RemotePlatform["arch"] {
	const lower = machine.toLowerCase();
	if (lower === "x86_64" || lower === "amd64" || lower === "x64") return "x64";
	if (lower === "aarch64" || lower === "arm64") return "arm64";
	throw new Error(`Unsupported remote architecture: ${machine}`);
}

/** What a probe reports; `dataHome` is `XDG_DATA_HOME` (POSIX) or `LOCALAPPDATA` (Windows), `-` when unset. */
type Probe = {
	system: string;
	machine: string;
	os: string;
	home: string;
	tmpdir: string;
	preload: string;
	dataHome: string;
};

/** The probe's lines; the remote's answer is a trust boundary, checked by those who use each line. */
function parseProbe(target: SshTarget, output: string): Probe {
	// Login shells may print a banner first.
	const lines = output.split(/\r?\n/);
	const start = lines.indexOf("PI-ENV-PROBE");
	if (start === -1) throw new Error(`Unexpected answer from ${target.host}: ${output.trim()}`);
	const [system = "", machine = "", os = "", home = "", tmpdir = "-", preload = "-", dataHome = "-"] = lines.slice(
		start + 1,
	);
	return { system, machine, os, home, tmpdir, preload, dataHome };
}

/** Characters no remote path may have: control characters, which would break the probe's lines and shell commands. */
const CONTROL = /[\x00-\x1f\x7f]/;

/**
 * Characters cmd.exe interprets even in a quoted program path (it drops the quotes around one with special
 * characters), or that cannot be quoted: no daemon path on Windows may have them.
 */
const CMD_SPECIAL = /[&<>()@^|%!"\x00-\x1f\x7f]/;

/**
 * The probe's data folder, when it is an absolute path of the remote system without characters it refuses (`refused`):
 * the daemon goes below it, and a value it cannot use counts as unset.
 */
function dataHomeOf(probe: Probe, paths: typeof posix, refused: RegExp): { dataHome?: string } {
	const { dataHome } = probe;
	return dataHome !== "-" && paths.isAbsolute(dataHome) && !refused.test(dataHome) ? { dataHome } : {};
}

/** The probe's home: an absolute path of the remote system, which every path of pi-env there derives from. */
function homeOf(target: SshTarget, probe: Probe, paths: typeof posix): string {
	const { home } = probe;
	if (!paths.isAbsolute(home) || CONTROL.test(home)) {
		throw new Error(`${target.host} reported no usable home directory: ${JSON.stringify(home)}`);
	}
	return home;
}

/** Termux works only with its own `TMPDIR` and with `termux-exec`, which makes `#!/usr/bin/env` shebangs work. */
function termuxWarnings(probe: Probe): string[] {
	const warnings: string[] = [];
	if (probe.tmpdir === "-") warnings.push("TMPDIR is not set; Termux's sshd normally sets it to $PREFIX/tmp.");
	if (!probe.preload.includes("termux-exec")) {
		warnings.push("termux-exec is not loaded (LD_PRELOAD); scripts with #!/usr/bin/env shebangs will fail.");
	}
	warnings.push("Android may suspend Termux; run termux-wake-lock on the device to keep the connection alive.");
	return warnings;
}

/**
 * Which system the target runs: `uname` through the login shell, or PowerShell on Windows. `signal` stops it, its ssh
 * exited when it rejects.
 */
export async function detectPlatform(target: SshTarget, signal?: AbortSignal): Promise<RemotePlatform> {
	let probe: Probe;
	try {
		probe = parseProbe(target, await runSsh(target, POSIX_PROBE, { signal }));
	} catch (error) {
		// cmd.exe or PowerShell as the remote shell: no `sh`, or one that gets the probe's quotes wrong.
		if (error instanceof HostKeyUnknownError || error instanceof HostKeyChangedError) throw error;
		probe = parseProbe(target, await runSsh(target, WINDOWS_PROBE, { signal }));
	}
	// Git Bash as Windows' default SSH shell: ask PowerShell for Windows' own architecture and home spelling.
	if (/^(MINGW|MSYS|CYGWIN)/.test(probe.system))
		probe = parseProbe(target, await runSsh(target, WINDOWS_PROBE, { signal }));
	const arch = normalizeArch(probe.machine);
	const { system, os } = probe;
	if (system === "Windows") {
		const home = homeOf(target, probe, win32);
		// cmd.exe expands %OS%; PowerShell prints it as is.
		const shell = (await runSsh(target, "echo %OS%", { signal })).includes("Windows_NT") ? "cmd" : "powershell";
		return { platform: "windows", arch, home, ...dataHomeOf(probe, win32, CMD_SPECIAL), shell, warnings: [] };
	}
	if (system === "Darwin") return { platform: "darwin", arch, home: homeOf(target, probe, posix), warnings: [] };
	if (system === "Linux") {
		const android = os === "Android";
		return {
			platform: android ? "android" : "linux",
			arch,
			home: homeOf(target, probe, posix),
			...dataHomeOf(probe, posix, CONTROL),
			warnings: android ? termuxWarnings(probe) : [],
		};
	}
	throw new Error(`Unsupported remote system: ${system}`);
}

/** The daemon binary this package ships for a remote system. */
export function packagedDaemon(remote: Pick<RemotePlatform, "platform" | "arch">): string {
	const name = `pi-env-${remote.platform}-${remote.arch}`;
	return join(packageRoot, "bin", name, remote.platform === "windows" ? "pi-env.exe" : "pi-env");
}

/**
 * The daemon this package ships for the machine it runs on, e.g. for terminals of local sessions. A source checkout
 * ships none (`bin/` comes from CI): there the daemon cargo built last in `daemon/` (`npm run build:daemon`, or a release build).
 */
export function localDaemon(): string {
	const platform = process.platform === "win32" ? "windows" : process.platform;
	if (platform !== "linux" && platform !== "android" && platform !== "darwin" && platform !== "windows") {
		throw new Error(`No pi-env daemon for ${process.platform}`);
	}
	const packaged = packagedDaemon({ platform, arch: normalizeArch(process.arch) });
	if (existsSync(packaged)) return packaged;
	const binary = platform === "windows" ? "pi-env.exe" : "pi-env";
	const built = ["release", "debug"]
		.map((profile) => join(packageRoot, "daemon", "target", profile, binary))
		.filter((path) => existsSync(path))
		.sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs);
	return built[0] ?? packaged;
}

function quotePosix(text: string): string {
	return `'${text.replaceAll("'", "'\\''")}'`;
}

function quotePowerShell(text: string): string {
	return `'${text.replaceAll("'", "''")}'`;
}

/**
 * Where a daemon with this content lives on the remote machine: in its Tools folder (`remoteToolsDir`), named by its
 * SHA-256, so versions never collide.
 */
function daemonPath(remote: RemotePlatform, sha256: string): string {
	const name = `pi-env-${sha256.slice(0, 32)}`;
	return remote.platform === "windows"
		? win32.join(remoteToolsDir(remote), `${name}.exe`)
		: posix.join(remoteToolsDir(remote), name);
}

const POSIX_HASH = `hash() { if command -v sha256sum >/dev/null 2>&1; then sha256sum "$1" | cut -d' ' -f1; elif command -v shasum >/dev/null 2>&1; then shasum -a 256 "$1" | cut -d' ' -f1; elif command -v openssl >/dev/null 2>&1; then openssl dgst -sha256 "$1" | sed 's/.*= //'; else echo none; fi; }`;

/** Whether the remote file has this content: `present`, `missing`, or (POSIX without a hash tool) `nohash`. */
async function checkDaemon(
	target: SshTarget,
	remote: RemotePlatform,
	file: string,
	sha256: string,
	signal: AbortSignal | undefined,
): Promise<string> {
	if (remote.platform === "windows") {
		const check = powershell(
			`$f = ${quotePowerShell(file)}; if ((Test-Path -LiteralPath $f) -and ((Get-FileHash -Algorithm SHA256 -LiteralPath $f).Hash.ToLower() -eq '${sha256}')) { 'present' } else { 'missing' }`,
		);
		return (await runSsh(target, check, { signal })).trim().endsWith("present") ? "present" : "missing";
	}
	const check = `${POSIX_HASH}; f=${quotePosix(file)}; if [ -f "$f" ] && [ "$(hash "$f")" = ${sha256} ]; then echo present; elif [ "$(hash /dev/null)" = none ]; then echo nohash; else echo missing; fi`;
	return (await runSsh(target, `sh -c ${quotePosix(check)}`, { signal })).trim().split("\n").at(-1) ?? "missing";
}

/**
 * Make sure the daemon is on the remote machine, verified by its SHA-256 before it ever runs, and remove daemons of
 * other contents. The upload goes to a new temporary file and is renamed into place only once its hash matches.
 * Returns the remote path of the binary. `signal` stops it, its ssh exited when it rejects.
 */
export async function deployDaemon(
	target: SshTarget,
	remote: RemotePlatform,
	binary = packagedDaemon(remote),
	signal?: AbortSignal,
): Promise<string> {
	if (!existsSync(binary)) throw new Error(`No pi-env daemon for ${remote.platform}-${remote.arch} at ${binary}`);
	const bytes = await readFile(binary);
	const sha256 = createHash("sha256").update(bytes).digest("hex");
	const file = daemonPath(remote, sha256);
	const state = await checkDaemon(target, remote, file, sha256, signal);
	if (state === "present") return file;
	if (state === "nohash") throw new Error(`${target.host} has no sha256sum, shasum or openssl to verify pi-env`);
	if (remote.platform === "windows") {
		const upload = powershell(
			[
				"$ErrorActionPreference = 'Stop'",
				`$f = ${quotePowerShell(file)}`,
				"$d = Split-Path -Parent $f",
				"New-Item -ItemType Directory -Force -Path $d | Out-Null",
				"$t = Join-Path $d ('.pi-env-' + [guid]::NewGuid().ToString() + '.tmp')",
				// PowerShell reads redirected stdin itself, as text lines for `$input`, so the binary comes as base64 lines
				// up to an end marker: Windows' sshd may never pass on the end of stdin.
				"$text = New-Object System.Text.StringBuilder",
				"foreach ($line in $input) { if ($line -eq 'PI-ENV-END') { break }; [void]$text.Append($line) }",
				"$bytes = [Convert]::FromBase64String($text.ToString())",
				"$out = [IO.File]::Open($t, 'CreateNew', 'Write', 'None'); $out.Write($bytes, 0, $bytes.Length); $out.Close()",
				`if ((Get-FileHash -Algorithm SHA256 -LiteralPath $t).Hash.ToLower() -ne '${sha256}') { Remove-Item -LiteralPath $t; throw 'pi-env upload is corrupt' }`,
				// A running daemon or a virus scanner can hold the old file for a moment.
				"for ($i = 0; ; $i++) { try { Move-Item -Force -LiteralPath $t -Destination $f; break } catch { if ($i -ge 20) { throw }; Start-Sleep -Milliseconds 250 } }",
				// Older daemons; one that is running stays until it exits.
				"Get-ChildItem -LiteralPath $d -Filter 'pi-env-*.exe' | Where-Object { $_.FullName -ne $f } | ForEach-Object { Remove-Item -LiteralPath $_.FullName -ErrorAction SilentlyContinue }",
				"'deployed'",
			].join("; "),
		);
		const lines = bytes.toString("base64").replace(/.{1,76}/g, "$&\n");
		await runSsh(target, upload, {
			stdin: Buffer.from(`${lines}PI-ENV-END\n`),
			timeoutMs: UPLOAD_TIMEOUT_MS,
			signal,
		});
		return file;
	}
	const upload = [
		"set -e",
		POSIX_HASH,
		`f=${quotePosix(file)}`,
		'd=$(dirname "$f")',
		'mkdir -p "$d"',
		'chmod 700 "$d"',
		't=$(mktemp "$d/.pi-env.XXXXXX")',
		'cat > "$t"',
		`if [ "$(hash "$t")" != ${sha256} ]; then rm -f "$t"; echo "pi-env upload is corrupt" >&2; exit 1; fi`,
		'chmod 700 "$t"',
		'mv -f "$t" "$f"',
		// Older daemons; running ones keep their file open until they exit.
		'for old in "$d"/pi-env-*; do [ "$old" = "$f" ] || rm -f "$old"; done',
		"echo deployed",
	].join("\n");
	await runSsh(target, `sh -c ${quotePosix(upload)}`, { stdin: bytes, timeoutMs: UPLOAD_TIMEOUT_MS, signal });
	return file;
}

/**
 * Options for `sshConnection` and `connectSsh`: the target, plus the binary to deploy (default: the one this package
 * ships), a path or a function of the detected remote system answering one (an application carrying daemons of its
 * own picks the remote's after detection).
 */
export interface SshConnectOptions extends SshTarget {
	binary?: string | ((remote: RemotePlatform) => string);
	/**
	 * POSIX: start the daemon through the user's login shell (`$SHELL -l`), so commands see the environment of
	 * `~/.profile` and similar files. Off by default: `ssh` runs commands without a login shell.
	 */
	loginShell?: boolean;
	onLog?: ConnectionOptions["onLog"];
}

/**
 * The remote command that starts the daemon at `file`, before the `serve` arguments. Throws for a path cmd.exe cannot
 * take literally (`CMD_SPECIAL`): it would run something else.
 */
function launchCommand(remote: RemotePlatform, file: string, loginShell: boolean): string {
	if (remote.platform === "windows") {
		// PowerShell runs a quoted path only with the call operator; cmd.exe keeps one pair of quotes around a program.
		if (remote.shell === "powershell") return `& ${quotePowerShell(file)}`;
		if (CMD_SPECIAL.test(file)) {
			throw new Error(
				`cmd.exe cannot start pi-env at ${JSON.stringify(file)}: the path has characters it interprets`,
			);
		}
		return file.includes(" ") ? `"${file}"` : file;
	}
	// `$0` is the daemon, `"$@"` its arguments; `$SHELL` is the login shell's own name for itself.
	if (loginShell) return `exec "$SHELL" -lc 'exec "$0" "$@"' ${quotePosix(file)}`;
	return quotePosix(file);
}

/** Arguments a Windows shell takes unquoted: cmd.exe and PowerShell quote differently, so others are refused. */
const WINDOWS_ARGUMENT = /^[A-Za-z0-9._:/=@+-]+$/;

/**
 * Run the daemon at `file` (as `deployDaemon` answered) once with `args` over `ssh`, `stdin` on its standard input, as
 * the daemon starts for a connection (through the login shell with `loginShell`). Resolves with its stdout; rejects
 * like the deployment, with its stderr in an `SshError`. For one-shot commands such as `pi-env install`; on Windows the
 * arguments must be plain words (letters, digits and `._:/=@+-`).
 */
export async function runDaemon(
	target: SshConnectOptions,
	remote: RemotePlatform,
	file: string,
	args: readonly string[],
	options: { stdin?: string; timeoutMs?: number } = {},
): Promise<string> {
	if (remote.platform === "windows" && !args.every((arg) => WINDOWS_ARGUMENT.test(arg)))
		throw new SshError("Arguments must be plain words on Windows", null, "");
	const quoted = remote.platform === "windows" ? args : args.map(quotePosix);
	return runSsh(target, [launchCommand(remote, file, target.loginShell === true), ...quoted].join(" "), {
		...(options.stdin === undefined ? {} : { stdin: Buffer.from(options.stdin) }),
		timeoutMs: options.timeoutMs ?? SSH_TIMEOUT_MS,
	});
}

/** The daemon to deploy to `remote`: the options' path, the function's answer for it, or the packaged one. */
function binaryFor(options: SshConnectOptions, remote: RemotePlatform): string {
	const { binary } = options;
	if (binary === undefined) return packagedDaemon(remote);
	return typeof binary === "string" ? binary : binary(remote);
}

/** What an SSH connection learned about its remote system, and the daemon it verified last. */
type SshState = { remote?: RemotePlatform; verified?: string };

/** A `Connection` whose every start detects the remote system (once), verifies or deploys the daemon, then starts it. */
function sshConnectionFor(options: SshConnectOptions, state: SshState): Connection {
	return new Connection({
		// The connection's signal stops a detection or deployment under way when it closes.
		command: async (signal) => {
			if (state.remote === undefined) {
				const remote = await detectPlatform(options, signal);
				for (const warning of remote.warnings) options.onLog?.(`${warning}\n`);
				state.remote = remote;
			}
			// A deployment that just verified the binary counts for the first start.
			const file =
				state.verified ?? (await deployDaemon(options, state.remote, binaryFor(options, state.remote), signal));
			state.verified = undefined;
			return [
				options.ssh ?? "ssh",
				...sshArguments(options),
				launchCommand(state.remote, file, options.loginShell === true),
			];
		},
		...(options.onLog === undefined ? {} : { onLog: options.onLog }),
	});
}

/**
 * A `Connection` to the target that does nothing until its first request. Each start detects the remote system (the
 * first time), verifies the daemon and deploys it if it is missing or changed, then starts it over `ssh`. A failure
 * (no network, an untrusted or changed host key) fails the requests waiting for that start with code `spawn_error`
 * and the `ssh` diagnostics as message; the next request tries again. `remote()` is the detected system, once known.
 */
export function sshConnection(options: SshConnectOptions): {
	connection: Connection;
	remote(): RemotePlatform | undefined;
} {
	const state: SshState = {};
	return { connection: sshConnectionFor(options, state), remote: () => state.remote };
}

/**
 * Detect the remote system and deploy the daemon now, then return a `Connection` that starts it over `ssh`, like
 * `sshConnection`. Failures reject here: host keys must already be trusted (`scanHostKey`, `acceptHostKey`), otherwise
 * this rejects with `HostKeyUnknownError`.
 */
export async function connectSsh(
	options: SshConnectOptions,
): Promise<{ connection: Connection; remote: RemotePlatform }> {
	const remote = await detectPlatform(options);
	const verified = await deployDaemon(options, remote, binaryFor(options, remote));
	for (const warning of remote.warnings) options.onLog?.(`${warning}\n`);
	return { connection: sshConnectionFor(options, { remote, verified }), remote };
}
