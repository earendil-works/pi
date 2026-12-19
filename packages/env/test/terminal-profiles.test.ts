// Terminal profiles: the list a daemon reports (what names and shows a profile, never how the daemon starts it),
// commands run in each profile's language, terminals started as a person starts the profile's shell, a profile id the
// machine lacks (or whose shell is gone since) refused, a stop while connecting answered as a stop, and what daemons
// before profiles took (a terminal's argv, a command's shellPath) refused.
import { mkdtempSync, rmSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT as context, withAbortSignal } from "@earendil-works/chord/context";
import { getOrThrow } from "@earendil-works/pi-durable/env";
import { afterAll, describe, expect, it, vi } from "vitest";
import { Connection } from "../src/connection.ts";
import { RemoteExecutionEnv } from "../src/remote-env.ts";
import { openTerminal } from "../src/terminal.ts";
import { listTerminalProfiles, type TerminalProfile } from "../src/terminal-profiles.ts";
import { daemon } from "./daemon.ts";

const connection = new Connection({ command: [daemon] });
const cwd = mkdtempSync(join(tmpdir(), "pi-env-profiles-"));
afterAll(() => {
	connection.close();
	rmSync(cwd, { recursive: true, force: true });
});

const windows = process.platform === "win32";

/** The languages of PowerShell 7 and Windows PowerShell 5.1. */
const POWERSHELLS = ["pwsh", "powershell"];

/** Runs `command` in `profile` through `exec`: its exit code and its output. */
async function run(profile: TerminalProfile, command: string): Promise<{ exitCode: number; output: string }> {
	const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd, profile: profile.id });
	let output = "";
	const result = getOrThrow(
		await env.exec(
			command,
			{
				onOutput: (text) => {
					output += text;
				},
			},
			context,
		),
	);
	return { exitCode: result.exitCode, output };
}

/** A command printing 42 in each language, by its own arithmetic. */
const FORTY_TWO: Record<string, string> = {
	sh: "echo $((40 + 2))",
	bash: "echo $((40 + 2))",
	zsh: "echo $((40 + 2))",
	ksh: "echo $((40 + 2))",
	fish: "math 40 + 2",
	nu: "40 + 2",
	csh: "@ x = 40 + 2; echo $x",
	pwsh: "40 + 2",
	powershell: "40 + 2",
	cmd: "set /a 40 + 2",
};

describe("listTerminalProfiles", () => {
	it("lists each program once, its defaults among them, and says when the lookup is complete", async () => {
		const quick = await listTerminalProfiles(connection);
		const { profiles, execution, interactive, complete } = await listTerminalProfiles(connection, { complete: true });
		expect(complete).toBe(true);
		expect([execution, interactive]).toEqual([quick.execution, quick.interactive]);
		const ids = profiles.map((profile) => profile.id.toLowerCase());
		expect(new Set(ids).size).toBe(ids.length);
		expect(ids).toContain(execution.toLowerCase());
		expect(ids).toContain(interactive.toLowerCase());
		for (const profile of profiles) expect(Object.keys(profile).sort()).toEqual(["id", "language", "name"]);
		const names = profiles.map((profile) => profile.name);
		expect(new Set(names).size).toBe(names.length);
		if (windows) {
			// One PowerShell, the machine's shell for commands and terminals: found by file checks, never waiting for a
			// program. Beside it only cmd, Git Bash and WSL distributions.
			const powershells = profiles.filter((profile) => POWERSHELLS.includes(profile.language));
			expect(powershells.map((profile) => profile.id)).toEqual([execution]);
			expect(interactive).toBe(execution);
			expect(profiles.some((profile) => profile.language === "cmd")).toBe(true);
			const known = ["PowerShell", "Windows PowerShell", "Command Prompt", "Git Bash"];
			for (const { name } of profiles) expect(known.includes(name) || name.endsWith(" (WSL)"), name).toBe(true);
		} else {
			// bash, which commands run in, and the user's shell, which terminals open; nothing else.
			expect(profiles.map((profile) => profile.id).sort()).toEqual([...new Set([execution, interactive])].sort());
		}
	});
});

describe("exec in a profile", () => {
	it("runs a command in every listed profile's language", async () => {
		const { profiles } = await listTerminalProfiles(connection);
		// WSL starts a virtual machine: tried by hand, not here.
		const tried = profiles.filter((profile) => !profile.id.startsWith("wsl:") && FORTY_TWO[profile.language]);
		expect(tried.length).toBeGreaterThan(0);
		for (const profile of tried) {
			const { exitCode, output } = await run(profile, FORTY_TWO[profile.language]);
			expect({ profile: profile.id, exitCode, output: output.trim() }).toEqual({
				profile: profile.id,
				exitCode: 0,
				output: "42",
			});
		}
	}, 120_000);

	it.skipIf(!windows)("hands cmd its command line as written", async () => {
		const { profiles } = await listTerminalProfiles(connection);
		const cmd = profiles.find((profile) => profile.language === "cmd");
		if (!cmd) throw new Error("no cmd profile");
		const { exitCode, output } = await run(cmd, 'echo "a  b"& echo c& exit /b 3');
		expect(exitCode).toBe(3);
		expect(output.split(/\r?\n/).map((line) => line.trim())).toEqual(['"a  b"', "c", ""]);
	});

	// #8842 as pi's powershell tool pins it: both PowerShells answer the exit codes PowerShell 7 answers (Windows
	// PowerShell 5.1 turned redirected stderr of a program that exited 0 into a failure; listed only where PowerShell 7
	// is missing, its cases also run in the daemon's own tests, `profiles/windows.rs`); unfinished commands are parse
	// errors: nothing runs. A top-level `return` and a backtick in a final comment keep `-Command`'s answer too.
	const stderrExit0 = 'cmd /c "echo progress 1>&2 & exit 0"';
	const stderrExit7 = 'cmd /c "echo progress 1>&2 & exit 7"';
	const exitCodes: [command: string, exitCode: number][] = [
		[`${stderrExit0} 2>&1 | Select-Object -Last 3`, 0],
		[`${stderrExit0} 2>&1`, 0],
		[`${stderrExit0} 2>$null`, 0],
		[`$output = ${stderrExit0} 2>&1`, 0],
		[stderrExit0, 0],
		[`Get-Item C:\\pi-missing-8842; ${stderrExit0} 2>&1`, 0],
		[`${stderrExit7} 2>&1 | Select-Object -Last 3`, 1],
		[stderrExit7, 1],
		['cmd /c "exit 3"', 1],
		["Get-Item C:\\pi-missing-8842", 1],
		[`${stderrExit0} 2>&1; Get-Item C:\\pi-missing-8842`, 1],
		['Write-Error "failed"', 1],
		['throw "failed"', 1],
		[`${stderrExit7}; Write-Output done`, 0],
		["Write-Output done # comment", 0],
		[`Set-StrictMode -Version Latest; ${stderrExit0} 2>&1`, 0],
		["exit 5", 5],
		["return $(cmd /c exit 3)", 1],
		["Write-Error fail # `", 1],
	];
	const unfinished = [
		"Write-Output done `",
		"Get-ChildItem |",
		"$true -and",
		"Write-Output a,",
		"$x =",
		"Write-Output (1 +",
		'Write-Output "unclosed',
		"if ($true) {",
	].map((statement) => `Write-Output ("pi-" + "ran"); ${statement}`);
	it.skipIf(!windows)(
		"answers PowerShell 7's exit codes with both PowerShells",
		async () => {
			const { profiles } = await listTerminalProfiles(connection);
			const powershells = profiles.filter((each) => POWERSHELLS.includes(each.language));
			expect(powershells.length).toBeGreaterThan(0);
			for (const profile of powershells) {
				const codes: [string, number][] = [];
				for (const [command] of exitCodes) codes.push([command, (await run(profile, command)).exitCode]);
				expect({ profile: profile.name, codes }).toEqual({ profile: profile.name, codes: exitCodes });
				const parsed: [string, number, boolean][] = [];
				for (const command of unfinished) {
					const { exitCode, output } = await run(profile, command);
					parsed.push([command, exitCode, output.includes("pi-ran")]);
				}
				expect({ profile: profile.name, parsed }).toEqual({
					profile: profile.name,
					parsed: unfinished.map((command) => [command, 1, false]),
				});
			}
		},
		240_000,
	);

	it.skipIf(!windows)("writes PowerShell's output as plain UTF-8 text", async () => {
		const { profiles } = await listTerminalProfiles(connection);
		for (const profile of profiles.filter((each) => POWERSHELLS.includes(each.language))) {
			expect((await run(profile, "Write-Output 'Grüße ✓'")).output.trim()).toBe("Grüße ✓");
			const failed = await run(profile, "Get-Item C:\\pi-missing");
			expect(failed.output).toContain("pi-missing");
			expect(failed.output).not.toContain("\u001b[");
		}
	});

	it.skipIf(!windows)(
		"refuses what a shell can't run whole: a PowerShell command too long, cmd's line breaks",
		async () => {
			const { profiles } = await listTerminalProfiles(connection);
			for (const profile of profiles.filter((each) => POWERSHELLS.includes(each.language))) {
				const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd, profile: profile.id });
				const result = await env.exec(`$x = '${"a".repeat(40_000)}'`, {}, context);
				expect({ profile: profile.name, code: result.ok ? "ran" : result.error.code }).toEqual({
					profile: profile.name,
					code: "spawn_error",
				});
			}
			const cmd = profiles.find((profile) => profile.language === "cmd");
			if (!cmd) throw new Error("no cmd profile");
			const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd, profile: cmd.id });
			const lines = await env.exec("echo first\necho second & exit /b 3", {}, context);
			expect(lines.ok ? "ran" : lines.error.code).toBe("spawn_error");
		},
	);

	it.skipIf(!windows)("passes Git Bash a command of any length whole", async () => {
		const { profiles } = await listTerminalProfiles(connection);
		const bash = profiles.find((profile) => profile.name === "Git Bash");
		if (!bash) return;
		const { exitCode, output } = await run(bash, `x='${"a".repeat(200_000)}'; echo \${#x}; exit 5`);
		expect({ exitCode, output: output.trim() }).toEqual({ exitCode: 5, output: "200000" });
	});

	it("refuses an empty profile id before sending anything", async () => {
		const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd, profile: "" });
		const result = await env.exec("echo hi", {}, context);
		expect(result.ok ? "ran" : result.error.code).toBe("shell_unavailable");
		await expect(
			openTerminal(connection, { cwd, profile: "", cols: 80, rows: 24, onData: () => {} }),
		).rejects.toMatchObject({ code: "EINVAL" });
	});

	it("fails as an unavailable shell for a profile the machine lacks", async () => {
		const env = new RemoteExecutionEnv({ connection, id: "pi-env:test", cwd, profile: join(cwd, "no-such-shell") });
		const result = await env.exec("echo hi", {}, context);
		expect(result.ok).toBe(false);
		if (!result.ok) expect(result.error.code).toBe("shell_unavailable");
	});

	it.skipIf(windows)("fails as an unavailable shell, also for a terminal, once a listed shell is gone", async () => {
		// A daemon of its own whose user's shell is a link: listed at its start, then removed.
		const shell = join(cwd, "gone-shell");
		symlinkSync("/bin/sh", shell);
		vi.stubEnv("SHELL", shell);
		const own = new Connection({ command: [daemon] });
		try {
			const { interactive } = await listTerminalProfiles(own);
			expect(interactive).toBe(shell);
			rmSync(shell);
			const env = new RemoteExecutionEnv({ connection: own, id: "pi-env:test", cwd, profile: shell });
			const result = await env.exec("echo hi", {}, context);
			expect(result.ok ? "ran" : result.error.code).toBe("shell_unavailable");
			await expect(
				openTerminal(own, {
					cwd,
					profile: shell,
					keep: { scope: "pi-env-test-gone-shell" },
					cols: 80,
					rows: 24,
					onData: () => {},
				}),
			).rejects.toMatchObject({ code: "shell_unavailable" });
		} finally {
			own.close();
		}
	});

	it("answers a stop while connecting as a stop, with a profile as without", async () => {
		// A daemon that never answers `hello`: the command waits for the connection until it is stopped.
		const silent = new Connection({ command: [process.execPath, "-e", "setTimeout(() => {}, 30_000)"] });
		try {
			const codes: string[] = [];
			for (const profile of [undefined, "some-shell"]) {
				const env = new RemoteExecutionEnv({
					connection: silent,
					id: "pi-env:test",
					cwd,
					...(profile ? { profile } : {}),
				});
				const stop = new AbortController();
				const running = env.exec("echo hi", {}, withAbortSignal(stop.signal, context));
				setTimeout(() => stop.abort(), 100);
				const result = await running;
				codes.push(result.ok ? "ran" : result.error.code);
			}
			expect(codes).toEqual(["aborted", "aborted"]);
		} finally {
			silent.close();
		}
	});
});

describe("openTerminal with a profile", () => {
	it.skipIf(windows)(
		"starts the profile's shell as a login shell",
		async () => {
			const { profiles, execution } = await listTerminalProfiles(connection);
			const bash = profiles.find((profile) => profile.id === execution);
			if (!bash) throw new Error("no shell for commands");
			let output = "";
			const terminal = await openTerminal(connection, {
				cwd,
				profile: bash.id,
				env: { PS1: "$ ", TERM: "xterm-256color" },
				cols: 80,
				rows: 24,
				onData: (bytes) => {
					output += Buffer.from(bytes).toString("utf8");
				},
			});
			terminal.write("echo ZERO=$0\nexit 5\n");
			expect(await terminal.exited).toBe(5);
			expect(output).toContain(`ZERO=-${bash.name}`);
		},
		20_000,
	);

	it.skipIf(!windows)(
		"starts a bash build for Windows as a login shell in the terminal's folder",
		async (test) => {
			const { profiles } = await listTerminalProfiles(connection);
			const bash = profiles.find((profile) => profile.name === "Git Bash");
			if (!bash) return test.skip();
			let output = "";
			const terminal = await openTerminal(connection, {
				cwd,
				profile: bash.id,
				env: { TERM: "xterm-256color" },
				cols: 120,
				rows: 24,
				onData: (bytes) => {
					output += Buffer.from(bytes).toString("utf8");
				},
			});
			terminal.write('shopt -q login_shell && echo "LOGIN=yes"; echo "AT=$(pwd -W)"; exit 5\r');
			expect(await terminal.exited).toBe(5);
			expect(output).toContain("LOGIN=yes");
			expect(output).toContain(`AT=${cwd.replaceAll("\\", "/")}`);
		},
		60_000,
	);

	it("refuses what daemons before profiles took: a terminal's argv, a command's shellPath", async () => {
		// Sent raw: the client has neither. An old client gets a refusal, never another program or shell than it named.
		await expect(connection.request("pty", { cwd, argv: ["sh"], cols: 80, rows: 24 })).rejects.toMatchObject({
			code: "EINVAL",
		});
		await expect(
			connection.request("exec", { cwd, command: "echo hi", env: {}, inheritEnv: true, shellPath: "/bin/sh" }),
		).rejects.toMatchObject({ code: "EINVAL" });
	});
});
