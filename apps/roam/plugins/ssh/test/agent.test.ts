// Pi's private agent (`agent.ts`): a server starting after a crash stops the agent the crashed one left (its pid file)
// and replaces its socket at the same derived path; the agent's folder and pid file go when it exits, and its close is
// awaited; a key leaves it only confirmed by the agent's list, and a removal that can't be confirmed stops the agent; an
// ssh-add that exits before reading its input (a listing reads none, a missing agent) fails by its exit alone.

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { eventually } from "../../../test/until.ts";
import { Agent, type AgentPaths, agentPaths } from "../agent.ts";
import { SshHost } from "../contract.ts";
import { makeManagedKey } from "../managed-key.ts";

const BOX = ids.thing("box", SshHost);

let dataDir: string;
let paths: AgentPaths;

beforeEach(async () => {
	dataDir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-agent-"));
	paths = await agentPaths(dataDir);
});

afterEach(async () => {
	await rm(dataDir, { recursive: true, force: true });
	await rm(paths.dir, { recursive: true, force: true });
});

/** Whether process `pid` runs. */
function alive(pid: number): boolean {
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
}

/** The pid in the agent's pid file. */
async function pidOf(): Promise<number> {
	return Number.parseInt(await readFile(paths.pidFile, "utf8"), 10);
}

/** The public keys (type and key) the agent at the socket holds. */
function listed(): string[] {
	try {
		return execFileSync("ssh-add", ["-L"], {
			encoding: "utf8",
			env: { ...process.env, SSH_AUTH_SOCK: paths.socket },
			stdio: ["ignore", "pipe", "ignore"],
		})
			.split("\n")
			.filter((line) => line !== "")
			.map((line) => line.split(" ").slice(0, 2).join(" "));
	} catch {
		return [];
	}
}

describe("tied to the server", () => {
	it("stops the agent a crashed server left, from its pid file, and replaces its socket", async () => {
		await mkdir(paths.dir, { mode: 0o700 });
		const stale: ChildProcess = spawn("ssh-agent", ["-D", "-a", paths.socket], { stdio: "ignore" });
		await eventually(
			() => existsSync(paths.socket),
			(made) => made,
		);
		await mkdir(join(dataDir, "ssh"), { recursive: true });
		await writeFile(paths.pidFile, `${stale.pid}\n`);
		const agent = new Agent(paths);
		try {
			assert.equal(await agent.socket(), paths.socket, "the same derived socket");
			assert.ok(!alive(stale.pid!), "the stale agent is stopped");
			const pid = await pidOf();
			assert.ok(pid !== stale.pid && alive(pid), "the new agent's pid is kept");
			await agent.close();
			assert.ok(!alive(pid), "the close awaits the agent's end");
			assert.ok(!existsSync(paths.dir) && !existsSync(paths.pidFile), "its folder and pid file are gone");
		} finally {
			stale.kill();
			await agent.close();
		}
	});

	it("removes its folder when the agent exits", async () => {
		const agent = new Agent(paths);
		try {
			await agent.socket();
			process.kill(await pidOf());
			// The exit's cleanup removes the folder, then the pid file: both are awaited, not the folder alone.
			await eventually(
				() => existsSync(paths.dir) || existsSync(paths.pidFile),
				(there) => !there,
			);
		} finally {
			await agent.close();
		}
	});
});

describe("a key leaving the agent", () => {
	it("is confirmed by the agent's list; one that can't be confirmed stops the agent", async () => {
		const agent = new Agent(paths);
		try {
			const key = makeManagedKey("pi-roam-ssh-test");
			const blob = key.publicKey.split(" ").slice(0, 2).join(" ");
			await agent.load(BOX, key.publicKey, key.privateKey);
			assert.deepEqual(listed(), [blob]);
			await agent.remove(key.publicKey);
			assert.deepEqual(listed(), [], "the key is gone, confirmed");
			await agent.load(BOX, key.publicKey, key.privateKey);
			const pid = await pidOf();
			// The socket gone: neither the removal nor the list can be asked, so nothing confirms it.
			await rm(paths.socket);
			await agent.remove(key.publicKey);
			assert.ok(!alive(pid), "an unconfirmed removal stops the agent");
			await agent.socket();
			assert.notEqual(await pidOf(), pid, "the next need starts a new agent");
			assert.deepEqual(listed(), [], "with no key in it");
		} finally {
			await agent.close();
		}
	});
});

describe("ssh-add exiting before it reads its input", () => {
	// The lane's red (ERNDL-1770): `ssh-add -L` reads no input, so under load it exited before the empty input's write,
	// whose EPIPE went unhandled and failed the server's process.
	it("fails the load by ssh-add's own exit, the server's process unharmed", async () => {
		const agent = new Agent(paths);
		try {
			await agent.socket();
			// No agent at the socket: ssh-add exits at once, before it reads the key it was given.
			await rm(paths.socket);
			await assert.rejects(agent.load(BOX, "ssh-ed25519 AAAA", new Uint8Array(1 << 20)), /ssh-add failed/);
		} finally {
			await agent.close();
		}
	});
});
