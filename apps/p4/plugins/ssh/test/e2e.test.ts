// An SSH host end to end, over a disposable sshd on this machine (its own host key, `authorized_keys` and home; no
// root): a real p4 server and a session's worker (`testHarness`). The owner reads the host's keys (the fingerprint
// matches the host key's own) and makes the host with a key Pi makes; before its public key is authorized the host is
// unreachable and shows unavailable; once authorized, ready, and Files' path reaches it (`reachMachine`: commands run there, in
// its home), the machine picker lists it, usable, the agents working there, and the session's worker runs commands on
// it through its `MachineEnvs` entry, at the location's folder. A new address starts the server's connection over.
// Skipped where no sshd is installed or no pi-env daemon for this machine is found (`piEnvDaemons`).

import assert from "node:assert/strict";
import { type ChildProcess, execFileSync, spawn, spawnSync } from "node:child_process";
import { existsSync } from "node:fs";
import { mkdir, mkdtemp, realpath, rm, writeFile } from "node:fs/promises";
import { createServer, Socket } from "node:net";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Context,
	BACKGROUND_CONTEXT as context,
	Machines,
	type P4Principal,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import {
	type ExecutionEnv,
	MachineConnections,
	makeThing,
	piEnvDaemons,
	reachMachine,
	Things,
} from "@earendil-works/p4/v1/server";
import {
	ids,
	owner as machineOwner,
	type PagePerson,
	TEST_MODEL_PROVIDER,
	type TestHarness,
	type TestServer,
	testHarness,
	testServer,
} from "@earendil-works/p4/v1/testing";
import { MachineEnvs, withChordHost } from "@earendil-works/p4/v1/worker";
import { eventually, within } from "../../../test/until.ts";
import { SshHost, type SshHostId, SshHostKeyScan } from "../contract.ts";
import { SshStore } from "../store.ts";

const SSH = fileURLToPath(new URL("../", import.meta.url));
const ENVIRONMENTS = fileURLToPath(new URL("../../environments/", import.meta.url));

/** This machine's sshd, if one is installed. */
const SSHD = ["/usr/sbin/sshd", "/usr/bin/sshd"].find((path) => existsSync(path));

/** Why the case can't run here: no sshd, or no pi-env daemon for this machine. */
const SKIP =
	SSHD === undefined
		? "no sshd on this machine"
		: piEnvDaemons().local === undefined
			? "no pi-env daemon for this machine (npm run build:daemon in packages/env, or P4_PI_ENV_DAEMONS)"
			: false;

/** Whether this machine's OpenSSH has per-source penalties (9.8 and newer), which the case turns off. */
function hasPenalties(): boolean {
	// `ssh -V` prints `OpenSSH_<major>.<minor>…` on stderr; sshd comes from the same OpenSSH.
	const version = /OpenSSH_(\d+)\.(\d+)/.exec(spawnSync("ssh", ["-V"], { encoding: "utf8" }).stderr);
	if (version === null) return false;
	const [major, minor] = [Number(version[1]), Number(version[2])];
	return major > 9 || (major === 9 && minor >= 8);
}

let root: string;
let home: string;
let sshPort: number;
let sshd: ChildProcess | undefined;
let t: TestServer;
let h: TestHarness;
let owner: PagePerson;

before(async () => {
	if (SKIP !== false || SSHD === undefined) return;
	root = await realpath(await mkdtemp(join(tmpdir(), "p4-ssh-e2e-")));
	home = join(root, "home");
	await mkdir(home);
	sshPort = await freePort();
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", "", "-f", join(root, "host_key")]);
	await writeFile(join(root, "authorized_keys"), "");
	await writeFile(
		join(root, "sshd_config"),
		[
			`Port ${sshPort}`,
			"ListenAddress 127.0.0.1",
			`HostKey ${join(root, "host_key")}`,
			`AuthorizedKeysFile ${join(root, "authorized_keys")}`,
			`PidFile ${join(root, "sshd.pid")}`,
			"PasswordAuthentication no",
			"KbdInteractiveAuthentication no",
			"StrictModes no",
			// The case fails one login on purpose: OpenSSH's penalties would then refuse this address a while.
			...(hasPenalties() ? ["PerSourcePenalties no"] : []),
			`SetEnv HOME=${home}`,
			"",
		].join("\n"),
	);
	const server = spawn(SSHD, ["-D", "-e", "-f", join(root, "sshd_config")], { stdio: ["ignore", "ignore", "pipe"] });
	sshd = server;
	let diagnostics = "";
	server.stderr.on("data", (chunk: Buffer) => {
		diagnostics += chunk.toString("utf8");
	});
	const exited = new Promise<never>((_resolve, reject) =>
		server.once("exit", (code) => reject(new Error(`sshd exited (${code}): ${diagnostics.trim()}`))),
	);
	// An sshd that exits fails the start with what it said, rather than a wait for a port nobody opens.
	await Promise.race([listening(sshPort), exited]);
	exited.catch(() => {});
	t = await testServer({ plugins: [TEST_MODEL_PROVIDER] }, context);
	owner = await machineOwner(t, context);
	h = await testHarness(t, { plugins: [SSH, ENVIRONMENTS] }, context);
});

after(async () => {
	try {
		await h?.close(context);
	} finally {
		try {
			await t?.close(context);
		} finally {
			sshd?.kill();
			if (root !== undefined) await rm(root, { recursive: true, force: true });
		}
	}
});

describe("an SSH host", { skip: SKIP }, () => {
	it("is trusted by its fingerprint, reached by Files' path, listed by the picker and worked on by the session", async () => {
		const workspace = h.workspace;
		const scanned = await asOwner((ctx) =>
			ctx.get(SshHostKeyScan, { workspace }).then((scan) => scan.scan({ host: "127.0.0.1", port: sshPort }, ctx)),
		);
		const fingerprint = execFileSync("ssh-keygen", ["-lf", join(root, "host_key.pub")], { encoding: "utf8" }).split(
			" ",
		)[1]!;
		assert.ok(scanned.fingerprints.join("\n").includes(fingerprint), "the host key's own fingerprint is shown");
		const address = {
			host: "127.0.0.1",
			port: sshPort,
			user: userInfo().username,
			key: { kind: "managed" },
		} as const;
		const box: SshHostId = await t.host.root(async (ctx) => {
			const things = await ctx.get(Things, {});
			const by = { kind: "person", person: owner.person } as const;
			const input = { address, hostKeys: scanned.keys };
			return (await makeThing(things, SshHost, { workspace, name: "Build box", input, by }, ctx)).thing;
		}, context);

		// Its key not authorized yet: unreachable, so unavailable.
		await assert.rejects(reach(workspace, box, context));
		await statusIs(workspace, box, "unavailable");
		await asOwner(async (ctx) => {
			const machines = await ctx.get(Machines, { workspace });
			await until(
				machines.machines,
				(rows) => rows.some((row) => row.machine === box),
				within("the picker's row", ctx),
			);
		});
		const publicKey = (await (await t.host.get(SshStore, {}, context)).hosts.get(box, context))!.publicKey;
		await writeFile(join(root, "authorized_keys"), `${publicKey}\n`);

		// Files' path: the server's kept connection.
		const host = await reach(workspace, box, context);
		assert.equal(host!.platform, "posix", "the detected system's platform");
		assert.equal(await output(host!.env, ["sh", "-c", 'printf %s "$HOME"']), home);
		await statusIs(workspace, box, "ready");
		const rows = await asOwner(async (ctx) => {
			const machines = await ctx.get(Machines, { workspace });
			return until(machines.machines, (now) => now.some((row) => row.machine === box), ctx);
		});
		assert.deepEqual(
			rows.find((row) => row.machine === box),
			{ machine: box, name: "Build box", usable: true, agentsWork: true },
			"the picker lists it, usable, the agents working there",
		);

		// The session's tools: the worker's own connection, at the location's folder.
		await h.held(box, (held) => held.granted.has("work"), context);
		const entries = await h.host.registry(MachineEnvs, context);
		const entry = await until(entries, (byKind) => byKind.has(SshHost.name), within("the SSH host's entry", context));
		const env = await entry
			.get(SshHost.name)!
			.env(box, workspace, { machine: box, folder: ids.folder(home) }, withChordHost(h.host, context));
		assert.equal(await output(env, ["pwd"]), `${home}\n`, "the worker's command ran there");

		// A saved address (here the same one again) starts the server's connection over.
		await t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SshHost.contract, { workspace, thing: box });
				await ref.setAddress!({ address, hostKeys: [] }, ctx);
			},
			context,
			{ principal: ownerPrincipal() },
		);
		const again = await reach(workspace, box, context);
		assert.notEqual(again, host, "a new connection after the change");
		assert.equal(await output(again!.env, ["sh", "-c", 'printf %s "$HOME"']), home);
	});
});

/** The owner's principal. */
function ownerPrincipal(): P4Principal {
	return { kind: "person", person: owner.person, name: owner.name };
}

/** Runs `fn` as the owner on the server. */
function asOwner<T>(fn: (ctx: Parameters<Parameters<TestServer["host"]["root"]>[0]>[0]) => Promise<T>): Promise<T> {
	return t.host.root(fn, context, { principal: ownerPrincipal() });
}

/** Waits until SSH host `box` shows `status` to the owner. */
async function statusIs(workspace: WorkspaceId, box: SshHostId, status: "ready" | "unavailable"): Promise<void> {
	await asOwner(async (ctx) => {
		const ref = await ctx.get(SshHost.contract, { workspace, thing: box });
		await until(ref.status, (now) => now === status, within(`the host ${status}`, ctx));
	});
}

/** SSH host `box`'s host as the server reaches it in `workspace` (Files' path). */
async function reach(workspace: WorkspaceId, box: SshHostId, ctx: Context) {
	const keep = (await t.host.registry(MachineConnections, ctx)).value;
	return t.host.root(async (root) => reachMachine(await root.get(Things, {}), keep, workspace, box, root), ctx);
}

/** What `command` printed on `env`; a failure throws. */
async function output(env: ExecutionEnv, command: readonly string[]): Promise<string> {
	let text = "";
	const onOutput = (chunk: string) => {
		text += chunk;
	};
	const ran = await env.exec(command, { onOutput }, context);
	if (!ran.ok) throw new Error(ran.error.message);
	assert.equal(ran.value.exitCode, 0, text);
	return text;
}

/** A free TCP port on the loopback. */
function freePort(): Promise<number> {
	return new Promise((resolve) => {
		const server = createServer().listen(0, "127.0.0.1", () => {
			const { port } = server.address() as { port: number };
			server.close(() => resolve(port));
		});
	});
}

/** Waits until something listens on `port` (sshd says so through no watchable). */
async function listening(port: number): Promise<void> {
	await eventually(
		() =>
			new Promise<boolean>((resolve) => {
				const socket = new Socket();
				socket.once("connect", () => {
					socket.destroy();
					resolve(true);
				});
				socket.once("error", () => resolve(false));
				socket.connect(port, "127.0.0.1");
			}),
		(open) => open,
	);
}
