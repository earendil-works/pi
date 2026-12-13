// Reading the environment of the login shell on the server's machine: the values of some variables as a terminal the
// person opens would have them (`shellValues`), and with them the startup files that made them (`readLoginShell`, what
// `env-watch.ts` watches). The shell runs as an interactive login shell (`$SHELL -l -i -c`), else as a login shell
// (`-l -c`), started with a minimal environment (`loginShellEnv`: what a terminal starts its shell with, so a variable
// exported where the server was started masks no startup file's), its input closed, killed after five seconds; its
// command writes the values asked for to private files (`runLoginShell`), never to its output. Only `readLoginShell` traces, and only zsh, which names the files it sources
// (`SOURCE_TRACE`: file names, never a command). bash is not traced: its trace (`-x`) prints every command expanded,
// values included, to a descriptor a startup file may send anywhere (its standard error, or a descriptor 3 it opens
// itself for `BASH_XTRACEFD`), so its known startup files are watched alone, and a file one of them sources is not
// followed. fish's files are known. The values asked for are read in memory, and nothing of them is logged, thrown or
// kept. nushell is not read. Windows has no login
// shell: the user's and the system's variables come from the registry (`reg query`), the user's first.

import { spawn } from "node:child_process";
import { mkdir, mkdtemp, readdir, readFile, rm, stat } from "node:fs/promises";
import { homedir, tmpdir, userInfo } from "node:os";
import { basename, isAbsolute, join } from "node:path";

/** What a program run printed: its exit code (`null`: killed), its output and its errors. */
export type ShellOutput = { readonly code: number | null; readonly stdout: Buffer; readonly stderr: Buffer };

/**
 * Runs program `file` with `args` in `cwd` with environment `env`, its input closed; rejects (with a fixed text) when it can't start, prints too much or runs too long, killed then.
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
	return (await runLoginShell(setup, UNTRACED, names)).values;
}

/** Reads `names` from the login shell `setup` describes (Windows: its registry), with the files to watch. */
export async function readLoginShell(names: ReadonlySet<string>, setup: ShellSetup): Promise<ShellRead> {
	if (setup.platform === "win32") return { kind: "registry", values: await readRegistry(names, setup) };
	const kind = shellKind(setup.shell);
	if (kind === "nu") return { kind: "skipped", shell: basename(setup.shell) };
	const { output, values } = await runLoginShell(setup, kind === "zsh" ? ZSH_TRACE : UNTRACED, names);
	const traced = kind === "zsh" ? zshSourced(output.stderr.toString("utf8")) : [];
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

/** How a read traces the files the shell sources: zsh's source trace (file names only), or not at all. */
type Trace =
	| { readonly kind: "zsh"; readonly args: readonly string[]; readonly env: Readonly<Record<string, string>> }
	| { readonly kind: "none" };

/** No trace: the shell's values only. */
const UNTRACED: Trace = { kind: "none" };

/**
 * zsh's trace: each file it sources, named on its standard error (paths only), made absolute against the folder the
 * shell is in as it sources it (`:a`; `PROMPT_SUBST` expands it in the trace prompt), so `cd ~/config; source ./keys`
 * names `~/config/keys`.
 */
const ZSH_TRACE: Trace = {
	kind: "zsh",
	args: ["-o", "SOURCE_TRACE", "-o", "PROMPT_SUBST"],
	// biome-ignore lint/suspicious/noTemplateCurlyInString: zsh expands it in each trace line, not JavaScript.
	env: { PS4: "+${${(%):-%x}:a}:%i> " },
};

/** A variable's name as the shell's command may hold it: nothing it would read as syntax. */
const VARIABLE_NAME = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** A folder's path as the shell's command may hold it, single-quoted: nothing it would read as syntax. */
const PLAIN_PATH = /^[A-Za-z0-9_./-]+$/;

/**
 * Runs the login shell `setup` describes, traced as `trace` says, as an interactive login shell, else as a login
 * shell, and answers the values of `names` that are set, with its output. The values never pass through the shell's
 * output, which a startup file may send to a log (`exec >…`): the command, run after every startup file, writes each
 * with `printenv` to a file of its own in a fresh folder only the server's user may enter (`mkdtemp`, 0700), its
 * redirections the command's own, then a last file saying it ran; the folder is removed after. Rejects with a fixed
 * text when neither run wrote that last file, or the folder's path is not plain.
 */
async function runLoginShell(
	setup: ShellSetup,
	trace: Trace,
	names: ReadonlySet<string>,
): Promise<{ readonly output: ShellOutput; readonly values: Map<string, string> }> {
	const asked = [...names].filter((name) => VARIABLE_NAME.test(name));
	const folder = await mkdtemp(join(tmpdir(), "p4-shell-env-"));
	try {
		if (!PLAIN_PATH.test(folder)) throw new Error("shell-env: the login shell could not be read");
		for (const [at, args] of [
			["interactive", ["-l", "-i", "-c"]],
			["login", ["-l", "-c"]],
		] as const) {
			const out = join(folder, at);
			await mkdir(out);
			const output = await shellOutput(setup, trace, [...args, returnCommand(asked, out)]);
			if (output !== undefined && (await ran(out))) return { output, values: await returned(asked, out) };
		}
		throw new Error("shell-env: the login shell could not be read");
	} finally {
		await rm(folder, { recursive: true, force: true });
	}
}

/**
 * The command that writes each of `names` (each plain, `VARIABLE_NAME`) to file `<out>/<index>` when it is set, as
 * `printenv` prints it, then `<out>/done`: one syntax that sh, bash, zsh and fish (3 and later, `||`) all read.
 */
export function returnCommand(names: readonly string[], out: string): string {
	const each = names.map((name, at) => `command printenv ${name} > '${out}/${at}' || rm -f '${out}/${at}'`);
	return [...each, `printf '' > '${out}/done'`].join("; ");
}

/** Whether the command wrote its last file in `out`: it ran, after every startup file. */
async function ran(out: string): Promise<boolean> {
	try {
		await stat(join(out, "done"));
		return true;
	} catch {
		return false;
	}
}

/** The values the command wrote in `out` for `names`: `printenv`'s line, its newline taken off; a name unset absent. */
async function returned(names: readonly string[], out: string): Promise<Map<string, string>> {
	const values = new Map<string, string>();
	for (const [at, name] of names.entries()) {
		let text: string;
		try {
			text = await readFile(join(out, String(at)), "utf8");
		} catch {
			continue;
		}
		values.set(name, text.endsWith("\n") ? text.slice(0, -1) : text);
	}
	return values;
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

/** The output of shell `setup.shell` run with `args`, traced as `trace` says; `undefined` when it failed or ran too long. */
async function shellOutput(setup: ShellSetup, trace: Trace, args: readonly string[]): Promise<ShellOutput | undefined> {
	try {
		return await setup.run(setup.shell, trace.kind === "none" ? args : [...trace.args, ...args], {
			env: trace.kind === "none" ? setup.env : { ...setup.env, ...trace.env },
			cwd: setup.home,
		});
	} catch {
		return undefined;
	}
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

/** How much a shell may print, output and errors each (zsh's source trace of a long startup is long). */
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
			stdio: ["ignore", "pipe", "pipe"],
			detached: posix,
			windowsHide: true,
		});
		const { stdout, stderr } = child;
		const out: Buffer[] = [];
		const err: Buffer[] = [];
		const sizes = { out: 0, err: 0 };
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
			for (const stream of [stdout, stderr]) stream.destroy();
			out.length = 0;
			err.length = 0;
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
		child.on("error", () => fail("shell-env: the login shell could not start"));
		child.on("close", (code) => {
			if (settled) return;
			settled = true;
			clearTimeout(timer);
			resolve({ code, stdout: Buffer.concat(out), stderr: Buffer.concat(err) });
		});
	});
