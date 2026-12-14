// Watching Windows' registry for changes to the environment (`startRegistryWatch`): a PowerShell helper, running while
// something is followed, waits on `RegNotifyChangeKeyValue` for the user's and the system's environment keys (their
// values, not their subkeys) and prints a fixed line at each change, and "ready" once it waits. It never prints a
// value: whoever gets a line reads the registry once (`reg query`, `login-shell-env.ts`). The helper also waits on the
// server's process and ends with it, so none outlives the server; the server stops it when nothing is followed. One
// that prints nothing for a minute (never armed its waits) is stopped and counts as failed. A program runner is
// injected (`RunHelper`), so tests start no PowerShell.

import { spawn } from "node:child_process";

/** A long-running program's handlers: each chunk of its output, and its end, once (`code`: why, a fixed text). */
export type HelperHandlers = { output(chunk: Buffer): void; end(code: string): void };

/**
 * Runs program `file` with `args` and environment `env`, its input closed and its errors dropped, until `stop`. `end`
 * comes once, never inline: when it exits (`exit <code>`, or its signal) or can't start (the error's code); never
 * after `stop`.
 */
export type RunHelper = (
	file: string,
	args: readonly string[],
	env: Readonly<Record<string, string | undefined>>,
	handlers: HelperHandlers,
) => { stop(): void };

/** What a registry watch tells: a change (a line the helper printed, "ready" too), and its end (why: a fixed text). */
export type RegistryHandlers = { line(): void; end(code: string): void };

/** A registry watch running: `stop` ends it, and nothing is told after. */
export type RegistryWatch = { stop(): void };

/**
 * The timers a watch sets, one at a time: a folder watch's settle time after an event (`env-watch.ts`), a registry
 * helper's deadline to be ready, cleared at its first line (no interval: nothing runs on a clock).
 */
export type WatchTimers = {
	setTimeout(fn: () => void, ms: number): unknown;
	clearTimeout(handle: unknown): void;
};

/** How long the helper may take to print its first line ("ready"): Windows PowerShell's start and `Add-Type`. */
export const READY_TIMEOUT_MS = 60_000;

/**
 * The helper, reviewed as it stands: it opens both keys for reading, arms a notification on each (filter 4,
 * `REG_NOTIFY_CHANGE_LAST_SET`: a value set or removed; `watchSubtree` false); a user with no `Environment` key yet is
 * watched on `HKEY_CURRENT_USER` itself for a subkey made (filter 1, `REG_NOTIFY_CHANGE_NAME`), the key opened and
 * watched once it is there (a change then: read); prints "ready", then waits for either
 * key or the server's process (`PI_SHELL_ENV_PARENT`); a key's change re-arms it and prints "changed", the server's end
 * ends it. A key that can't be opened or armed ends it with an error. It reads no value and prints nothing else.
 */
export const REGISTRY_WATCH_SCRIPT = `$ErrorActionPreference = 'Stop'
Add-Type -Namespace PiShellEnv -Name Native -MemberDefinition '[DllImport("advapi32.dll")] public static extern int RegNotifyChangeKeyValue(Microsoft.Win32.SafeHandles.SafeRegistryHandle key, bool watchSubtree, int notifyFilter, Microsoft.Win32.SafeHandles.SafeWaitHandle notifyEvent, bool asynchronous);'
$user = [Microsoft.Win32.Registry]::CurrentUser
$keys = @(
  $user.OpenSubKey('Environment'),
  [Microsoft.Win32.Registry]::LocalMachine.OpenSubKey('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment')
)
$awaitingUser = $null -eq $keys[0]
if ($awaitingUser) { $keys[0] = $user }
$changed = @($keys | ForEach-Object { New-Object System.Threading.AutoResetEvent -ArgumentList $false })
$server = [System.Diagnostics.Process]::GetProcessById([int]$env:PI_SHELL_ENV_PARENT)
$serverEnded = New-Object System.Threading.ManualResetEvent -ArgumentList $false
$serverEnded.SafeWaitHandle = New-Object Microsoft.Win32.SafeHandles.SafeWaitHandle -ArgumentList $server.Handle, $false
function Arm([int]$at) {
  $filter = 4
  if ($at -eq 0 -and $awaitingUser) { $filter = 1 }
  if ([PiShellEnv.Native]::RegNotifyChangeKeyValue($keys[$at].Handle, $false, $filter, $changed[$at].SafeWaitHandle, $true) -ne 0) { exit 3 }
}
Arm 0
Arm 1
[Console]::Out.WriteLine('ready')
while ($true) {
  $at = [System.Threading.WaitHandle]::WaitAny([System.Threading.WaitHandle[]]@($changed[0], $changed[1], $serverEnded))
  if ($at -eq 2) { exit 0 }
  if ($at -eq 0 -and $awaitingUser) {
    $opened = $user.OpenSubKey('Environment')
    if ($null -eq $opened) { Arm 0; continue }
    $keys[0] = $opened
    $awaitingUser = $false
  }
  Arm $at
  [Console]::Out.WriteLine('changed')
}
`;

/** The helper's program and its arguments: Windows PowerShell running `REGISTRY_WATCH_SCRIPT`, no profile read. */
export const REGISTRY_WATCH_COMMAND = {
	file: "powershell.exe",
	args: [
		"-NoProfile",
		"-NonInteractive",
		"-EncodedCommand",
		Buffer.from(REGISTRY_WATCH_SCRIPT, "utf16le").toString("base64"),
	],
} as const;

/**
 * Starts the helper with `run` (environment `env`, waiting on the server's process `parent`): `handlers.line` at each
 * line it prints, `handlers.end` once when it ends by itself or can't start, or when it printed nothing for
 * `READY_TIMEOUT_MS` (`not ready`: it is stopped then; a helper that never armed its waits would count as watching).
 */
export function startRegistryWatch(
	run: RunHelper,
	env: Readonly<Record<string, string | undefined>>,
	parent: number,
	handlers: RegistryHandlers,
	timer: WatchTimers,
): RegistryWatch {
	let pending = "";
	let stopped = false;
	let ready = false;
	const deadline = timer.setTimeout(() => {
		if (stopped || ready) return;
		stopped = true;
		helper.stop();
		handlers.end("not ready");
	}, READY_TIMEOUT_MS);
	const helper = run(
		REGISTRY_WATCH_COMMAND.file,
		REGISTRY_WATCH_COMMAND.args,
		{ ...env, PI_SHELL_ENV_PARENT: String(parent) },
		{
			output: (chunk) => {
				if (stopped) return;
				const lines = (pending + chunk.toString("utf8")).split("\n");
				pending = lines.pop() ?? "";
				for (const line of lines) {
					if (line.trim() === "") continue;
					if (!ready) {
						ready = true;
						timer.clearTimeout(deadline);
					}
					handlers.line();
				}
			},
			end: (code) => {
				timer.clearTimeout(deadline);
				if (!stopped) handlers.end(code);
			},
		},
	);
	return {
		stop: () => {
			stopped = true;
			timer.clearTimeout(deadline);
			helper.stop();
		},
	};
}

/** Runs a helper as `RunHelper` says, on the server's machine. */
export const runHelper: RunHelper = (file, args, env, { output, end }) => {
	const child = spawn(file, args, { env, stdio: ["ignore", "pipe", "ignore"], windowsHide: true });
	let ended = false;
	const finish = (code: string) => {
		if (ended) return;
		ended = true;
		end(code);
	};
	child.stdout.on("data", (chunk: Buffer) => {
		if (!ended) output(chunk);
	});
	child.on("error", (error: NodeJS.ErrnoException) => finish(error.code ?? "error"));
	child.on("exit", (code, signal) => finish(code === null ? String(signal) : `exit ${code}`));
	return {
		stop: () => {
			ended = true;
			child.kill();
		},
	};
};
