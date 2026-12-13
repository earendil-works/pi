// Reading the environment of the login shell on the server's machine: the values of some variables as a terminal the
// person opens would have them (`shellValues`), and with them the startup files that made them (`readLoginShell`, what
// `env-watch.ts` watches). The shell runs as an interactive login shell (`$SHELL -l -i -c`), else as a login shell
// (`-l -c`), started with a minimal environment (`loginShellEnv`: what a terminal starts its shell with, so a variable
// exported where the server was started masks no startup file's), its input closed, killed after five seconds; it
// prints a marker then `env -0`. Only `readLoginShell` traces: zsh names the files it sources (`SOURCE_TRACE`, paths
// only); bash from 4.1 traces every command with its file (`-x`, `BASH_SOURCE`) to a descriptor of its own
// (`BASH_XTRACEFD` 3, a pipe only this process reads), never to its standard error, which a startup file may send to a
// file (`exec 2>…`): the trace shows each command expanded, values included; an older bash (macOS's 3.2 has no
// `BASH_XTRACEFD`) is not traced, its known startup files watched alone; fish's files are known. Its output and the
// trace hold every secret of the person's environment: parsed in memory, only the variables asked for kept, and nothing
// of them is logged, thrown or kept. nushell is not read. Windows has no login shell: the user's and the system's
// variables come from the registry (`reg query`), the user's first.

import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { readdir } from "node:fs/promises";
import { homedir, userInfo } from "node:os";
import { basename, isAbsolute, join } from "node:path";
import type { Readable } from "node:stream";

/**
 * What a program run printed: its exit code (`null`: killed), its output, its errors, and what it wrote to descriptor
 * 3 (`trace`: bash's command trace, `BASH_XTRACEFD`).
 */
export type ShellOutput = {
	readonly code: number | null;
	readonly stdout: Buffer;
	readonly stderr: Buffer;
	readonly trace: Buffer;
};

/**
 * Runs program `file` with `args` in `cwd` with environment `env`, its input closed and descriptor 3 a pipe of its own;
 * rejects (with a fixed text) when it can't start, prints too much or runs too long, killed then.
 */
export type RunShell = (
	file: string,
	args: readonly string[],
	options: { readonly env: Readonly<Record<string, string | undefined>>; readonly cwd: string },
) => Promise<ShellOutput>;

/** The machine a read runs on: its platform, the person's shell, home and environment, and how a program runs. */
export type ShellSetup = {
	readonly platform: NodeJS.Platform;
	readonly shell: string;
	readonly home: string;
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly run: RunShell;
};

/**
 * What a read found: from a login shell, the variables asked for that are set and the startup files (`files`) and
 * folders of startup files (`folders`) to watch; from Windows' registry, the variables only; nothing from a shell that
 * is not read (`skipped`, nushell).
 */
export type ShellRead =
	| {
			readonly kind: "shell";
			readonly values: ReadonlyMap<string, string>;
			readonly files: readonly string[];
			readonly folders: readonly string[];
	  }
	| { readonly kind: "registry"; readonly values: ReadonlyMap<string, string> }
	| { readonly kind: "skipped"; readonly shell: string };

/**
 * The values of `names` set in the login shell `setup` describes now (Windows: its registry; none from a shell that is
 * not read), the shell untraced.
 */
export async function shellValues(names: ReadonlySet<string>, setup: ShellSetup): Promise<ReadonlyMap<string, string>> {
	if (setup.platform === "win32") return readRegistry(names, setup);
	const kind = shellKind(setup.shell);
	if (kind === "nu") return new Map();
	const read = await runLoginShell(setup, UNTRACED);
	return envValues(read.output.stdout, read.marker, names);
}

/** Reads `names` from the login shell `setup` describes (Windows: its registry), with the files to watch. */
export async function readLoginShell(names: ReadonlySet<string>, setup: ShellSetup): Promise<ShellRead> {
	if (setup.platform === "win32") return { kind: "registry", values: await readRegistry(names, setup) };
	const kind = shellKind(setup.shell);
	if (kind === "nu") return { kind: "skipped", shell: basename(setup.shell) };
	const trace = await traceOf(kind, setup);
	const { output, marker } = await runLoginShell(setup, trace);
	const values = envValues(output.stdout, marker, names);
	const traced =
		trace.kind === "zsh"
			? zshSourced(output.stderr.toString("utf8"))
			: trace.kind === "bash"
				? bashSourced(output.trace.toString("utf8"), setup.home)
				: [];
	const known = knownFiles(kind, setup);
	const snippets = (await Promise.all(known.folders.map(fishSnippets))).flat();
	return {
		kind: "shell",
		values,
		files: [...new Set([...traced, ...known.files, ...snippets])],
		folders: known.folders,
	};
}

/**
 * The snippets fish sources from folder `folder` (a `conf.d`): its `*.fish` entries, not those in a folder below it;
 * each watched as a file, a linked one's target too. None when it is missing.
 */
async function fishSnippets(folder: string): Promise<string[]> {
	try {
		return (await readdir(folder)).filter((name) => name.endsWith(".fish")).map((name) => join(folder, name));
	} catch {
		return [];
	}
}

/** How a read traces the files the shell sources: zsh's source trace, bash's command trace, or not at all. */
type Trace =
	| { readonly kind: "zsh" | "bash"; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> }
	| { readonly kind: "none" };

/** No trace: the shell's values only. */
const UNTRACED: Trace = { kind: "none" };

/** zsh's trace: each file it sources, named on its standard error (paths only). */
const ZSH_TRACE: Trace = { kind: "zsh", args: ["-o", "SOURCE_TRACE"], env: { PS4: "+%N:%i> " } };

/** bash's trace: every command with its file, to descriptor 3 (`BASH_XTRACEFD`), never its standard error. */
const BASH_TRACE: Trace = {
	kind: "bash",
	args: ["-x"],
	// biome-ignore lint/suspicious/noTemplateCurlyInString: bash expands it in each trace line, not JavaScript.
	env: { PS4: "+${BASH_SOURCE}:${LINENO}> ", BASH_XTRACEFD: "3" },
};

/** Prints a bash's version, major and minor (`5.2`). */
// biome-ignore lint/suspicious/noTemplateCurlyInString: bash expands it, not JavaScript.
const BASH_VERSION_COMMAND = 'printf %s "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}"';

/** How shell `kind` of `setup` is traced: zsh's; bash's from 4.1 (`BASH_XTRACEFD`), an older one not; others not. */
async function traceOf(kind: Exclude<ShellKind, "nu">, setup: ShellSetup): Promise<Trace> {
	if (kind === "zsh") return ZSH_TRACE;
	if (kind !== "bash") return UNTRACED;
	try {
		// Not a login shell, no startup file read: only the shell's own version.
		const { stdout } = await setup.run(setup.shell, ["-c", BASH_VERSION_COMMAND], {
			env: setup.env,
			cwd: setup.home,
		});
		const [major = 0, minor = 0] = stdout.toString("utf8").split(".").map(Number);
		return major > 4 || (major === 4 && minor >= 1) ? BASH_TRACE : UNTRACED;
	} catch {
		return UNTRACED;
	}
}

/**
 * Runs the login shell `setup` describes, traced as `trace` says, printing a marker then `env -0`: as an interactive
 * login shell, else as a login shell; rejects with a fixed text when neither printed the marker.
 */
async function runLoginShell(
	setup: ShellSetup,
	trace: Trace,
): Promise<{ readonly output: ShellOutput; readonly marker: string }> {
	const marker = `__pi_env_${randomUUID()}__`;
	const command = `printf '%s' '${marker}'; env -0`;
	const output =
		(await shellOutput(setup, trace, ["-l", "-i", "-c", command], marker)) ??
		(await shellOutput(setup, trace, ["-l", "-c", command], marker));
	if (output === undefined) throw new Error("shell-env: the login shell could not be read");
	return { output, marker };
}

/**
 * The machine the server runs on: the person's shell (`$SHELL`, else their account's, else `/bin/sh`), started with
 * `loginShellEnv` of the server's environment; Windows' registry read with all of it (`%VAR%` falls back to it).
 */
export function systemShellSetup(): ShellSetup {
	return {
		platform: process.platform,
		shell: process.env.SHELL || accountShell() || "/bin/sh",
		home: homedir(),
		env: process.platform === "win32" ? process.env : loginShellEnv(process.env),
		run: runShell,
	};
}

/**
 * The variables a login shell starts with, as a terminal starts it: those of `env` that are set, nothing else; with
 * the two that say where the shell's own startup files are (`ZDOTDIR`, zsh's; `XDG_CONFIG_HOME`, fish's), which a
 * terminal inherits from the session and the files to watch follow.
 */
const LOGIN_SHELL_VARIABLES = [
	"HOME",
	"USER",
	"LOGNAME",
	"SHELL",
	"PATH",
	"TERM",
	"LANG",
	"TMPDIR",
	"ZDOTDIR",
	"XDG_CONFIG_HOME",
] as const;

/**
 * The environment a login shell is started with: `LOGIN_SHELL_VARIABLES` of `env`, those set. Every other variable of
 * the server's own environment is left out: one exported where the server started would otherwise reach the startup
 * files (`${KEY:-…}` keeps it) and stay when its export is removed from them.
 */
export function loginShellEnv(env: Readonly<Record<string, string | undefined>>): Record<string, string> {
	const picked: Record<string, string> = {};
	for (const name of LOGIN_SHELL_VARIABLES) {
		const value = env[name];
		if (value !== undefined) picked[name] = value;
	}
	return picked;
}

/** The shell of the server's OS account, if it has one. */
function accountShell(): string | undefined {
	try {
		return userInfo().shell ?? undefined;
	} catch {
		return undefined;
	}
}

/** The shells told apart: those whose files are traced or known, nushell (not read), and the rest (`sh`, `ksh`). */
type ShellKind = "zsh" | "bash" | "fish" | "nu" | "other";

/** The kind of shell `shell` (a path) is, by its file's name. */
function shellKind(shell: string): ShellKind {
	const name = basename(shell);
	if (name === "zsh" || name === "bash" || name === "fish" || name === "nu") return name;
	return name === "nushell" ? "nu" : "other";
}

/**
 * The output of shell `setup.shell` run with `args`, traced as `trace` says, when it printed `marker`; `undefined` when
 * it failed or ran too long.
 */
async function shellOutput(
	setup: ShellSetup,
	trace: Trace,
	args: readonly string[],
	marker: string,
): Promise<ShellOutput | undefined> {
	try {
		const output = await setup.run(setup.shell, trace.kind === "none" ? args : [...trace.args, ...args], {
			env: trace.kind === "none" ? setup.env : { ...setup.env, ...trace.env },
			cwd: setup.home,
		});
		return output.stdout.includes(marker) ? output : undefined;
	} catch {
		return undefined;
	}
}

/** The values of `names` in `env -0`'s output after `marker` (what the startup files printed before it is skipped). */
export function envValues(stdout: Buffer, marker: string, names: ReadonlySet<string>): Map<string, string> {
	const values = new Map<string, string>();
	const start = stdout.indexOf(marker);
	if (start < 0) return values;
	for (const entry of stdout
		.subarray(start + Buffer.byteLength(marker))
		.toString("utf8")
		.split("\0")) {
		const at = entry.indexOf("=");
		if (at <= 0) continue;
		const name = entry.slice(0, at);
		if (names.has(name)) values.set(name, entry.slice(at + 1));
	}
	return values;
}

/**
 * The files zsh's `SOURCE_TRACE` named in `stderr` (`+<file>:<line>> <sourcetrace>`), in order, those that are no file
 * left out (`isDotfile`).
 */
export function zshSourced(stderr: string): string[] {
	const files: string[] = [];
	for (const line of stderr.split("\n")) {
		const found = /^\+(.+):\d+> <sourcetrace>$/.exec(line);
		if (found?.[1] !== undefined && isAbsolute(found[1]) && isDotfile(found[1])) files.push(found[1]);
	}
	return [...new Set(files)];
}

/**
 * Whether a traced path can be a startup file: one under `/proc` or `/dev` is a process's pipe (`source <(…)` traces
 * `/proc/self/fd/13` in zsh on Linux, `/dev/fd/63` in bash, `/dev/fd/N` on macOS), and `/proc/self` there names the
 * server's own descriptors: watching and reading one would read the server's own pipe, which never ends.
 */
function isDotfile(path: string): boolean {
	return !/^\/(proc|dev)(\/|$)/.test(path);
}

/**
 * The files bash's trace named in `stderr` (`+<BASH_SOURCE>:<line>> <command>`, one `+` per nesting level), each once,
 * in order; a relative one is the home's (where the shell ran), those that are no file left out (`isDotfile`). Each
 * line's command, which holds expanded values, is never read.
 */
export function bashSourced(stderr: string, home: string): string[] {
	const files: string[] = [];
	for (const line of stderr.split("\n")) {
		const found = /^\++([^\n]*?):\d+> /.exec(line);
		const file = found?.[1];
		if (file === undefined || file === "") continue;
		const path = isAbsolute(file) ? file : join(home, file);
		if (isDotfile(path)) files.push(path);
	}
	return [...new Set(files)];
}

/**
 * The startup files and folders of shell kind `kind` that are watched whether or not this read sourced them (one made
 * later counts too): zsh's and bash's own, fish's (it has no trace), `sh`'s profile. Linux's `/etc/environment` and
 * `environment.d` are not: PAM and systemd read them at login, a login shell doesn't, so a change there changes no
 * read.
 */
function knownFiles(
	kind: Exclude<ShellKind, "nu">,
	setup: ShellSetup,
): { readonly files: readonly string[]; readonly folders: readonly string[] } {
	const config = setup.env.XDG_CONFIG_HOME || join(setup.home, ".config");
	const files: string[] = [];
	const folders: string[] = [];
	switch (kind) {
		case "zsh": {
			const zdot = setup.env.ZDOTDIR || setup.home;
			files.push(
				...[".zshenv", ".zprofile", ".zshrc", ".zlogin"].map((name) => join(zdot, name)),
				...["zshenv", "zprofile", "zshrc", "zlogin"].map((name) => join("/etc", name)),
			);
			break;
		}
		case "bash":
			files.push(
				...[".bash_profile", ".bash_login", ".profile", ".bashrc"].map((name) => join(setup.home, name)),
				"/etc/profile",
				"/etc/bashrc",
			);
			break;
		case "fish":
			files.push(
				join(config, "fish", "config.fish"),
				join(config, "fish", "fish_variables"),
				"/etc/fish/config.fish",
			);
			folders.push(join(config, "fish", "conf.d"), "/etc/fish/conf.d");
			break;
		case "other":
			files.push(join(setup.home, ".profile"), "/etc/profile");
			break;
	}
	return { files, folders };
}

/** The registry keys of Windows' environment: the user's, then the system's. */
const REGISTRY_KEYS = [
	"HKCU\\Environment",
	"HKLM\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment",
] as const;

/**
 * The values of `names` in Windows' registry, the user's over the system's, `%VAR%` expanded where the type says.
 * Rejects (a fixed text) when a key could not be read, unless `reg` said it is not there: a user's value that failed to
 * read is no absent one, and taking the system's instead would hand its logins another key.
 */
async function readRegistry(names: ReadonlySet<string>, setup: ShellSetup): Promise<Map<string, string>> {
	const [user, system] = await Promise.all(
		REGISTRY_KEYS.map(async (key) => {
			let output: ShellOutput;
			try {
				output = await setup.run("reg", ["query", key], { env: setup.env, cwd: setup.home });
			} catch {
				throw new Error("shell-env: the registry could not be read");
			}
			if (output.code === 0) return parseRegistry(output.stdout.toString("utf8"));
			// A key that is not there (none for the user yet) holds no variable. reg says so in English only: on
			// another language's Windows such a key fails the read, as any other failure does.
			if (/unable to find/i.test(output.stderr.toString("utf8"))) return new Map<string, RegistryValue>();
			throw new Error("shell-env: the registry could not be read");
		}),
	);
	return registryValues(names, user!, system!, setup.env);
}

/** One registry value: its type (`REG_SZ`, `REG_EXPAND_SZ`) and its text. */
export type RegistryValue = { readonly type: string; readonly value: string };

/** `reg query`'s values (`    <name>    <type>    <value>`) by name, upper-cased (Windows' names ignore case). */
export function parseRegistry(stdout: string): Map<string, RegistryValue & { readonly name: string }> {
	const values = new Map<string, RegistryValue & { readonly name: string }>();
	for (const line of stdout.split(/\r?\n/)) {
		const found = /^ {4}(.+?) {4}(REG_[A-Z_]+)(?: {4}(.*))?$/.exec(line);
		if (found?.[1] === undefined || found[2] === undefined) continue;
		values.set(found[1].toUpperCase(), { name: found[1], type: found[2], value: found[3] ?? "" });
	}
	return values;
}

/**
 * The values of `names` from the user's registry values over the system's, each `REG_EXPAND_SZ` with its `%VAR%`
 * expanded from those values, then the server's environment (an unknown one left as written).
 */
export function registryValues(
	names: ReadonlySet<string>,
	user: ReadonlyMap<string, RegistryValue>,
	system: ReadonlyMap<string, RegistryValue>,
	env: Readonly<Record<string, string | undefined>>,
): Map<string, string> {
	const lookup = (name: string): string | undefined => {
		const upper = name.toUpperCase();
		const found = user.get(upper) ?? system.get(upper);
		if (found !== undefined) return found.value;
		const key = Object.keys(env).find((other) => other.toUpperCase() === upper);
		return key === undefined ? undefined : env[key];
	};
	const values = new Map<string, string>();
	for (const name of names) {
		const found = user.get(name.toUpperCase()) ?? system.get(name.toUpperCase());
		if (found === undefined) continue;
		const value =
			found.type === "REG_EXPAND_SZ"
				? found.value.replace(/%([^%]+)%/g, (whole, inner: string) => lookup(inner) ?? whole)
				: found.value;
		values.set(name, value);
	}
	return values;
}

/** How long a shell may run. */
const READ_TIMEOUT_MS = 5_000;

/** How much a shell may print, output, errors and trace each (bash's trace of a long startup is long). */
const MAX_OUTPUT_BYTES = 16 * 1024 * 1024;

/**
 * Runs a program as `RunShell` says: in a process group of its own on POSIX, so the timeout kills what its startup
 * files started too.
 */
export const runShell: RunShell = (file, args, { env, cwd }) =>
	new Promise((resolve, reject) => {
		const posix = process.platform !== "win32";
		const child = spawn(file, args, {
			env,
			cwd,
			stdio: ["ignore", "pipe", "pipe", "pipe"],
			detached: posix,
			windowsHide: true,
		});
		// Output, errors and descriptor 3 (bash's trace, `BASH_XTRACEFD`): readable pipes, as `stdio` asks.
		const [, stdout, stderr, fd3] = child.stdio as unknown as [null, Readable, Readable, Readable];
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		const trace: Buffer[] = [];
		const sizes = { out: 0, err: 0, trace: 0 };
		const kill = () => {
			try {
				if (posix && child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
				else child.kill("SIGKILL");
			} catch {
				// Gone already.
			}
		};
		let settled = false;
		// Once: a descendant in another process group (the kill misses it) may hold the pipes open and go on printing,
		// so each is destroyed (its writer then gets EPIPE) and what was read dropped.
		const fail = (text: string) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			kill();
			for (const stream of [stdout, stderr, fd3]) stream.destroy();
			out.length = 0;
			err.length = 0;
			trace.length = 0;
			reject(new Error(text));
		};
		const timer = setTimeout(() => fail("shell-env: the login shell took too long"), READ_TIMEOUT_MS);
		stdout.on("data", (chunk: Buffer) => {
			sizes.out += chunk.length;
			if (sizes.out > MAX_OUTPUT_BYTES) fail("shell-env: the login shell printed too much");
			else out.push(chunk);
		});
		stderr.on("data", (chunk: Buffer) => {
			sizes.err += chunk.length;
			if (sizes.err > MAX_OUTPUT_BYTES) fail("shell-env: the login shell printed too much");
			else err.push(chunk);
		});
		fd3.on("data", (chunk: Buffer) => {
			sizes.trace += chunk.length;
			if (sizes.trace > MAX_OUTPUT_BYTES) fail("shell-env: the login shell printed too much");
			else trace.push(chunk);
		});
		child.on("error", () => fail("shell-env: the login shell could not start"));
		child.on("close", (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err), trace: Buffer.concat(trace) });
		});
	});
