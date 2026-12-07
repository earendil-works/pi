import { randomUUID } from "node:crypto";
import { accessSync, constants } from "node:fs";
import { delimiter, join, resolve, win32 } from "node:path";
import { type ChildProcess, type SpawnOptions, spawn, spawnSync } from "child_process";
import { getBinDir, getWindowsJobHelperPath } from "../config.ts";

export interface ShellConfig {
	shell: string;
	args: string[];
	/** How the command reaches the shell: appended to `args` (default), written to stdin, or set in `SHELL_COMMAND_ENV_VAR`. */
	commandTransport?: "argv" | "stdin" | "env";
}

/** Environment variable that carries the command when `commandTransport` is `"env"`. */
export const SHELL_COMMAND_ENV_VAR = "PI_BASH_COMMAND";

// Keep in sync with packages/durable/src/env/node.ts.
function isLegacyWslBashPath(path: string): boolean {
	const normalized = win32.normalize(path).toLowerCase();
	const systemRoot = process.env.SystemRoot;
	if (systemRoot) {
		if (!/^[a-z]:[\\/]/i.test(systemRoot)) return false;
		return ["System32", "Sysnative"].some(
			(directory) => normalized === win32.join(systemRoot, directory, "bash.exe").toLowerCase(),
		);
	}
	// Fall back to conventional launcher paths only when the Windows directory is unknown.
	return /^[a-z]:\\windows\\(?:system32|sysnative)\\bash\.exe$/.test(normalized);
}

// Keep in sync with packages/durable/src/env/node.ts.
// Bash builds for Windows (Git Bash, MSYS2, Cygwin) parse their command line with the Cygwin
// runtime, which silently cuts quoted arguments after about 8 KB and splits unquoted ones at
// newlines (#12340), so `bash -c <command>` can run only part of a command. The command goes in
// an environment variable instead, which arrives whole or not at all. The runner drops the
// variable before the command runs so child processes do not inherit it, and fails if it is
// missing, for callers that still append the command to `args`. The `unset` shares the
// command's first line, so `$LINENO` and error line numbers match `bash -c`; `--` keeps a
// command that starts with `-` from being read as an option of `eval`.
const WINDOWS_ENV_COMMAND_RUNNER = `: "\${${SHELL_COMMAND_ENV_VAR}?pi: the command was not passed in ${SHELL_COMMAND_ENV_VAR}}"; eval -- "unset ${SHELL_COMMAND_ENV_VAR}; $${SHELL_COMMAND_ENV_VAR}"`;

function getBashShellConfig(shell: string): ShellConfig {
	if (isLegacyWslBashPath(shell)) return { shell, args: ["-s"], commandTransport: "stdin" };
	if (process.platform === "win32" && isWindowsBashPath(shell)) {
		return { shell, args: ["-c", WINDOWS_ENV_COMMAND_RUNNER], commandTransport: "env" };
	}
	return { shell, args: ["-c"] };
}

// Other custom shells keep argv. Launchers under WindowsApps (the `bash.exe` alias and its
// package directories) start WSL, which does not receive Windows environment variables.
function isWindowsBashPath(path: string): boolean {
	const segments = win32.normalize(path).toLowerCase().split("\\");
	const name = segments.pop();
	return (name === "bash.exe" || name === "bash") && !segments.includes("windowsapps");
}

// Matches harness-v2's pathExists (packages/durable/src/env/node.ts).
// On Unix this is identical to existsSync() (both are access(F_OK)), just
// spelled with try/catch. On Windows we explicitly avoid existsSync(): its
// extra stat check rejects runnable Store aliases (nodejs/node#36790).
function shellPathExists(path: string): boolean {
	try {
		accessSync(path, constants.F_OK);
		return true;
	} catch {
		return false;
	}
}

function findExecutableOnPath(executable: string): string | null {
	if (process.platform === "win32") {
		// Windows: use 'where' and check the returned path.
		try {
			const result = spawnSync("where", [executable], {
				encoding: "utf-8",
				timeout: 5000,
				windowsHide: true,
			});
			if (result.status === 0 && result.stdout) {
				const firstMatch = result.stdout.trim().split(/\r?\n/)[0];
				if (firstMatch && shellPathExists(firstMatch)) {
					return firstMatch;
				}
			}
		} catch {
			// Ignore errors
		}
		return null;
	}

	// Unix: Use 'which' and trust its output (handles Termux and special filesystems)
	try {
		const result = spawnSync("which", [executable], { encoding: "utf-8", timeout: 5000 });
		if (result.status === 0 && result.stdout) {
			const firstMatch = result.stdout.trim().split(/\r?\n/)[0];
			if (firstMatch) {
				return firstMatch;
			}
		}
	} catch {
		// Ignore errors
	}
	return null;
}

// Keep in sync with packages/durable/src/env/node.ts.
// Git for Windows reports its POSIX shell as `<root>/usr/bin/sh.exe`.
const GIT_FOR_WINDOWS_SHELL_SUFFIX = win32.join("usr", "bin", "sh.exe");

/**
 * Find Git Bash of the Git for Windows installation whose git.exe is on PATH. Git itself reports
 * where it is installed (`git var GIT_SHELL_PATH`, Git 2.47+), so this works for any install
 * directory and any PATH layout (`cmd`, `bin`, `mingw64\bin`, `ucrt64\bin`, package-manager shims).
 * It returns `<root>\bin\bash.exe`, not the shell Git reports: that launcher sets up MSYSTEM and
 * PATH, without which `usr\bin\bash.exe` cannot find tools like `ls`.
 */
function findGitBashOfGitOnPath(): string | null {
	const git = findExecutableOnPath("git.exe");
	if (!git) return null;
	const result = spawnSync(git, ["var", "GIT_SHELL_PATH"], { encoding: "utf-8", timeout: 5000, windowsHide: true });
	if (result.status !== 0) return null;
	const gitShell = win32.normalize(result.stdout.trim());
	if (!gitShell.toLowerCase().endsWith(`\\${GIT_FOR_WINDOWS_SHELL_SUFFIX}`)) return null;
	const bash = win32.join(gitShell.slice(0, -GIT_FOR_WINDOWS_SHELL_SUFFIX.length), "bin", "bash.exe");
	return shellPathExists(bash) ? bash : null;
}

/**
 * Resolve shell configuration based on platform and an optional explicit shell path.
 * Resolution order:
 * 1. User-specified shellPath
 * 2. On Windows: Git Bash in known locations, then Git Bash of git on PATH, then bash on PATH
 * 3. On Unix: /bin/bash, then bash on PATH, then fallback to sh
 */
export function getShellConfig(customShellPath?: string): ShellConfig {
	// 1. Check user-specified shell path
	if (customShellPath) {
		if (shellPathExists(customShellPath)) {
			return getBashShellConfig(customShellPath);
		}
		throw new Error(`Custom shell path not found: ${customShellPath}`);
	}

	if (process.platform === "win32") {
		// 2. Try Git Bash in known locations
		const paths: string[] = [];
		const programFiles = process.env.ProgramFiles;
		if (programFiles) {
			paths.push(`${programFiles}\\Git\\bin\\bash.exe`);
		}
		const programFilesX86 = process.env["ProgramFiles(x86)"];
		if (programFilesX86) {
			paths.push(`${programFilesX86}\\Git\\bin\\bash.exe`);
		}

		for (const path of paths) {
			if (shellPathExists(path)) {
				return getBashShellConfig(path);
			}
		}

		// 3. Git Bash installed elsewhere, found through git on PATH. This must precede the generic
		// bash.exe lookup, which usually finds the WSL launcher in System32 first.
		const gitBash = findGitBashOfGitOnPath();
		if (gitBash) {
			return getBashShellConfig(gitBash);
		}

		// 4. Fallback: search bash.exe on PATH (Cygwin, MSYS2, WSL, etc.)
		const bashOnPath = findExecutableOnPath("bash.exe");
		if (bashOnPath) {
			return getBashShellConfig(bashOnPath);
		}

		throw new Error(
			`No bash shell found. Options:\n` +
				`  1. Install Git for Windows: https://git-scm.com/download/win\n` +
				`  2. Add your bash to PATH (Cygwin, MSYS2, etc.)\n` +
				"  3. Set shellPath in settings.json\n\n" +
				`Searched Git Bash in:\n${paths.map((p) => `  ${p}`).join("\n")}\n` +
				"  the Git for Windows installation of git.exe on PATH",
		);
	}

	// Unix: try /bin/bash, then bash on PATH, then fallback to sh
	if (shellPathExists("/bin/bash")) {
		return getBashShellConfig("/bin/bash");
	}

	const bashOnPath = findExecutableOnPath("bash");
	if (bashOnPath) {
		return getBashShellConfig(bashOnPath);
	}

	return { shell: "sh", args: ["-c"] };
}

export const POWERSHELL_ARGS = ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-Command"] as const;

/** Resolve PowerShell on Windows, preferring PowerShell 7 when available. */
export function getPowerShellConfig(): ShellConfig {
	if (process.platform !== "win32") {
		throw new Error("The powershell tool is only available on Windows.");
	}

	let shell = findExecutableOnPath("pwsh.exe");
	// Installation directories may be on any drive and need not be on PATH.
	const programFiles = process.env.ProgramFiles;
	if (!shell && programFiles) {
		const pwsh7 = win32.join(programFiles, "PowerShell", "7", "pwsh.exe");
		if (shellPathExists(pwsh7)) shell = pwsh7;
	}

	shell ??= findExecutableOnPath("powershell.exe");
	const systemRoot = process.env.SystemRoot;
	if (!shell && systemRoot) {
		const windowsPowerShell = win32.join(systemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
		if (shellPathExists(windowsPowerShell)) shell = windowsPowerShell;
	}

	if (!shell) {
		throw new Error("No PowerShell executable found. Install PowerShell or add powershell.exe/pwsh.exe to PATH.");
	}

	return { shell, args: [...POWERSHELL_ARGS] };
}

export function getShellEnv(): NodeJS.ProcessEnv {
	const binDir = getBinDir();
	const pathKey = Object.keys(process.env).find((key) => key.toLowerCase() === "path") ?? "PATH";
	const currentPath = process.env[pathKey] ?? "";
	const pathEntries = currentPath.split(delimiter).filter(Boolean);
	const hasBinDir = pathEntries.includes(binDir);
	const updatedPath = hasBinDir ? currentPath : [binDir, currentPath].filter(Boolean).join(delimiter);

	return {
		...process.env,
		[pathKey]: updatedPath,
	};
}

/**
 * Sanitize binary output for display/storage.
 * Removes characters that crash string-width or cause display issues:
 * - Control characters (except tab, newline, carriage return)
 * - Unicode interlinear annotation characters U+FFF9..U+FFFB (crash string-width due to a bug)
 */
export function sanitizeBinaryOutput(str: string): string {
	// All removed characters are single UTF-16 code units, so surrogate pairs are never split.
	return str.replace(/[\x00-\x08\x0B\x0C\x0E-\x1F\uFFF9-\uFFFB]/g, "");
}

/** A spawned command whose processes, including ones it started in the background, can be killed as one unit. */
export interface ProcessTree {
	readonly child: ChildProcess;
	/** Kill the command and every process it started; also after the command itself exited, except on Windows without pi-job. */
	kill(): void;
}

/**
 * Spawn a command as a process tree: on Unix in a new process group, on Windows in a named job object.
 *
 * Windows has no process groups, and `taskkill /T` finds descendants through their parent pid. Once the shell
 * exits, a background process it started has no living parent and cannot be found: in
 * `(while true; do echo tick; sleep 1; done) & exit 1`, killing the shell's pid leaves the loop writing to
 * pi's pipes (#11613). pi-job.exe starts the command in a job object, which every descendant joins and cannot
 * leave, and `kill()` terminates the job by name. Without a usable helper, the taskkill path remains.
 *
 * Processes started by a Store (MSIX) app leave every job: Windows starts them outside the app's package environment.
 * pi-job works around this when the shell is Store PowerShell (PowerShell/PowerShell#27565) by keeping them in it,
 * and so in the job. A Store app the command starts still loses its children; while it runs, `taskkill /T` finds
 * them through it.
 */
export function spawnProcessTree(command: string, args: string[], options: SpawnOptions): ProcessTree {
	if (process.platform !== "win32") {
		// The process group outlives its leader: killing it after the shell exited still reaches background processes.
		const child = spawn(command, args, { ...options, detached: true });
		return {
			child,
			kill: () => {
				if (child.pid) killProcessTree(child.pid);
			},
		};
	}
	const helper = runsWithoutShell(command, options) ? getUsableWindowsJobHelper() : undefined;
	// Checked per command: security software can quarantine pi-job.exe after the first check.
	if (helper && shellPathExists(helper)) {
		const job: CommandJob = { helper, name: `pi-${process.pid}-${randomUUID()}` };
		const child = spawnJobHelper(helper, ["run", job.name, command, ...args], options);
		if (child) {
			const tree: ProcessTree = { child, kill: () => killJobTree(child, job) };
			commandJobs.set(tree, job);
			return tree;
		}
	}
	const child = spawn(command, args, options);
	return { child, kill: () => killRunningProcessTree(child) };
}

/** The job of a command started through pi-job.exe. */
interface CommandJob {
	readonly helper: string;
	readonly name: string;
}

/** Jobs of trees started through pi-job.exe, for the shutdown in killTrackedProcessTrees. */
const commandJobs = new WeakMap<ProcessTree, CommandJob>();

/** Jobs whose kill() has not started `terminate` yet: the shutdown in killTrackedProcessTrees finishes them. */
const pendingJobKills = new Set<CommandJob>();

/**
 * pi-job.exe runs an executable by its absolute path without a shell. Anything else is left to Node's spawn, which also
 * refuses batch files without a shell (CVE-2024-27980) and reports a missing executable as ENOENT.
 */
function runsWithoutShell(command: string, options: SpawnOptions): boolean {
	return !options.shell && win32.isAbsolute(command) && !/\.(?:bat|cmd)$/i.test(command) && shellPathExists(command);
}

/**
 * Start pi-job.exe, or undefined when Windows refuses it at once, as it does for an image that security software
 * blocked after the first check (`spawn UNKNOWN`); the command then runs without it. Like tui's native helpers, pi
 * stops using a helper that failed, but only when a new check of it fails too: the command itself can make the start
 * fail (a too long command line, a working directory that does not exist).
 */
function spawnJobHelper(helper: string, args: string[], options: SpawnOptions): ChildProcess | undefined {
	let child: ChildProcess;
	try {
		child = spawn(helper, args, options);
	} catch (error) {
		// A direct spawn would fail the same way.
		if (canRunJobHelper(helper)) throw error;
		windowsJobHelper = null;
		return undefined;
	}
	child.once("error", () => {
		if (!canRunJobHelper(helper)) windowsJobHelper = null;
	});
	return child;
}

function killJobTree(child: ChildProcess, job: CommandJob): void {
	// taskkill /T on pi-job reaches the command while pi-job runs, also when pi-job could not put it in a job, and
	// processes that left the job, through their parents. It runs to its end first: `terminate` would end those parents
	// and orphan what they started. `terminate` then reaches processes left in the job after the command exited. Only
	// children of Store apps leave the job, so the wait (not taskkill) can go once Windows keeps them in their caller's
	// jobs (see spawnProcessTree).
	pendingJobKills.add(job);
	const terminate = () => {
		pendingJobKills.delete(job);
		spawnCleanup(job.helper, ["terminate", job.name]);
	};
	if (isRunning(child)) spawnCleanup(getTaskkillPath(), ["/F", "/T", "/PID", String(child.pid)], terminate);
	else terminate();
}

/**
 * `taskkill /T` on a Windows child that has not exited. Windows reuses pids quickly, so after the child exited its pid
 * may name an unrelated process, whose tree taskkill would kill.
 */
function killRunningProcessTree(child: ChildProcess): void {
	if (isRunning(child)) killProcessTree(child.pid);
}

function isRunning(child: ChildProcess): child is ChildProcess & { pid: number } {
	return child.pid !== undefined && child.exitCode === null && child.signalCode === null;
}

let windowsJobHelper: string | null | undefined;

/**
 * pi-job.exe if it can run here, checked once per process. Security software can quarantine it or block it from
 * running; commands then run as before job objects instead of failing.
 */
function getUsableWindowsJobHelper(): string | undefined {
	if (windowsJobHelper === undefined) {
		// Absolute: a relative package directory would resolve against each command's working directory.
		const helper = resolve(getWindowsJobHelperPath());
		windowsJobHelper = shellPathExists(helper) && canRunJobHelper(helper) ? helper : null;
	}
	return windowsJobHelper ?? undefined;
}

/** Whether pi-job.exe starts and works: `terminate` of a job that does not exist exits with 1 and changes nothing. */
function canRunJobHelper(helper: string): boolean {
	const probe = spawnSync(helper, ["terminate", `pi-probe-${process.pid}`], {
		stdio: "ignore",
		timeout: 5000,
		windowsHide: true,
	});
	return !probe.error && probe.status === 1;
}

/**
 * Process trees of running commands, killed on parent shutdown signals (SIGHUP/SIGTERM).
 */
const trackedProcessTrees = new Set<ProcessTree>();

export function trackProcessTree(tree: ProcessTree): void {
	trackedProcessTrees.add(tree);
}

export function untrackProcessTree(tree: ProcessTree): void {
	trackedProcessTrees.delete(tree);
}

/** Kill every tracked process tree. On Windows this blocks until taskkill and the jobs' termination finish. */
export function killTrackedProcessTrees(): void {
	if (process.platform !== "win32") {
		for (const tree of trackedProcessTrees) tree.kill();
		trackedProcessTrees.clear();
		return;
	}
	const taskkillPids: string[] = [];
	const jobs = new Set(pendingJobKills);
	for (const tree of trackedProcessTrees) {
		if (isRunning(tree.child)) taskkillPids.push("/PID", String(tree.child.pid));
		const job = commandJobs.get(tree);
		if (job) jobs.add(job);
	}
	trackedProcessTrees.clear();
	pendingJobKills.clear();
	// Callers exit right after this, so nothing here may wait for an event. Exiting kills the shell (libuv's job
	// object), and taskkill /T then no longer finds the shell's descendants, so wait for taskkill; it also reaches
	// processes that left their job. windowsHide gives it its own console, so a console close (SIGHUP) does not end it
	// too. Then end the jobs, also the ones whose kill() was still waiting for its taskkill.
	const options = { stdio: "ignore", timeout: 2000, windowsHide: true } as const;
	if (taskkillPids.length > 0) spawnSync(getTaskkillPath(), ["/F", "/T", ...taskkillPids], options);
	for (const job of jobs) spawnSync(job.helper, ["terminate", job.name], options);
}

/**
 * Start a cleanup command that outlives pi (detached) and whose failure is ignored. `then` runs once it ended, also
 * when it could not start.
 */
function spawnCleanup(command: string, args: string[], then?: () => void): void {
	let ended = false;
	const end = () => {
		if (ended) return;
		ended = true;
		then?.();
	};
	try {
		const child = spawn(command, args, { stdio: "ignore", detached: true, windowsHide: true });
		// A failed spawn emits "error" asynchronously; consume it to avoid crashing Node.
		child.once("error", end);
		child.once("exit", end);
	} catch {
		// Ignore errors if the cleanup command cannot start.
		end();
	}
}

// Use the trusted System32 executable so cleanup does not depend on PATH.
function getTaskkillPath(): string {
	return join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe");
}

/**
 * Kill a process and all its children (cross-platform)
 */
export function killProcessTree(pid: number): void {
	if (process.platform === "win32") {
		spawnCleanup(getTaskkillPath(), ["/F", "/T", "/PID", String(pid)]);
	} else {
		if (process.platform === "darwin") {
			// macOS signals group members individually after releasing the group lock. A killed
			// child can wake its waiting shell before that shell is signalled, letting `a; b`
			// start b during cancellation (#11252). Stop the group first to reduce this race;
			// this is best-effort, not an atomic freeze. SIGKILL also kills stopped processes.
			// Linux holds tasklist_lock across group signalling; child exit notification needs
			// its write lock, so the shell is signalled before observing the killed child's exit.
			try {
				process.kill(-pid, "SIGSTOP");
			} catch {
				// A failed stop must not prevent the kill attempt or its single-process fallback.
			}
		}
		// Use SIGKILL on Unix/Linux/Mac
		try {
			process.kill(-pid, "SIGKILL");
		} catch {
			// Fallback to killing just the child if process group kill fails
			try {
				process.kill(pid, "SIGKILL");
			} catch {
				// Process already dead
			}
		}
	}
}
