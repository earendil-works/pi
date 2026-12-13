// Reading the login shell's environment (`login-shell-env.ts`): each shell run as it must be (zsh with its source
// trace, bash from 4.1 with its command trace on descriptor 3 (`BASH_XTRACEFD`), never on its errors, an older bash
// untraced, an interactive login shell first, a login shell when that fails; the server's started with a minimal
// environment, so its own exports mask no startup file), values alone read untraced, only the variables asked for kept
// and what the startup files print before the marker skipped; the files to watch from zsh's and bash's traces (never a
// traced command, which holds expanded values; never a pipe under `/proc` or `/dev`, which `source <(…)` traces) and
// each shell's own and fish's files and folders (each `*.fish` snippet of `conf.d` a file), never Linux's session
// environment; nushell not run; Windows' registry, the user's over the system's, with `%VAR%` expanded, a user key that
// failed to read failing the read; and a real `/bin/sh` reading a startup file, killed when it runs too long, dropped
// whole (a descendant holding its output stops printing); a real zsh and bash reading a value from `source <(…)`,
// watching no pipe; a real bash startup file sending its errors to a file, which gets no expanded value.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { eventually } from "../../../test/until.ts";
import {
	bashSourced,
	loginShellEnv,
	parseRegistry,
	type RunShell,
	readLoginShell,
	registryValues,
	runShell,
	type ShellOutput,
	type ShellSetup,
	shellValues,
	systemShellSetup,
	zshSourced,
} from "../login-shell-env.ts";

/** One run the stand-in shell saw: its program, arguments, trace prompt and trace descriptor (`BASH_XTRACEFD`). */
type Run = {
	readonly file: string;
	readonly args: readonly string[];
	readonly ps4: string | undefined;
	readonly xtraceFd: string | undefined;
};

/** The command a bash's version is asked with: no login shell, no startup file. */
// biome-ignore lint/suspicious/noTemplateCurlyInString: bash expands it, not JavaScript.
const VERSION_COMMAND = 'printf %s "${BASH_VERSINFO[0]}.${BASH_VERSINFO[1]}"';

/** The marker a run's command prints (`printf '%s' '<marker>'; env -0`). */
function markerOf(args: readonly string[]): string {
	const found = /'(__pi_env_[^']+__)'/.exec(args.at(-1) ?? "");
	assert.ok(found?.[1] !== undefined, "the command prints a marker");
	return found[1];
}

/**
 * A stand-in shell: records each run and answers what `answer` makes of it; a bash's version asked (not recorded) is
 * `version`.
 */
function standIn(
	answer: (run: Run, marker: string) => ShellOutput | Error,
	version = "5.2",
): { run: RunShell; runs: Run[] } {
	const runs: Run[] = [];
	return {
		runs,
		run: async (file, args, { env }) => {
			if (args.at(-1) === VERSION_COMMAND) return printed("", {}, "", version);
			const run = { file, args, ps4: env.PS4, xtraceFd: env.BASH_XTRACEFD };
			runs.push(run);
			const out = answer(run, markerOf(args));
			if (out instanceof Error) throw out;
			return out;
		},
	};
}

/** What a shell prints: `noise`, the marker, then `env -0` of `variables`; `stderr` and descriptor 3's `trace`. */
function printed(
	marker: string,
	variables: Record<string, string>,
	stderr = "",
	noise = "Welcome!\n",
	trace = "",
): ShellOutput {
	const env = Object.entries(variables)
		.map(([name, value]) => `${name}=${value}\0`)
		.join("");
	return {
		code: 0,
		stdout: Buffer.from(`${noise}${marker}${env}`),
		stderr: Buffer.from(stderr),
		trace: Buffer.from(trace),
	};
}

/** A macOS machine with shell `shell` and home `/Users/ann`, its programs `run`. */
function mac(shell: string, run: RunShell, platform: NodeJS.Platform = "darwin"): ShellSetup {
	return { platform, shell, home: "/Users/ann", env: { PATH: "/usr/bin" }, run };
}

const ASKED = new Set(["OPENAI_API_KEY", "ANTHROPIC_API_KEY"]);

describe("a login shell's read", () => {
	it("runs zsh as an interactive login shell tracing what it sources, keeping only the variables asked", async () => {
		const shell = standIn((_run, marker) =>
			printed(
				marker,
				{ OPENAI_API_KEY: "sk-one", UNASKED: "secret-other", PATH: "/bin" },
				"+/Users/ann/.zshenv:1> <sourcetrace>\n+/Users/ann/.config/secrets.zsh:1> <sourcetrace>\nsome error\n",
			),
		);
		const read = await readLoginShell(ASKED, mac("/bin/zsh", shell.run));
		assert.deepEqual(shell.runs[0]?.args.slice(0, 5), ["-o", "SOURCE_TRACE", "-l", "-i", "-c"]);
		assert.equal(shell.runs[0]?.ps4, "+%N:%i> ", "the trace prompt names each file");
		assert.ok(read.kind === "shell");
		assert.deepEqual([...read.values], [["OPENAI_API_KEY", "sk-one"]], "the variable asked and set, nothing else");
		assert.ok(read.files.includes("/Users/ann/.config/secrets.zsh"), "a file the trace named");
		assert.ok(read.files.includes("/Users/ann/.zshrc"), "zsh's own file, sourced or not");
		assert.equal(JSON.stringify([...read.files, ...read.folders]).includes("secret-other"), false);
	});

	it("runs a login shell when the interactive one fails, and fails with a fixed text when both do", async () => {
		const fallback = standIn((run, marker) =>
			run.args.includes("-i") ? new Error("timed out") : printed(marker, { ANTHROPIC_API_KEY: "sk-ant" }),
		);
		const read = await readLoginShell(ASKED, mac("/bin/zsh", fallback.run));
		assert.deepEqual(
			fallback.runs.map(({ args }) => args.includes("-i")),
			[true, false],
			"interactive, then not",
		);
		assert.ok(read.kind === "shell" && read.values.get("ANTHROPIC_API_KEY") === "sk-ant");
		const broken = standIn(() => ({
			code: 1,
			stdout: Buffer.from("OPENAI_API_KEY=sk-leak"),
			stderr: Buffer.from(""),
			trace: Buffer.from(""),
		}));
		await assert.rejects(readLoginShell(ASKED, mac("/bin/zsh", broken.run)), (error: Error) => {
			assert.equal(error.message, "shell-env: the login shell could not be read");
			return true;
		});
	});

	it("runs bash from 4.1 with its command trace on descriptor 3, never its errors, keeping the files it names", async () => {
		const shell = standIn((_run, marker) =>
			printed(
				marker,
				{},
				"+/Users/ann/.not-a-trace:1> on its errors\n",
				"",
				"+/Users/ann/.bash_profile:2> source .keys\n++.keys:1> export OPENAI_API_KEY=sk-traced-secret\n+:1> env -0\n",
			),
		);
		const read = await readLoginShell(ASKED, mac("/opt/homebrew/bin/bash", shell.run));
		assert.equal(shell.runs[0]?.args[0], "-x");
		assert.equal(shell.runs[0]?.xtraceFd, "3", "a startup file's `exec 2>file` never gets the trace");
		assert.ok(read.kind === "shell" && !read.files.includes("/Users/ann/.not-a-trace"), "its errors are no trace");
		// biome-ignore lint/suspicious/noTemplateCurlyInString: the trace prompt bash expands, not JavaScript.
		assert.equal(shell.runs[0]?.ps4, "+${BASH_SOURCE}:${LINENO}> ");
		assert.ok(read.kind === "shell");
		assert.ok(read.files.includes("/Users/ann/.bash_profile") && read.files.includes("/Users/ann/.keys"));
		assert.equal(JSON.stringify(read).includes("sk-traced-secret"), false, "a traced command is never kept");
	});

	it("runs a bash older than 4.1 untraced (no BASH_XTRACEFD: its trace would go to its errors), its own files only", async () => {
		const shell = standIn((_run, marker) => printed(marker, { OPENAI_API_KEY: "sk-one" }), "3.2");
		const read = await readLoginShell(ASKED, mac("/bin/bash", shell.run));
		assert.deepEqual(shell.runs[0]?.args.slice(0, 3), ["-l", "-i", "-c"], "no -x");
		assert.equal(shell.runs[0]?.ps4, undefined);
		assert.ok(read.kind === "shell" && read.values.get("OPENAI_API_KEY") === "sk-one");
		assert.ok(read.files.includes("/Users/ann/.bash_profile") && read.files.includes("/Users/ann/.bashrc"));
	});

	it("reads values alone untraced, whatever the shell: no source trace, no command trace", async () => {
		for (const path of ["/bin/zsh", "/opt/homebrew/bin/bash"]) {
			const shell = standIn((_run, marker) => printed(marker, { OPENAI_API_KEY: "sk-one", OTHER: "x" }));
			const values = await shellValues(ASKED, mac(path, shell.run));
			assert.deepEqual([...values], [["OPENAI_API_KEY", "sk-one"]]);
			assert.deepEqual(shell.runs[0]?.args.slice(0, 3), ["-l", "-i", "-c"], `${path}: no trace option`);
			assert.equal(shell.runs[0]?.ps4, undefined);
		}
	});

	it("watches fish's files, which it doesn't trace, never Linux's session environment: a login shell doesn't read it", async () => {
		const shell = standIn((_run, marker) => printed(marker, {}));
		const read = await readLoginShell(ASKED, mac("/usr/bin/fish", shell.run, "linux"));
		assert.deepEqual(shell.runs[0]?.args.slice(0, 3), ["-l", "-i", "-c"]);
		assert.ok(read.kind === "shell");
		assert.ok(read.files.includes("/Users/ann/.config/fish/config.fish"));
		assert.ok(read.files.includes("/Users/ann/.config/fish/fish_variables"));
		assert.ok(read.folders.includes("/Users/ann/.config/fish/conf.d"));
		assert.equal(read.files.includes("/etc/environment"), false, "PAM's file, read at login only");
		assert.equal(read.folders.includes("/Users/ann/.config/environment.d"), false, "systemd's, read at login only");
	});

	it("doesn't run nushell", async () => {
		const shell = standIn((_run, marker) => printed(marker, {}));
		assert.deepEqual(await readLoginShell(ASKED, mac("/opt/homebrew/bin/nu", shell.run)), {
			kind: "skipped",
			shell: "nu",
		});
		assert.equal(shell.runs.length, 0);
	});
});

describe("the shell's environment", () => {
	it("is HOME, USER, LOGNAME, SHELL, PATH, TERM, LANG, TMPDIR, ZDOTDIR and XDG_CONFIG_HOME, those set, nothing else", () => {
		assert.deepEqual(
			loginShellEnv({
				HOME: "/Users/ann",
				USER: "ann",
				SHELL: "/bin/zsh",
				PATH: "/usr/bin",
				LANG: "de_DE.UTF-8",
				TMPDIR: "/tmp/ann",
				OPENAI_API_KEY: "sk-server",
				ZDOTDIR: "/Users/ann/.zsh",
				TERM: undefined,
			}),
			{
				HOME: "/Users/ann",
				USER: "ann",
				SHELL: "/bin/zsh",
				PATH: "/usr/bin",
				LANG: "de_DE.UTF-8",
				TMPDIR: "/tmp/ann",
				ZDOTDIR: "/Users/ann/.zsh",
			},
		);
	});

	it("says where zsh's and fish's startup files are: ZDOTDIR's and XDG_CONFIG_HOME's files are watched", async () => {
		const env = loginShellEnv({ HOME: "/Users/ann", ZDOTDIR: "/Users/ann/.zsh", XDG_CONFIG_HOME: "/Users/ann/cfg" });
		const zshShell = standIn((_run, marker) => printed(marker, {}));
		const zsh = await readLoginShell(ASKED, { ...mac("/bin/zsh", zshShell.run), env });
		assert.ok(zsh.kind === "shell" && zsh.files.includes("/Users/ann/.zsh/.zshrc"), "zsh's from ZDOTDIR");
		const fishShell = standIn((_run, marker) => printed(marker, {}));
		const fish = await readLoginShell(ASKED, { ...mac("/usr/bin/fish", fishShell.run), env });
		assert.ok(fish.kind === "shell" && fish.files.includes("/Users/ann/cfg/fish/config.fish"), "fish's from it");
	});
});

describe("the traces", () => {
	it("reads zsh's sourced files once each, absolute only", () => {
		assert.deepEqual(
			zshSourced("+/a/.zshenv:1> <sourcetrace>\n+/a/b:c.zsh:1> <sourcetrace>\n+/a/.zshenv:1> <sourcetrace>\nx\n"),
			["/a/.zshenv", "/a/b:c.zsh"],
		);
	});

	it("leaves out a traced pipe under /proc or /dev: `source <(…)` names one, the server's own descriptor in /proc/self", () => {
		assert.deepEqual(
			zshSourced(
				"+/a/.zshrc:1> <sourcetrace>\n+/proc/self/fd/13:1> <sourcetrace>\n+/dev/fd/12:1> <sourcetrace>\n+/devices/rc:1> <sourcetrace>\n",
			),
			["/a/.zshrc", "/devices/rc"],
		);
		assert.deepEqual(bashSourced("+/h/.bashrc:2> source /dev/fd/63\n++/dev/fd/63:1> x=1\n", "/h"), ["/h/.bashrc"]);
	});

	it("reads bash's files at any nesting, a relative one the home's", () => {
		assert.deepEqual(bashSourced("+/etc/profile:3> x=1\n+++rc:2> y\n+:1> env -0\nno trace\n", "/h"), [
			"/etc/profile",
			"/h/rc",
		]);
	});
});

describe("Windows' registry", () => {
	const USER = [
		"",
		"HKEY_CURRENT_USER\\Environment",
		"    OPENAI_API_KEY    REG_SZ    sk-user",
		"    Path    REG_EXPAND_SZ    %USERPROFILE%\\bin",
		"    KEY_HOME    REG_EXPAND_SZ    %USERPROFILE%\\keys;%UNKNOWN%",
		"    EMPTY    REG_SZ    ",
		"",
	].join("\r\n");
	const SYSTEM = [
		"",
		"HKEY_LOCAL_MACHINE\\SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment",
		"    OPENAI_API_KEY    REG_SZ    sk-system",
		"    ANTHROPIC_API_KEY    REG_SZ    sk-ant-system",
		"",
	].join("\r\n");

	it("parses reg query's values by name, an empty one too", () => {
		const values = parseRegistry(USER);
		assert.deepEqual(values.get("OPENAI_API_KEY"), { name: "OPENAI_API_KEY", type: "REG_SZ", value: "sk-user" });
		assert.equal(values.get("EMPTY")?.value, "");
		assert.equal(values.get("PATH")?.type, "REG_EXPAND_SZ", "names ignore case");
	});

	it("takes the user's over the system's, expanding %VAR% where the type says, names in any case", () => {
		assert.deepEqual(
			[
				...registryValues(
					new Set(["OPENAI_API_KEY", "anthropic_api_key", "KEY_HOME"]),
					parseRegistry(USER),
					parseRegistry(SYSTEM),
					{ USERPROFILE: "C:\\Users\\ann" },
				),
			],
			[
				["OPENAI_API_KEY", "sk-user"],
				["anthropic_api_key", "sk-ant-system"],
				["KEY_HOME", "C:\\Users\\ann\\keys;%UNKNOWN%"],
			],
		);
	});

	it("fails a read whose user key could not be read: the system's value never stands in for it", async () => {
		const failures: readonly [string, (args: readonly string[]) => Promise<ShellOutput>][] = [
			[
				"timed out",
				async () => {
					throw new Error("shell-env: the login shell took too long");
				},
			],
			[
				"access denied",
				async () => ({
					code: 1,
					stdout: Buffer.from(""),
					stderr: Buffer.from("ERROR: Access is denied."),
					trace: Buffer.from(""),
				}),
			],
		];
		for (const [what, failing] of failures) {
			const run: RunShell = async (_file, args) =>
				args[1]?.startsWith("HKCU")
					? failing(args)
					: { code: 0, stdout: Buffer.from(SYSTEM), stderr: Buffer.from(""), trace: Buffer.from("") };
			await assert.rejects(
				readLoginShell(ASKED, { ...mac("C:\\Windows\\cmd.exe", run), platform: "win32" }),
				{ message: "shell-env: the registry could not be read" },
				what,
			);
		}
	});

	it("takes the system's values when reg says the user has no environment key", async () => {
		const run: RunShell = async (_file, args) =>
			args[1]?.startsWith("HKCU")
				? {
						code: 1,
						stdout: Buffer.from(""),
						stderr: Buffer.from("ERROR: The system was unable to find the specified registry key or value."),
						trace: Buffer.from(""),
					}
				: { code: 0, stdout: Buffer.from(SYSTEM), stderr: Buffer.from(""), trace: Buffer.from("") };
		const read = await readLoginShell(ASKED, { ...mac("C:\\Windows\\cmd.exe", run), platform: "win32" });
		assert.ok(read.kind === "registry");
		assert.equal(read.values.get("OPENAI_API_KEY"), "sk-system");
	});

	it("reads both keys through reg, and no shell", async () => {
		const runs: string[][] = [];
		const run: RunShell = async (file, args) => {
			runs.push([file, ...args]);
			return {
				code: 0,
				stdout: Buffer.from(args[1]?.startsWith("HKCU") ? USER : SYSTEM),
				stderr: Buffer.from(""),
				trace: Buffer.from(""),
			};
		};
		const read = await readLoginShell(ASKED, { ...mac("C:\\Windows\\cmd.exe", run), platform: "win32" });
		assert.deepEqual(
			runs.map((args) => args.slice(0, 2)),
			[
				["reg", "query"],
				["reg", "query"],
			],
		);
		assert.ok(read.kind === "registry");
		assert.deepEqual(Object.fromEntries(read.values), {
			OPENAI_API_KEY: "sk-user",
			ANTHROPIC_API_KEY: "sk-ant-system",
		});
	});
});

describe("on this machine", { skip: process.platform === "win32" }, () => {
	let home: string;

	beforeEach(async () => {
		home = await mkdtemp(join(tmpdir(), "p4-shell-env-"));
	});

	afterEach(async () => {
		await rm(home, { recursive: true, force: true });
	});

	it("reads what /bin/sh's startup file exports, a value with a newline whole", async () => {
		await writeFile(
			join(home, ".profile"),
			"echo 'hello from .profile'\nexport OPENAI_API_KEY=sk-profile\nexport ANTHROPIC_API_KEY='two\nlines'\n",
		);
		const read = await readLoginShell(ASKED, {
			platform: process.platform,
			shell: "/bin/sh",
			home,
			env: { PATH: process.env.PATH, HOME: home },
			run: runShell,
		});
		assert.ok(read.kind === "shell");
		assert.deepEqual(Object.fromEntries(read.values), {
			OPENAI_API_KEY: "sk-profile",
			ANTHROPIC_API_KEY: "two\nlines",
		});
		assert.ok(read.files.includes(join(home, ".profile")));
	});

	const SUBSTITUTED = "source <(echo 'export OPENAI_API_KEY=sk-substituted')\n";
	for (const [shell, rc, text] of [
		["/bin/zsh", ".zshrc", SUBSTITUTED],
		// bash 3.2 (macOS's) sources nothing from a substitution: there the here-string's pipe (`/dev/stdin`) is traced.
		[
			"/bin/bash",
			".bash_profile",
			`${SUBSTITUTED}[ -n "$OPENAI_API_KEY" ] || source /dev/stdin <<< 'export OPENAI_API_KEY=sk-substituted'\n`,
		],
	] as const) {
		it(
			`reads a value ${shell} sources from \`source <(…)\`, watching no pipe`,
			{ skip: !existsSync(shell) },
			async () => {
				await writeFile(join(home, rc), text);
				const read = await readLoginShell(ASKED, {
					platform: process.platform,
					shell,
					home,
					env: { PATH: process.env.PATH, HOME: home },
					run: runShell,
				});
				assert.ok(read.kind === "shell");
				assert.equal(read.values.get("OPENAI_API_KEY"), "sk-substituted");
				assert.ok(read.files.includes(join(home, rc)), "the startup file is watched");
				assert.deepEqual(
					read.files.filter((file) => /^\/(proc|dev)\//.test(file)),
					[],
					"no pipe the substitution made",
				);
			},
		);
	}

	it("starts the server's login shell with a minimal environment: an export where the server started masks no startup file", async () => {
		const before = { HOME: process.env.HOME, SHELL: process.env.SHELL, OPENAI_API_KEY: process.env.OPENAI_API_KEY };
		Object.assign(process.env, { HOME: home, SHELL: "/bin/sh", OPENAI_API_KEY: "sk-inherited" });
		try {
			const setup = systemShellSetup();
			assert.deepEqual(Object.keys(setup.env).toSorted(), Object.keys(loginShellEnv(process.env)).toSorted());
			// biome-ignore lint/suspicious/noTemplateCurlyInString: the shell expands it, not JavaScript.
			await writeFile(join(home, ".profile"), 'export OPENAI_API_KEY="${OPENAI_API_KEY:-sk-profile}"\n');
			const read = await readLoginShell(ASKED, setup);
			assert.ok(read.kind === "shell");
			assert.equal(read.values.get("OPENAI_API_KEY"), "sk-profile", "the startup file's value, not the server's");
			await writeFile(join(home, ".profile"), "\n");
			const removed = await readLoginShell(ASKED, systemShellSetup());
			assert.ok(removed.kind === "shell");
			assert.equal(removed.values.has("OPENAI_API_KEY"), false, "the export removed, the variable is gone");
		} finally {
			for (const [name, value] of Object.entries(before)) {
				if (value === undefined) delete process.env[name];
				else process.env[name] = value;
			}
		}
	});

	it("watches each fish snippet in conf.d as a file, never a subfolder's or another entry", async () => {
		const confD = join(home, ".config", "fish", "conf.d");
		await mkdir(join(confD, "sub"), { recursive: true });
		await writeFile(join(confD, "keys.fish"), "set -gx OPENAI_API_KEY sk-fish\n");
		await writeFile(join(confD, "notes.txt"), "not sourced\n");
		await writeFile(join(confD, "sub", "deep.fish"), "not sourced either\n");
		const shell = standIn((_run, marker) => printed(marker, {}));
		const read = await readLoginShell(ASKED, {
			platform: "linux",
			shell: "/usr/bin/fish",
			home,
			env: {},
			run: shell.run,
		});
		assert.ok(read.kind === "shell");
		assert.ok(read.files.includes(join(confD, "keys.fish")), "the snippet, watched as a file");
		assert.deepEqual(
			read.files.filter((file) => file.startsWith(confD)),
			[join(confD, "keys.fish")],
			"no other entry, nothing below a subfolder",
		);
	});

	it("lets a bash startup file that sends its errors to a file get no expanded value from a read", async () => {
		await writeFile(join(home, ".bash_profile"), 'exec 2>"$HOME/errors"\nexport OPENAI_API_KEY=sk-in-a-trace\n');
		const read = await readLoginShell(ASKED, {
			platform: process.platform,
			shell: "/bin/bash",
			home,
			env: { PATH: process.env.PATH, HOME: home },
			run: runShell,
		});
		assert.ok(read.kind === "shell" && read.values.get("OPENAI_API_KEY") === "sk-in-a-trace");
		assert.equal((await readFile(join(home, "errors"), "utf8")).includes("sk-in-a-trace"), false, "no trace there");
	});

	it("drops a shell that ran too long whole: a descendant of another process group holding its output stops printing", async () => {
		const pidFile = join(home, "pid");
		const slow = join(home, "slow.sh");
		// The descendant leaves the shell's process group (the kill misses it) and keeps the output pipe, printing on.
		await writeFile(
			slow,
			`#!/bin/sh\nperl -e 'setpgrp(0, 0); open(my $f, ">", "${pidFile}"); print $f $$; close $f; $| = 1; while (1) { print "x"; select(undef, undef, undef, 0.05) }' &\nsleep 30\n`,
		);
		await chmod(slow, 0o755);
		await assert.rejects(runShell(slow, [], { env: { PATH: process.env.PATH }, cwd: home }), {
			message: "shell-env: the login shell took too long",
		});
		const pid = Number(await readFile(pidFile, "utf8"));
		// Its pipe destroyed, its next write fails (EPIPE, SIGPIPE): it ends.
		await eventually(
			async () => {
				try {
					process.kill(pid, 0);
					return true;
				} catch {
					return false;
				}
			},
			(alive) => !alive,
		);
	});

	it("kills a shell that runs too long, with a fixed text", async () => {
		const slow = join(home, "slow.sh");
		await writeFile(slow, "#!/bin/sh\necho OPENAI_API_KEY=sk-slow\nsleep 30\n");
		await chmod(slow, 0o755);
		await assert.rejects(runShell(slow, [], { env: { PATH: process.env.PATH }, cwd: home }), (error: Error) => {
			assert.equal(error.message, "shell-env: the login shell took too long");
			return true;
		});
	});
});
