// Watching Windows' registry (`registry-watch.ts`) on a stand-in program runner, so no PowerShell starts: the helper is
// Windows PowerShell with no profile, its script passed encoded, waiting on the server's process (its id in the
// helper's environment); each line it prints (split across chunks or several in one) is one change, a blank one none; a
// helper that prints nothing for its deadline is stopped and told as ended (`not ready`), its first line clearing the
// deadline; its end is told with its code, also when it can't start; after `stop` nothing is told and the program is
// stopped. The script calls `RegNotifyChangeKeyValue` on both environment keys through `Add-Type` (a user with none yet
// waited for on HKEY_CURRENT_USER), reads no value and runs nothing on a clock. On this machine, the runner
// (`runHelper`) hands a program's output on and tells its exit, or the code of why it can't start.

import assert from "node:assert/strict";
import { beforeEach, describe, it } from "node:test";
import {
	type HelperHandlers,
	READY_TIMEOUT_MS,
	REGISTRY_WATCH_COMMAND,
	REGISTRY_WATCH_SCRIPT,
	type RunHelper,
	runHelper,
	startRegistryWatch,
} from "../registry-watch.ts";

/** A program the stand-in runner started: how, its handlers, and whether it was stopped. */
type Started = {
	readonly file: string;
	readonly args: readonly string[];
	readonly env: Readonly<Record<string, string | undefined>>;
	readonly handlers: HelperHandlers;
	stopped: boolean;
};

let started: Started[];
let lines: number;
let ends: string[];
/** The stand-in timer's deadlines set, each with whether it was cleared. */
let deadlines: { readonly fn: () => void; readonly ms: number; cleared: boolean }[];

/** The stand-in timer: records each deadline, running none by itself. */
const timer = {
	setTimeout: (fn: () => void, ms: number) => {
		const one = { fn, ms, cleared: false };
		deadlines.push(one);
		return one;
	},
	clearTimeout: (handle: unknown) => {
		(handle as { cleared: boolean }).cleared = true;
	},
};

/** The stand-in runner: records each program, starting none. */
const run: RunHelper = (file, args, env, handlers) => {
	const one: Started = { file, args, env, handlers, stopped: false };
	started.push(one);
	return {
		stop: () => {
			one.stopped = true;
		},
	};
};

/** A watch on the stand-in runner, for the server's process 4242, counting its lines and ends. */
const watching = () =>
	startRegistryWatch(
		run,
		{ PATH: "C:\\Windows" },
		4242,
		{
			line: () => {
				lines++;
			},
			end: (code) => ends.push(code),
		},
		timer,
	);

beforeEach(() => {
	started = [];
	lines = 0;
	ends = [];
	deadlines = [];
});

describe("the helper", () => {
	it("is Windows PowerShell with no profile, its script encoded, waiting on the server's process", () => {
		watching();
		const [helper] = started;
		assert.equal(helper?.file, "powershell.exe");
		assert.deepEqual(helper?.args.slice(0, 3), ["-NoProfile", "-NonInteractive", "-EncodedCommand"]);
		assert.equal(Buffer.from(helper?.args[3] ?? "", "base64").toString("utf16le"), REGISTRY_WATCH_SCRIPT);
		assert.equal(helper?.env.PI_SHELL_ENV_PARENT, "4242");
		assert.equal(helper?.env.PATH, "C:\\Windows", "the server's environment besides");
		assert.deepEqual(REGISTRY_WATCH_COMMAND.args, helper?.args);
	});

	it("waits on both environment keys through RegNotifyChangeKeyValue, reading no value", () => {
		assert.match(REGISTRY_WATCH_SCRIPT, /Add-Type .*RegNotifyChangeKeyValue/);
		assert.match(REGISTRY_WATCH_SCRIPT, /\$user = \[Microsoft\.Win32\.Registry\]::CurrentUser/);
		assert.match(
			REGISTRY_WATCH_SCRIPT,
			/LocalMachine\.OpenSubKey\('SYSTEM\\CurrentControlSet\\Control\\Session Manager\\Environment'\)/,
		);
		assert.doesNotMatch(REGISTRY_WATCH_SCRIPT, /GetValue|Get-ItemProperty|GetEnvironmentVariable/);
	});

	it("waits for a user with no environment key on HKEY_CURRENT_USER, then on the key once it is made", () => {
		assert.match(REGISTRY_WATCH_SCRIPT, /\$awaitingUser = \$null -eq \$keys\[0\]/, "no user key: not a failure");
		assert.match(REGISTRY_WATCH_SCRIPT, /if \(\$awaitingUser\) \{ \$keys\[0\] = \$user \}/, "HKCU itself watched");
		assert.match(REGISTRY_WATCH_SCRIPT, /\$awaitingUser\) \{ \$filter = 1 \}/, "for a subkey made");
		assert.equal(REGISTRY_WATCH_SCRIPT.match(/\$user\.OpenSubKey\('Environment'\)/g)?.length, 2, "opened again then");
		assert.doesNotMatch(REGISTRY_WATCH_SCRIPT, /Start-Sleep|Timer/, "nothing on a clock");
	});
});

describe("its lines", () => {
	it("tells one change per line, split across chunks or several in one, a blank one none", () => {
		watching();
		const output = started[0]!.handlers.output;
		output(Buffer.from("ready\r\n"));
		assert.equal(lines, 1);
		output(Buffer.from("chan"));
		assert.equal(lines, 1, "half a line: nothing yet");
		output(Buffer.from("ged\r\nchanged\n\r\n"));
		assert.equal(lines, 3);
	});
});

describe("its readiness", () => {
	it("is a deadline its first line clears: a helper that never prints is stopped and told as ended, once", () => {
		watching();
		assert.equal(deadlines[0]?.ms, READY_TIMEOUT_MS);
		started[0]!.handlers.output(Buffer.from("ready\r\n"));
		assert.equal(deadlines[0]?.cleared, true, "ready: no deadline");
		watching();
		deadlines[1]!.fn();
		assert.equal(started[1]?.stopped, true, "the silent helper stopped");
		assert.deepEqual(ends, ["not ready"]);
		started[1]!.handlers.end("exit 1");
		assert.deepEqual(ends, ["not ready"], "told once");
	});
});

describe("its end", () => {
	it("is told with its code, also when it can't start", () => {
		watching();
		started[0]!.handlers.end("exit 3");
		assert.deepEqual(ends, ["exit 3"]);
		watching();
		started[1]!.handlers.end("ENOENT");
		assert.deepEqual(ends, ["exit 3", "ENOENT"]);
	});

	it("tells nothing after stop, and stops the program", () => {
		const watch = watching();
		watch.stop();
		assert.equal(started[0]?.stopped, true);
		started[0]!.handlers.output(Buffer.from("changed\n"));
		started[0]!.handlers.end("exit 1");
		assert.equal(lines, 0);
		assert.deepEqual(ends, []);
	});
});

describe("on this machine", () => {
	/** Runs `file` with `args` through `runHelper`: its output, and its end. */
	const ran = (file: string, args: readonly string[]) => {
		const end = Promise.withResolvers<string>();
		let output = "";
		const helper = runHelper(file, args, process.env, {
			output: (chunk) => {
				output += chunk.toString("utf8");
			},
			end: (code) => end.resolve(code),
		});
		return { helper, ended: end.promise, output: () => output };
	};

	it("hands a program's output on and tells its exit", async () => {
		const run = ran(process.execPath, ["-e", "console.log('changed'); process.exit(3)"]);
		assert.equal(await run.ended, "exit 3");
		assert.equal(run.output(), "changed\n");
	});

	it("tells a program that can't start by its error's code", async () => {
		assert.equal(await ran("pi-shell-env-no-such-program", []).ended, "ENOENT");
	});
});
