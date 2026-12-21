// A password host's master connection (`master.ts`): it stays in the foreground under the pid the server tracks,
// whatever the server user's configuration sets (`ssh -G`: no `ControlPersist`, no fork after authentication, no
// session, stdin kept); a master that exits 0 before its socket went to the background, and says so in plain words
// (never "ssh exited 0"); a socket alone isn't ready, only a master answering `-O check` is; and a master whose
// registration fails is ended at once. The stand-in `ssh` programs here are shell scripts on a `PATH` of their own.

import assert from "node:assert/strict";
import type { ChildProcess } from "node:child_process";
import { execFileSync } from "node:child_process";
import { chmod, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { MasterBackgrounded, masterArguments, startMaster } from "../master.ts";
import { problemOf } from "../problems.ts";

let dir: string;
let path: string | undefined;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-master-"));
	path = process.env.PATH;
});

afterEach(async () => {
	process.env.PATH = path;
	await rm(dir, { recursive: true, force: true });
});

/** A target at the loopback, its known hosts in the test's folder. */
function target(configFile?: string) {
	return {
		host: "box",
		knownHostsFile: join(dir, "known_hosts"),
		hostKeyAlias: "pi-roam-ssh-test",
		...(configFile === undefined ? {} : { configFile }),
	};
}

/** Puts a stand-in `ssh` running `script` first on the `PATH`. */
async function standIn(script: string): Promise<void> {
	await writeFile(join(dir, "ssh"), `#!/bin/sh\n${script}\n`);
	await chmod(join(dir, "ssh"), 0o755);
	process.env.PATH = `${dir}:${path}`;
}

/** The control path a master's arguments name (`ControlPath="…"`), for a stand-in to make. */
const MAKE_SOCKET = `for arg in "$@"; do case "$arg" in ControlPath=*) p=\${arg#ControlPath=}; p=\${p#\\"}; touch "\${p%\\"}";; esac; done`;

describe("a master's options", () => {
	it("keep it in the foreground whatever the configuration says (ssh -G)", async () => {
		const config = join(dir, "config");
		await writeFile(
			config,
			[
				"Host box",
				"  ControlPersist yes",
				"  ForkAfterAuthentication yes",
				"  StdinNull yes",
				"  SessionType default",
				"",
			].join("\n"),
		);
		const printed = execFileSync("ssh", ["-G", ...masterArguments(target(config), join(dir, "m"))], {
			encoding: "utf8",
		});
		const option = (name: string) =>
			printed
				.split("\n")
				.find((line) => line.startsWith(`${name} `))
				?.slice(name.length + 1);
		assert.deepEqual(
			{
				controlpersist: option("controlpersist"),
				forkafterauthentication: option("forkafterauthentication"),
				stdinnull: option("stdinnull"),
				sessiontype: option("sessiontype"),
				exitonforwardfailure: option("exitonforwardfailure"),
				preferredauthentications: option("preferredauthentications"),
			},
			{
				controlpersist: "no",
				forkafterauthentication: "no",
				stdinnull: "no",
				sessiontype: "none",
				exitonforwardfailure: "yes",
				preferredauthentications: "keyboard-interactive,password",
			},
			"the foreground options win over the configuration's",
		);
	});
});

describe("starting a master", () => {
	it("that exits 0 before its socket went to the background: said in plain words, never 'ssh exited 0'", async () => {
		await standIn("exit 0");
		const failed = await startMaster(target(), join(dir, "m"), {}, async () => {}).then(
			() => undefined,
			(error: unknown) => error,
		);
		assert.ok(failed instanceof MasterBackgrounded, "a master gone to the background");
		assert.equal(problemOf(failed).message.key, "backgrounded", "the plain words say it went to the background");
	});

	it("is ready only once it answers -O check, not when a socket is there", async () => {
		// The master makes its socket and waits; `-O check` says it isn't there.
		await standIn(`case "$1" in -O) exit 1;; esac\n${MAKE_SOCKET}\nexec sleep 30`);
		let child: ChildProcess | undefined;
		await assert.rejects(
			startMaster(target(), join(dir, "m"), {}, async (spawned) => {
				child = spawned;
			}),
			"a socket without a live master isn't ready",
		);
		assert.ok(child !== undefined && (child.exitCode !== null || child.signalCode !== null), "the master is ended");
	});

	it("whose registration fails is ended at once", async () => {
		await standIn("exec sleep 30");
		let child: ChildProcess | undefined;
		await assert.rejects(
			startMaster(target(), join(dir, "m"), {}, async (spawned) => {
				child = spawned;
				throw new Error("no room for its pid file");
			}),
			/no room for its pid file/,
		);
		assert.ok(
			child !== undefined && (child.exitCode !== null || child.signalCode !== null),
			"no master left running",
		);
	});
});
