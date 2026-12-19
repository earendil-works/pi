// This device's mode (`local-mode.ts`): on Node without a daemon, Node's files with the daemon's commands and listing
// with one, wholly through the daemon under `PI_ROAM_LOCAL_PI_ENV=1`; Windows and the flag
// without a daemon throw, saying how to get one, and only `1` sets the flag. The environments of the mode with the
// daemon's commands: files on Node, commands and listing through the daemon, string commands in the terminal profile
// given, ready once it answered (the failing daemon's stand-in is a shell script, and `$PPID` reads 1 in Windows'
// shells: those cases run elsewhere). On Windows the environments of the mode that runs commands on Node are refused.

import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/p4/v1";
// The server's: the worker lists no shells (it reads the machine's shell for commands from the server).
import { listTerminalProfiles } from "@earendil-works/p4/v1/server";
import {
	Connection,
	DaemonCommandsExecutionEnv,
	type ExecutionEnv,
	NodeExecutionEnv,
	openProcess,
	piEnvDaemons,
	RemoteExecutionEnv,
} from "@earendil-works/p4/v1/worker";
import { localMode, type ThisDeviceEnvs, thisDeviceEnvs } from "../local-mode.ts";

const DAEMON = "/opt/pi-env/pi-env";

const before = process.env.PI_ROAM_LOCAL_PI_ENV;

afterEach(() => {
	if (before === undefined) delete process.env.PI_ROAM_LOCAL_PI_ENV;
	else process.env.PI_ROAM_LOCAL_PI_ENV = before;
});

describe("This device's mode", () => {
	it("is Node without a daemon, Node's files with the daemon's commands with one, on every system", () => {
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		assert.deepEqual(localMode(undefined, "linux"), { kind: "node" });
		assert.deepEqual(localMode(DAEMON, "linux"), { kind: "commands", daemon: DAEMON });
		assert.deepEqual(localMode(DAEMON, "darwin"), { kind: "commands", daemon: DAEMON });
		assert.deepEqual(localMode(DAEMON, "win32"), { kind: "commands", daemon: DAEMON });
	});

	it("is wholly the daemon under PI_ROAM_LOCAL_PI_ENV=1, on Windows too, and only for 1", () => {
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		assert.deepEqual(localMode(DAEMON, "linux"), { kind: "pi-env", daemon: DAEMON });
		assert.deepEqual(localMode(DAEMON, "win32"), { kind: "pi-env", daemon: DAEMON });
		process.env.PI_ROAM_LOCAL_PI_ENV = "true";
		assert.deepEqual(localMode(DAEMON, "linux"), { kind: "commands", daemon: DAEMON });
	});

	it("throws under the flag without a daemon, saying how to get one", () => {
		process.env.PI_ROAM_LOCAL_PI_ENV = "1";
		assert.throws(
			() => localMode(undefined, "linux"),
			/PI_ROAM_LOCAL_PI_ENV=1 needs a pi-env daemon.*PI_ROAM_PI_ENV_DAEMONS.*npm run build:daemon/,
			"the flag without a daemon throws",
		);
	});

	it("throws on Windows without a daemon, saying how to get one", () => {
		delete process.env.PI_ROAM_LOCAL_PI_ENV;
		assert.throws(
			() => localMode(undefined, "win32"),
			/on Windows needs a pi-env daemon.*PI_ROAM_PI_ENV_DAEMONS.*npm run build:daemon/,
			"Windows without a daemon throws",
		);
	});
});

/** pi-env's and Node's classes as a facet's API gives them. */
const CLASSES = {
	Connection,
	DaemonCommandsExecutionEnv,
	NodeExecutionEnv,
	RemoteExecutionEnv,
	openProcess,
};

/** Whether this machine runs Windows, where some of the cases can't show what they pin (the file's head). */
const WINDOWS = process.platform === "win32";

/** This machine's daemon, as the base finds it: the cases need one. */
function daemon(): string {
	const found = piEnvDaemons().local;
	assert.ok(
		found !== undefined,
		"no pi-env daemon: set PI_ROAM_PI_ENV_DAEMONS, or run `npm run build:daemon` in packages/env",
	);
	return found;
}

/** The parent process of the shell `env` runs a command in: this process, or the daemon. */
async function parentOf(env: ExecutionEnv): Promise<number> {
	const output: string[] = [];
	const ran = await env.exec("echo $PPID", { onOutput: (text) => output.push(text) }, context);
	assert.ok(ran.ok && ran.value.exitCode === 0);
	return Number(output.join("").trim());
}

describe("This device's environments with the daemon's commands", () => {
	let dir: string;
	let envs: ThisDeviceEnvs | undefined;

	beforeEach(async () => {
		dir = await realpath(await mkdtemp(join(tmpdir(), "p4-local-mode-")));
	});

	afterEach(async () => {
		envs?.close();
		envs = undefined;
		await rm(dir, { recursive: true, force: true });
	});

	it("run commands in the daemon, read files on Node, and list through the daemon", async () => {
		envs = thisDeviceEnvs({ kind: "commands", daemon: daemon() }, CLASSES);
		await envs.ready(undefined);
		const env = envs.at(dir);
		assert.ok(env instanceof DaemonCommandsExecutionEnv, "Node's files, the daemon's commands");
		if (!WINDOWS) assert.notEqual(await parentOf(env), process.pid, "a command runs under the daemon");
		assert.ok((await env.writeFile("a.txt", "a", context)).ok);
		const listed = await env.listFiles!(dir, {}, context);
		assert.ok(listed.ok);
		assert.deepEqual(
			listed.value.entries.map(({ path }) => path),
			["a.txt"],
		);
	});

	it("run string commands in the terminal profile given, else in the machine's shell for commands", async () => {
		envs = thisDeviceEnvs({ kind: "commands", daemon: daemon() }, CLASSES);
		await envs.ready(undefined);
		const { execution } = await listTerminalProfiles(envs.connection!);
		const echo = async (profile: string | undefined) => {
			const output: string[] = [];
			// Both shell families run this line: a POSIX shell prints its program, PowerShell an empty line.
			const ran = await envs!.at(dir, profile).exec("echo $0", { onOutput: (text) => output.push(text) }, context);
			return ran.ok ? { output: output.join("").trim() } : { failed: ran.error.code };
		};
		assert.deepEqual(await echo(undefined), await echo(execution), "no profile: the machine's shell for commands");
		// A profile the machine doesn't list reaches the daemon, which refuses it: the profile given is the one asked.
		assert.deepEqual(await echo(join(dir, "no-such-shell")), { failed: "shell_unavailable" }, "the profile runs it");
	});

	it("are ready once the daemon answered: one that can't start refuses them", { skip: WINDOWS }, async () => {
		const script = join(dir, "daemons", "pi-env");
		await mkdir(join(script, ".."));
		await writeFile(script, "#!/bin/sh\nexit 3\n");
		await chmod(script, 0o755);
		envs = thisDeviceEnvs({ kind: "commands", daemon: script }, CLASSES);
		await assert.rejects(
			envs.ready(undefined),
			/exited with code 3 before it was ready/,
			"a daemon that can't start refuses them",
		);
	});
});

describe("This device's environments on Windows", { skip: !WINDOWS }, () => {
	it("refuse the mode that runs commands on Node", () => {
		assert.throws(
			() => thisDeviceEnvs({ kind: "node" }, CLASSES),
			/on Windows runs commands and programs only through pi-env's daemon/,
			"mode node refused on Windows",
		);
	});
});
