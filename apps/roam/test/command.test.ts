// The `pi-roam` command as a user runs it. Plain cases use the packed release, except for one run per command
// from source. Checkouts, restarts and edited copies always run from source. Each has a temporary home with no
// `XDG_*` variables (a Pi's files live where this system puts each kind, `piDirsIn`; the default one is `default`; a
// `--dir` Pi keeps all of it in its directory; `pi-roam paths` says where), each case with its own Pi. The command asks
// the server and its supervisor over their sockets in the data directory; the cases include what a crash leaves behind,
// a server or a session worker that does not stop (each holder killed right after its own answer), a server or
// supervisor that does not answer, a stop during a start, the stop's answer on the socket, a held take guard (the
// supervisor's named in the log), a store that fails, two starts at once and the supervisor's waits (a stop after a
// crash, none after a restart the server asked for), and `pi-roam list` as text and as the JSON programs read. The
// cases run in parallel: each has its own home, so nothing but the machine is shared. Slow cases wait out the
// supervisor's 1 s (then 2 s) after a crash or failed start, the sockets' 10 s take guard or 5 s unanswered ask, a
// stop's 1 s --wait, or SQLite's 5 s busy wait.
// roam-test: parts 6 (70 cases, a Pi or more launched in most)
// roam-test: heavy (launches a copy of Pi Roam or applies with builds: a few at once, scripts/test-plan.ts)

import assert from "node:assert/strict";
import { type ChildProcess, execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import {
	access,
	chmod,
	cp,
	mkdir,
	readdir,
	readFile,
	realpath,
	rename,
	rm,
	stat,
	symlink,
	writeFile,
} from "node:fs/promises";
import { request } from "node:http";
import { createServer, type Socket } from "node:net";
import { availableParallelism } from "node:os";
import { basename, dirname, join, relative } from "node:path";
import { DatabaseSync } from "node:sqlite";
import { describe, it as each, type TestContext } from "node:test";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/chord/context";
import { encodeSnapshot } from "@earendil-works/chord/sync";
import { processLock } from "@earendil-works/chord/workers";
import {
	type Host,
	type KindName,
	type PiRoamPrincipal,
	type ThingId,
	until,
	withTicks,
} from "@earendil-works/pi-roam/v1";
import { BackupKind } from "@earendil-works/pi-roam/v1/backup";
import { ThisDevice } from "@earendil-works/pi-roam/v1/environments";
import {
	FileSystemSyncRemote,
	NodeExecutionEnv,
	OneThing,
	ServerRuntime,
	Things,
} from "@earendil-works/pi-roam/v1/server";
import { testServer, within } from "@earendil-works/pi-roam/v1/testing";
import { FAILED_STARTS, RESTART_EXIT, serverLog } from "../src/files.ts";
import { COMMAND, filesOf, SUPERVISOR } from "../src/install.ts";
import { pipeOf } from "../src/local-pipe.ts";
import { ASK_MS, askServer, exchange, serverSocket, supervisorSocket, takeSocket } from "../src/local-socket.ts";
import { lastStartFailure } from "../src/start-result.ts";
import { ThingsStore } from "../src/things/contract.server.ts";
import { copyApp } from "./copied.ts";
import { packed } from "./packed.ts";
import { npmRegistry } from "./plugin-sources/npm-registry.ts";
import { folders } from "./plugin-sources/sources-server.ts";
import { storeWithWriter } from "./store-with-writer.ts";
import { supervisedPi } from "./supervised.ts";
import {
	alive,
	envWithHome,
	homeEnv,
	launchPi,
	manifestOf,
	OTHER_ADDRESS,
	PROBE,
	piDirsIn,
	pisDirsIn,
	REQUIRED_BUILT_INS,
	startOf,
	statusAt,
	temporaryHome,
	written,
} from "./support.ts";
import { inParts } from "./test-part.ts";
import { eventually } from "./until.ts";

const it = inParts(each);

const run = promisify(execFile);

/** What `pi-roam` printed and its exit code. */
type Ran = { readonly code: number; readonly out: string };

/** The status of the owner link's post of `token` to `address`:`port` as the page at `https://<host>` sends it. */
function ownerPost(address: string, port: number, host: string, token: string): Promise<string> {
	return new Promise((resolve, reject) => {
		const headers = { host, origin: `https://${host}`, "content-type": "application/json" };
		const path = "/_pi-roam/sign-in/owner/";
		const sent = request({ host: address, port, path, method: "POST", headers }, (answer) => {
			answer.resume();
			resolve(String(answer.statusCode));
		});
		sent.on("error", reject);
		sent.end(JSON.stringify({ token }));
	});
}

/**
 * A temporary home for the case `t`, removed after it with every Pi the case left running stopped: `roam(...args)` runs
 * the command with it, `pids()` reads the default Pi's server, supervisor and worker pids from `pi-roam status`. Every
 * process `pids()` named is killed after the case too, if it is still the same process (its start time): a case that
 * failed (or a mutated server that does not obey `pi-roam stop`) leaves nothing behind, and no other process is hit.
 */
async function homeOf(t: TestContext, layout: "source" | "release" = "source") {
	// The mutation runner edits a source copy for each rule; it has no shared release.
	const command =
		layout === "release" && process.env.PI_ROAM_TEST_JOB !== undefined
			? filesOf(join(await packed(), "dist", "main.js")).command
			: COMMAND;
	const home = await temporaryHome("pi-roam-home-");
	const env = envWithHome(home);
	const roam = async (...args: string[]): Promise<Ran> => {
		try {
			const { stdout } = await run(process.execPath, [...command, ...args], { env, timeout: 60_000 });
			return { code: 0, out: stdout };
		} catch (error) {
			const failed = error as { readonly code?: number; readonly stdout?: string; readonly stderr?: string };
			return { code: failed.code ?? 1, out: `${failed.stdout ?? ""}${failed.stderr ?? ""}` };
		}
	};
	/** Each process `pids()` named, by pid, with its start time then. */
	const seen = new Map<number, string>();
	t.after(async () => {
		// A stop launches the whole command. A Pi can be running only with a socket (on Windows a pipe,
		// so check only the directory). Check both: the supervisor stays up between server starts.
		for (const name of ["default", "two", "other"]) {
			const dir = piDirsIn(home, name).data;
			if (
				process.platform === "win32"
					? existsSync(dir)
					: existsSync(serverSocket(dir)) || existsSync(supervisorSocket(dir))
			) {
				await roam("stop", "--pi", name, "--wait", "1");
			}
		}
		for (const [pid, started] of seen) {
			if ((await startOf(pid)) !== started) continue;
			process.kill(pid, "SIGCONT");
			process.kill(pid, "SIGKILL");
		}
		await rm(home, { recursive: true, force: true });
	});
	const pids = async (after?: number) => {
		// Wait for a replacement on the socket, not by launching a command per poll. Still check what `pi-roam status`
		// says.
		if (after !== undefined)
			await eventually(
				() => runningOn(dataDir),
				(pid) => pid !== undefined && pid !== after,
			);
		const { out } = await roam("status");
		const pid = /^\s+pid\s+(\d+)$/m.exec(out)?.[1];
		assert.ok(pid !== undefined, out);
		if (after !== undefined) assert.notEqual(Number(pid), after, out);
		const supervisor = /^\s+supervisor\s+(\d+)$/m.exec(out)?.[1];
		const workers = /^\s+workers\s+([\d ]+)$/m.exec(out)?.[1]?.split(" ").map(Number) ?? [];
		const found = {
			pid: Number(pid),
			supervisor: supervisor === undefined ? undefined : Number(supervisor),
			workers,
		};
		for (const one of [found.pid, found.supervisor ?? found.pid, ...workers]) {
			const started = await startOf(one);
			if (started !== undefined && !seen.has(one)) seen.set(one, started);
		}
		return found;
	};
	const { data: dataDir, config: configDir, state } = piDirsIn(home);
	const log = serverLog(state);
	/** Puts the probe into the default Pi's user root, before its first start: its commands start a worker, commit. */
	const withProbe = async () => {
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await cp(PROBE, join(configDir, "plugins", "probe"), { recursive: true });
	};
	return { home, roam, pids, withProbe, env, dataDir, configDir, log };
}

/** A kill frees the sockets before the system necessarily reaps both processes. */
async function reaped(server: number, supervisor: number): Promise<void> {
	await eventually(
		async () => alive(server) || alive(supervisor),
		(lives) => !lives,
	);
}

/** The pid of the server running on the data directory `dir`, if one does. */
async function runningOn(dir: string): Promise<number | undefined> {
	const reply = await askServer(dir, { kind: "status" }, ASK_MS);
	return reply.kind === "answered" && reply.answer.kind === "running" ? reply.answer.pid : undefined;
}

/**
 * A foreground `pi-roam server` on the default Pi of `home`, killed after the case `t` (continued first if stopped).
 */
async function foreground(t: TestContext, home: { readonly env: NodeJS.ProcessEnv; readonly dataDir: string }) {
	const launched = await launchPi(COMMAND, "default", home.dataDir, home.env);
	t.after(() => {
		launched.kill("SIGCONT");
		launched.kill("SIGKILL");
	});
	return launched;
}

/**
 * Runs a supervisor whose server's first start crashes after it listened (the next ones run until a `SIGTERM`, as
 * Pi Roam's server does), asks it to stop once its log matches `seen`, and checks the end state whichever way the stop
 * and the restart interleaved: the supervisor exits 0, every server it started is gone, both sockets are free, and no
 * server started after the stop was answered.
 */
async function stoppedAfterCrash(t: TestContext, seen: RegExp): Promise<void> {
	const { home } = await homeOf(t);
	const dataDir = join(home, "supervised");
	await mkdir(dataDir, { mode: 0o700 });
	const crashed = join(home, "crashed");
	const server = [
		"-e",
		`const fs = require("node:fs");
		const first = !fs.existsSync(${JSON.stringify(crashed)});
		if (first) fs.writeFileSync(${JSON.stringify(crashed)}, "");
		process.on("SIGTERM", () => process.exit(0));
		process.send({ kind: "listening", port: 1 }, () => first && process.exit(1));
		setInterval(() => {}, 1000);`,
	];
	const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
	t.after(() => supervisor.kill("SIGKILL"));
	const exited = new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
	const log = join(dataDir, "logs", "server.log");
	await eventually(
		() => readFile(log, "utf8"),
		(text) => seen.test(text),
	);
	const reply = await exchange(supervisorSocket(dataDir), { kind: "stop" });
	const answered = Date.now();
	assert.deepEqual(reply, { kind: "answered", answer: { kind: "stopping" } });
	assert.equal(await exited, 0);
	const starts = [...(await readFile(log, "utf8")).matchAll(/^(\S+) supervisor: the server starts \(pid (\d+)\)$/gm)];
	const pids = starts.map(([, , pid]) => Number(pid));
	t.after(() => {
		for (const pid of pids) if (alive(pid)) process.kill(pid, "SIGKILL");
	});
	assert.ok(starts.length >= 1);
	for (const [line, at] of starts) assert.ok(Date.parse(at!) <= answered, `started after the stop: ${line}`);
	for (const pid of pids) assert.ok(!alive(pid), `server ${pid} still runs`);
	for (const path of [supervisorSocket(dataDir), serverSocket(dataDir)]) {
		assert.deepEqual(await exchange(path, { kind: "status" }), { kind: "none" }, path);
	}
}

/** Pi `pi`'s one thing of kind `kind`, once it is made (a seeded thing). */
async function oneOf(pi: { readonly host: Host<PiRoamPrincipal> }, kind: KindName): Promise<ThingId> {
	const one = await pi.host.get(OneThing, { kind }, context);
	try {
		return await until(one.thing, (thing) => thing !== "", within(`the one ${kind}`, context));
	} finally {
		one.release();
	}
}

/** A real Pi backed up to `folder` (its server store: the index), then gone; its backup device. */
async function backedUpTo(folder: string): Promise<string> {
	await mkdir(folder, { recursive: true });
	const old = await testServer({ plugins: [] }, context);
	try {
		const pi = await (await old.host.get(Things, {}, context)).pi({}, context);
		const machine = await oneOf(old, ThisDevice.name);
		const { person, name } = await (await old.host.get(ThingsStore, {}, context)).machineOwner({}, context);
		const client = await old.client({ kind: "person", person, name }, context);
		let target: string;
		try {
			const thing = await oneOf(old, BackupKind.name);
			const manage = withTicks(await client.get(BackupKind.contract, { workspace: pi, thing }, context), "manage");
			assert.ok(manage !== undefined, "the owner manages the backup");
			await manage.setTarget({ type: "folder", settings: { machine, path: folder } }, context);
			await manage.setEnabled(true, context);
			target = manage.target.value!.target;
		} finally {
			await client.close(context);
		}
		const store = (await old.host.registry(ServerRuntime, context)).value.store;
		// The server store's bookmark at the target, `server-<device>.json`: the backup's device names it.
		const targetDir = join(old.dataDir, "backup", target);
		const bookmark = await eventually(
			async () => (await readdir(targetDir)).find((file) => /^server-.+\.json$/.test(file)),
			(file) => file !== undefined,
		);
		await eventually(
			async () => JSON.parse(await readFile(join(targetDir, bookmark!), "utf8").catch(() => "{}")).syncedHead,
			(head) => head === store.lastSeq,
		);
		return bookmark!.slice("server-".length, -".json".length);
	} finally {
		await old.close(context);
	}
}

/** `pi-roam ...args` with `env`, `input` written to its stdin: what it printed and its exit code. */
async function withInput(args: readonly string[], env: NodeJS.ProcessEnv, input: string): Promise<Ran> {
	const child = spawn(process.execPath, [...COMMAND, ...args], { env, stdio: ["pipe", "pipe", "pipe"] });
	let out = "";
	child.stdout.on("data", (chunk: Buffer) => {
		out += chunk.toString();
	});
	child.stderr.on("data", (chunk: Buffer) => {
		out += chunk.toString();
	});
	child.stdin.end(input);
	const code = await new Promise<number>((done) => child.once("exit", (exit) => done(exit ?? 1)));
	return { code, out };
}

/** The real supervisor with stand-ins as its server processes. */
function supervisorCases() {
	it("starts a server that asked to restart again at once, as no crash", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "restarting");
		await mkdir(dataDir, { mode: 0o700 });
		const asked = join(home, "asked");
		// A stand-in server: it listens, and the first one asks to restart (exits `RESTART_EXIT`); the next one runs.
		const server = [
			"-e",
			`const fs = require("node:fs");
			const first = !fs.existsSync(${JSON.stringify(asked)});
			if (first) fs.writeFileSync(${JSON.stringify(asked)}, "");
			process.on("SIGTERM", () => process.exit(0));
			process.send({ kind: "listening", port: 1 }, () => first && process.exit(${RESTART_EXIT}));
			setInterval(() => {}, 1000);`,
		];
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => supervisor.kill("SIGKILL"));
		const exited = new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
		const text = await eventually(
			() => readFile(join(dataDir, "logs", "server.log"), "utf8").catch(() => ""),
			(now) => [...now.matchAll(/the server starts/g)].length === 2,
		);
		assert.match(text, /the server restarts/, "the supervisor says the server restarts");
		// A crash's wait says "starting it again in …": a restart has none.
		assert.doesNotMatch(text, /starting it again in/, "a restart the server asked for waits for nothing");
		await exchange(supervisorSocket(dataDir), { kind: "stop" });
		assert.equal(await exited, 0);
	});

	it("ends at a first start that exits as a restart before it served: only a serving server asks for one", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "early-restart");
		await mkdir(dataDir, { mode: 0o700 });
		// A second start would end at once: a supervisor that started the server again ends too, and leaves nothing.
		const server = standIn(home, [`process.exit(${RESTART_EXIT});`, "process.exit(0);"]);
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => supervisor.kill("SIGKILL"));
		const code = await new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
		const log = await readFile(join(dataDir, "logs", "server.log"), "utf8");
		assert.equal([...log.matchAll(/the server starts/g)].length, 1, "one start, not started again at once");
		assert.equal(code, RESTART_EXIT, "it ends with the start's exit");
	});

	it("starts a server that died before it served again, bounded, once a start served, and hands it the failed starts (slow)", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "failing");
		await mkdir(dataDir, { mode: 0o700 });
		const handed = join(home, "handed.json");
		// A stand-in server: the first start serves and asks to restart; the next two die before they serve (a checkout
		// that does not load); the fourth writes the failed starts it was handed and serves.
		const server = standIn(home, [
			`process.send({ kind: "listening", port: 1 }, () => process.exit(${RESTART_EXIT}));`,
			"process.exit(1);",
			"process.exit(1);",
			`fs.writeFileSync(${JSON.stringify(handed)}, process.env.${FAILED_STARTS} ?? "none");
			process.send({ kind: "listening", port: 1 });`,
		]);
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => supervisor.kill("SIGKILL"));
		const exited = new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
		const failed = JSON.parse(
			await Promise.race([
				eventually(
					() => readFile(handed, "utf8").catch(() => ""),
					(text) => text !== "",
				),
				exited.then((code) => assert.fail(`the supervisor ended (${code}) instead of starting the server again`)),
			]),
		);
		assert.deepEqual(
			failed.map(({ exit }: { exit: string }) => exit),
			["exit 1", "exit 1"],
			"the serving start got the two failed ones",
		);
		const log = await readFile(join(dataDir, "logs", "server.log"), "utf8");
		const tries = [...log.matchAll(/died before it served \(exit 1\); starting it again in (\d+) ms \((\d) of 5\)/g)];
		assert.deepEqual(
			tries.map(([, wait, of]) => [Number(wait), Number(of)]),
			[
				[1000, 1],
				[2000, 2],
			],
		);
		await exchange(supervisorSocket(dataDir), { kind: "stop" });
		assert.equal(await exited, 0);
	});

	it("keeps a start's reported failure in the state folder when it gives up, and removes it once a start listens", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "refused");
		await mkdir(dataDir, { mode: 0o700 });
		const failure = { code: "config", problems: [{ path: "/etc/pi/pi.json", at: "/radius", text: "not supported" }] };
		// A stand-in server: the first start reports why it failed and exits; the next one listens.
		const server = standIn(home, [
			`process.send({ kind: "start-failed", failure: ${JSON.stringify(failure)} }, () => process.exit(1));`,
			'process.send({ kind: "listening", port: 1 });',
		]);
		const first = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => first.kill("SIGKILL"));
		assert.equal(await new Promise((resolve) => first.once("exit", resolve)), 1, "no start served: it ends");
		assert.deepEqual((await lastStartFailure(dataDir))?.failure, failure, "kept before the supervisor ended");
		const second = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => second.kill("SIGKILL"));
		const exited = new Promise<number | null>((resolve) => second.once("exit", resolve));
		await eventually(
			() => lastStartFailure(dataDir),
			(kept) => kept === undefined,
		);
		await exchange(supervisorSocket(dataDir), { kind: "stop" });
		assert.equal(await exited, 0);
	});

	it("counts only a server's listening message as served", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "unsaid");
		await mkdir(dataDir, { mode: 0o700 });
		// A stand-in server that sends another message, then dies: no start served, so the supervisor ends.
		const server = standIn(home, ['process.send("listening", () => process.exit(1));']);
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => supervisor.kill("SIGKILL"));
		const log = join(dataDir, "logs", "server.log");
		// Counted as served, the start's death would be a crash, started again: the log would say so, the supervisor stay.
		let code: number | null | undefined;
		supervisor.once("exit", (exited) => {
			code = exited;
		});
		const seen = await eventually(
			async () => ({ code, text: await readFile(log, "utf8").catch(() => "") }),
			({ code, text }) => code !== undefined || /starting it again/.test(text),
		);
		assert.equal(seen.code, 1, "an old-style message is no listen");
		const text = await readFile(log, "utf8");
		assert.equal([...text.matchAll(/the server starts/g)].length, 1, "started once, not again as a crash");
	});

	it("gives up after five tries of a start that dies before it serves, and ends", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "giving-up");
		await mkdir(dataDir, { mode: 0o700 });
		// Short first delay: the case above checks the real waits, this one the count and exit code.
		const entry = fileURLToPath(new URL("./quick-supervisor.ts", import.meta.url));
		const server = standIn(home, [
			`process.send({ kind: "listening", port: 1 }, () => process.exit(${RESTART_EXIT}));`,
			// The same exit before listening counts against the bound, like the other failed starts.
			`process.exit(${RESTART_EXIT});`,
			"process.exit(3);",
		]);
		const supervisor = spawn(process.execPath, ["--conditions=source", entry, dataDir, ...server], {
			stdio: "ignore",
		});
		t.after(() => supervisor.kill("SIGKILL"));
		const exited = new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
		const starts = (text: string) => [...text.matchAll(/the server starts/g)].length;
		// Given up, or an eighth start: one more than the bound.
		const log = await eventually(
			() => readFile(join(dataDir, "logs", "server.log"), "utf8").catch(() => ""),
			(text) => /giving up/.test(text) || starts(text) > 7,
		);
		assert.equal(starts(log), 7, "the first, the restart's and five tries, no more");
		assert.match(log, /died before it served \(exit 75\); starting it again in \d+ ms \(1 of 5\)/);
		assert.match(log, /died before it served 6 times in a row; giving up/);
		assert.equal(await exited, 3, "it ends with the last start's exit");
	});
}

/**
 * Node's arguments of a stand-in server whose `n`th start (counted in a file in `home`) runs `starts[n]`, the last one
 * for every start after (`fs` is `node:fs`); one that serves runs until a `SIGTERM`.
 */
function standIn(home: string, starts: readonly string[]): string[] {
	const count = join(home, "starts");
	return [
		"-e",
		`const fs = require("node:fs");
		const n = fs.existsSync(${JSON.stringify(count)}) ? Number(fs.readFileSync(${JSON.stringify(count)}, "utf8")) : 0;
		fs.writeFileSync(${JSON.stringify(count)}, String(n + 1));
		process.on("SIGTERM", () => process.exit(0));
		setInterval(() => {}, 1000);
		switch (Math.min(n, ${starts.length - 1})) {
			${starts.map((code, at) => `case ${at}: { ${code} break; }`).join("\n")}
		}`,
	];
}

// Each start builds plugins in a real server. Starting them all at once on a four-CPU runner ran past the command's
// 30 s start limit. Allow two CPUs per case, at least two cases to overlap waits, in each job (slow and ordinary).
const concurrency = Math.max(2, Math.floor(availableParallelism() / 2));

describe("the pi-roam command", { concurrency }, () => {
	describe("the supervisor", { concurrency }, supervisorCases);

	it("starts a Pi in the background once, says its port and a fresh owner link (the sign-in plugin's), says it runs, and stops it", async (t) => {
		const { roam } = await homeOf(t);
		const first = await roam("--port", "0");
		assert.equal(first.code, 0, first.out);
		const port =
			/^Pi Roam on .*, port (\d+)\. Open (http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+)$/m.exec(
				first.out,
			);
		assert.ok(port !== null, first.out);
		// A second start finds it running: the same port, and a new owner link.
		const second = await roam();
		const again = new RegExp(`port ${port[1]}\\. Open (\\S+)$`, "m").exec(second.out);
		assert.ok(again !== null, second.out);
		assert.notEqual(again[1], port[2]);
		const status = await roam("status", "--pi", "default");
		assert.equal(status.code, 0);
		assert.match(status.out, /running/);
		assert.match(status.out, new RegExp(`port\\s+${port[1]}`));
		assert.match(status.out, /version\s+\d/);
		// A Pi first started with `--port` is listed (its data folder holds the server's), keeping no port.
		assert.match((await roam("list")).out, new RegExp(`default\\s+running\\s+${port[1]}`));
		assert.equal((await roam("stop")).out.trim(), "stopped");
		const after = await roam("status");
		assert.equal(after.code, 1);
		assert.match(after.out, /not running/);
	});

	it("gets into a Pi with `pi-roam login`: starts it, a fresh link each time, a flag wanted without a terminal", async (t) => {
		const { roam } = await homeOf(t);
		const link = /^Open (http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+)$/m;
		const stopped = await roam("logout");
		assert.deepEqual([stopped.code, /not running/.test(stopped.out)], [1, true], "logout starts no Pi");
		const first = await roam("login", "--link", "--port", "0");
		assert.equal(first.code, 0, first.out);
		const second = await roam("login", "--link");
		assert.equal(second.code, 0, second.out);
		const firstLink = link.exec(first.out)?.[1];
		const secondLink = link.exec(second.out)?.[1];
		assert.ok(firstLink, first.out);
		assert.ok(secondLink, second.out);
		assert.notEqual(secondLink, firstLink);
		const unsaid = await roam("login");
		assert.deepEqual([unsaid.code, /add --radius/.test(unsaid.out)], [1, true], unsaid.out);
		assert.equal((await roam("logout")).out, "Not signed in to Radius.\n");
		assert.equal((await roam("login", "--link", "--radius")).code, 2, "one way");
		assert.equal((await roam("status", "--link")).code, 2, "--link is login's only");
	});

	it("keeps a named Pi's port across starts, lists the Pis and restarts one", async (t) => {
		const { home, roam } = await homeOf(t);
		const started = await roam("--pi", "two");
		assert.equal(started.code, 0, started.out);
		const port = /port (\d+)\. Open \S+$/m.exec(started.out)?.[1];
		assert.ok(port !== undefined);
		// The port it picked is kept in its data folder before it says it listens; nothing is written into its config.
		const kept = JSON.parse(await readFile(join(piDirsIn(home, "two").data, "port.json"), "utf8")) as {
			port?: number;
		};
		assert.equal(String(kept.port), port);
		await assert.rejects(access(join(piDirsIn(home, "two").config, "pi.json")), "no pi.json is written");
		const list = await roam("list");
		assert.match(list.out, new RegExp(`two\\s+running\\s+${port}`));
		const restarted = await roam("restart", "--pi", "two");
		assert.equal(restarted.code, 0, restarted.out);
		assert.match(restarted.out, new RegExp(`port ${port}\\. Open \\S+$`, "m"));
		await roam("stop", "--pi", "two");
		assert.match((await roam("list")).out, new RegExp(`two\\s+stopped\\s+${port}`));
	});

	it("starts a --dir Pi in the background with all of it in its directory, its log there too, and stops it", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const dir = join(home, "elsewhere");
		// Stopped before the home's own cleanup removes the home, which runs first.
		try {
			const started = await roam("--dir", dir, "--port", "0");
			assert.equal(started.code, 0, started.out);
			assert.match((await roam("status", "--dir", dir)).out, /^running$/m);
			assert.match(await readFile(join(dir, "logs", "server.log"), "utf8"), /supervisor: the server starts/);
			await access(join(dir, "server", "store.sqlite"));
			await assert.rejects(access(join(dir, "pi.json")), "a start writes no config");
			await assert.rejects(access(join(dir, "port.json")), "a start with --port keeps no port");
			await assert.rejects(access(pisDirsIn(home).data));
			assert.equal((await roam("stop", "--dir", dir)).out.trim(), "stopped");
		} finally {
			await roam("stop", "--dir", dir, "--wait", "1");
		}
	});

	it("restarts a crashed server on the directories its start resolved, also once a link to them leads elsewhere (slow)", async (t) => {
		const { home, roam } = await homeOf(t);
		const [first, second] = [join(home, "first"), join(home, "second")];
		for (const dir of [first, second]) await mkdir(dir, { mode: 0o700 });
		// The data directories' base (`~/.local/share`, `~/Library/Application Support`), a link.
		const base = dirname(dirname(pisDirsIn(home).data));
		const inBase = relative(base, piDirsIn(home).data);
		await mkdir(dirname(base), { recursive: true });
		await symlink(first, base);
		const [dataDir, elsewhere] = [join(first, inBase), join(second, inBase)];
		try {
			assert.equal((await roam("--port", "0")).code, 0);
			const pid = await runningOn(dataDir);
			await rm(base);
			await symlink(second, base);
			process.kill(pid!, "SIGKILL");
			const [here, there] = await eventually(
				async () => [await runningOn(dataDir), await runningOn(elsewhere)],
				([here, there]) => (here !== undefined && here !== pid) || there !== undefined,
			);
			assert.ok(
				here !== undefined && there === undefined,
				"the restarted server opened the directories its start resolved",
			);
		} finally {
			// Stopped by its data directories: the home's own stop follows the link elsewhere by now.
			for (const dir of [dataDir, elsewhere]) await roam("stop", "--dir", dir, "--wait", "1");
		}
	});

	it("loads the plugins of its own plugin root and of the family folder's, a plugin of one name from its own", async (t) => {
		const { home, roam, dataDir } = await homeOf(t, "release");
		// Spelled out, not taken from `PiDirs.plugins`: their order is what this case checks.
		const own = join(piDirsIn(home).config, "plugins");
		const family = join(home, ".config", "pi", "plugins");
		// A plugin `<folder>` answering `where` to its command `<folder>.where`, in the plugin root `root`.
		const plugin = async (root: string, folder: string, where: string) => {
			await written(join(root, folder, "plugin.json"), manifestOf(`roam-test-${folder}`));
			await written(
				join(root, folder, "server.ts"),
				`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("roam-test-${folder}").id("where"), (self) => {
		self.contribute(ServerCommands, { name: "${folder}.where", run: async () => "${where}" });
	});
});
`,
			);
		};
		await plugin(own, "both", "own");
		await plugin(family, "both", "family");
		await plugin(family, "family", "family");
		// The command `family.problems`: the paths of the discovery's problems, as the Plugins page lists them.
		await written(join(family, "problems", "plugin.json"), manifestOf("roam-test-problems"));
		await written(
			join(family, "problems", "server.ts"),
			`import { contribute, defineFacet, plugin } from "@earendil-works/pi-roam/v1";
import { ServerCommands, ServerRuntime } from "@earendil-works/pi-roam/v1/server";

export default defineFacet((host) => {
	contribute(host, plugin("roam-test-problems").id("problems"), (self) => {
		const runtime = self.registry(ServerRuntime);
		self.contribute(ServerCommands, {
			name: "family.problems",
			run: async (ctx) => {
				const attached = await runtime.value.plugins.discovery({ advance: () => {}, end: () => {} }, ctx);
				attached?.detach();
				return attached?.value.problems.map(({ path }) => path) ?? null;
			},
		});
	});
});
`,
		);
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		const answers: Record<string, unknown> = {};
		for (const folder of ["both", "family"]) {
			const reply = await askServer(dataDir, { kind: "command", name: `${folder}.where` }, ASK_MS);
			assert.ok(
				reply.kind === "answered" && reply.answer.kind === "answer",
				`${folder}.where unserved: ${JSON.stringify(reply)}`,
			);
			answers[folder] = reply.answer.value;
		}
		const expected = { both: "own", family: "family" };
		assert.deepEqual(answers, expected, "each command answers from the most specific folder holding its plugin");
		const problems = await askServer(dataDir, { kind: "command", name: "family.problems" }, ASK_MS);
		assert.deepEqual(
			problems,
			{ kind: "answered", answer: { kind: "answer", value: [] } },
			"the family's copy of both is shadowed: no problem the Plugins page would list as not loaded",
		);
		// The Pi's own copy gone, an apply loads the family folder's in its place.
		await rm(join(own, "both"), { recursive: true });
		const applied = await roam("apply");
		assert.equal(applied.code, 0, applied.out);
		const after = await askServer(dataDir, { kind: "command", name: "both.where" }, ASK_MS);
		assert.deepEqual(after, { kind: "answered", answer: { kind: "answer", value: "family" } });
	});

	it("starts with a plugin of its own that fails, saying it fails by its manifest's name with the log, in status too, and no more once fixed and applied", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const own = join(piDirsIn(home).config, "plugins");
		// Its folder's name unlike its manifest's: the line names the manifest's.
		await written(join(own, "broken-folder", "plugin.json"), manifestOf("roam-test-broken"));
		const facet = join(own, "broken-folder", "server.ts");
		await written(facet, 'throw new Error("broken at evaluation");\nexport default {};\n');
		const line = `failing: roam-test-broken (the Plugins page, or ${serverLog(piDirsIn(home).state)})`;
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		assert.ok(started.out.includes(line), started.out);
		const status = await roam("status");
		assert.match(status.out, /^\s+failing\s+roam-test-broken \(the Plugins page, or /m, status.out);
		await written(
			facet,
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
		);
		const applied = await roam("apply");
		assert.equal(applied.code, 0, applied.out);
		const fixed = await roam("status");
		assert.ok(!fixed.out.includes("failing"), fixed.out);
	});

	// Astra, review of the config paths: under umask 000 the server made the shared plugin root 0777, and every other
	// Pi's start then refused it.
	it("makes a missing plugin root private under the user's own folder, whatever the umask", async (t) => {
		const { home, roam, env } = await homeOf(t);
		// The family folder is the person's: a missing root is made only below a folder of theirs that exists.
		await mkdir(join(home, ".config", "pi"), { recursive: true, mode: 0o700 });
		const started = await run(
			"/bin/sh",
			["-c", 'umask 000; exec "$0" "$@"', process.execPath, ...COMMAND, "--port", "0"],
			{
				env,
				timeout: 60_000,
			},
		);
		assert.match(started.stdout, /port \d+/);
		const family = join(home, ".config", "pi", "plugins");
		assert.equal((await stat(family)).mode & 0o777, 0o700, "the made plugin root is private");
		assert.equal((await roam("--pi", "other", "--port", "0")).code, 0, "another Pi starts beside it");
		await roam("stop", "--pi", "other");
	});

	it("says why a start was refused, its config file or folder and reason, also in `pi-roam status` once the supervisor gave up", async (t) => {
		const { home, roam, configDir } = await homeOf(t, "release");
		const file = join(configDir, "pi.json");
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await writeFile(file, "{}");
		await chmod(file, 0o666);
		const refused = await roam("--port", "0");
		assert.equal(refused.code, 1, refused.out);
		const why = new RegExp(`${file}: owned by uid \\d+, mode 666: others may write it; chmod o-w it`);
		assert.match(refused.out, why, "the start says the file and why");
		const status = await roam("status");
		assert.match(status.out, /last start\s+failed/, "status says the last start failed");
		assert.match(status.out, why, "status says why");
		await chmod(file, 0o600);
		// Opus, code review: a config folder others may write to refused the start as "other", its reason in the log only.
		await chmod(configDir, 0o777);
		const folder = await roam("--port", "0");
		assert.equal(folder.code, 1, folder.out);
		const reason = "owned by uid \\d+, mode 777: others may write it";
		assert.match(folder.out, new RegExp(`${configDir} holds what Pi Roam reads and runs: ${reason}`), "the folder");
		const foreground = await roam("server", "--port", "0");
		assert.equal(foreground.code, 1, foreground.out);
		assert.match(
			foreground.out,
			new RegExp(`pi-roam: ${configDir}: ${reason}`),
			"a config refusal: the folder and why",
		);
		await chmod(configDir, 0o700);
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		assert.equal(await lastStartFailure(piDirsIn(home).state), undefined, "a start that listens forgets the failure");
	});

	it("says the config with no server and from a running one, its check failing on what wasn't applied", async (t) => {
		const { roam, configDir } = await homeOf(t);
		const marker = "SECRET-MARKER-0ffl1ne";
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await writeFile(join(configDir, "pi.json"), '{\n  // mine\n  "colour": "red",\n}');
		await writeFile(
			join(configDir, "mcp.json"),
			JSON.stringify({ mcpServers: { x: { url: `https://x/?k=${marker}` } } }),
		);
		const offline = await roam("config", "check", "--json");
		assert.equal(offline.code, 1, "a check of a config with an entry not applied exits 1");
		const said = JSON.parse(offline.out) as {
			v: number;
			files: { name: string; entries: { at: string; status: string }[]; unchecked?: string }[];
		};
		assert.equal(said.v, 1);
		assert.deepEqual(
			said.files.find(({ name }) => name === "pi.json")?.entries.map(({ at, status }) => [at, status]),
			[["/", "not-applied"]],
			"an unknown key is reported, not applied",
		);
		assert.match(said.files.find(({ name }) => name === "mcp.json")?.unchecked ?? "", /not checked offline/);
		assert.doesNotMatch(offline.out, new RegExp(marker), "nothing of a value offline");
		// Clean, with a part only a running server reports (the plugin sources'): offline it waits for none.
		await writeFile(join(configDir, "pi.json"), '{ "plugins": { "sources": [] } }');
		const clean = await roam("config", "check", "--json");
		assert.equal(clean.code, 0, `a clean config checks: ${clean.out}`);
		const cleanSaid = JSON.parse(clean.out) as { pending: string[]; files: { name: string; unchecked?: string }[] };
		assert.deepEqual(cleanSaid.pending, [], "no reporter pending offline");
		assert.match(
			cleanSaid.files.find(({ name }) => name === "pi.json")?.unchecked ?? "",
			/not checked offline: pi\.json's \/plugins\/sources \(pi\.plugin-sources\)/,
		);
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		const online = await roam("config", "check", "--json");
		assert.equal(online.code, 0, online.out);
		assert.equal((JSON.parse(online.out) as { checked: boolean }).checked, true, "the running server's check");
		assert.match((await roam("config")).out, /^pi\.json$/m);
	});

	it("installs a folder plugin source with --yes, lists it, refuses an install without a terminal, and on a stopped Pi", async (t) => {
		const { roam, home } = await homeOf(t, "release");
		const folder = join(home, "code", "mine");
		await mkdir(folder, { recursive: true });
		await writeFile(
			join(folder, "plugin.json"),
			JSON.stringify({ name: "ana.mine", version: "1.0.0", title: "Mine", description: "Mine." }),
		);
		await writeFile(
			join(folder, "server.ts"),
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
		);
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		// Not a terminal here: the question can't be asked.
		assert.match((await roam("plugin", "install", folder)).out, /not interactive: add --yes/);
		const installed = await roam("plugin", "install", folder, "--yes");
		assert.equal(installed.code, 0, installed.out);
		assert.match(installed.out, /^installed .*code\/mine/m);
		const listed = JSON.parse((await roam("plugin", "sources", "--json")).out) as { sources: { source: string }[] };
		assert.deepEqual(
			listed.sources.map(({ source }) => source),
			[`dir:${await realpath(folder)}`],
		);
		await roam("stop");
		const stopped = await roam("plugin", "install", folder, "--yes");
		assert.deepEqual([stopped.code, /not running/.test(stopped.out)], [1, true], stopped.out);
	});

	it("makes a plugin with `pi-roam plugin new`: here with no Pi running, through the running Pi's control plugin installed; never in a plugin root", async (t) => {
		const { roam, home } = await homeOf(t, "release");
		const code = join(home, "code");
		await mkdir(code, { recursive: true });
		const offline = await roam("plugin", "new", "~/code/first", "--name", "ana.first", "--description", "First.");
		assert.deepEqual(offline, {
			code: 0,
			out: `made ${join(await realpath(code), "first")}\nstart the Pi, then: pi-roam plugin install ${join(await realpath(code), "first")}\n`,
		});
		assert.ok((await readdir(join(code, "first"))).includes("plugin.json"));
		// The Pi's own root and the family's, made but empty, no Pi data yet: a folder in either is refused, written nowhere.
		const { plugins } = piDirsIn(home);
		for (const root of plugins) {
			await mkdir(root, { recursive: true });
			const refused = await roam(
				"plugin",
				"new",
				join(root, "inside"),
				"--name",
				"ana.inside",
				"--description",
				"D.",
			);
			assert.equal(refused.code, 1, refused.out);
			assert.match(
				refused.out,
				/is in or holds the plugin root .*: new makes a plugin as a source in a folder of its own/,
			);
			assert.deepEqual(await readdir(root), []);
		}
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		const made = await roam(
			"plugin",
			"new",
			join(code, "second"),
			"--name",
			"ana.second",
			"--description",
			"Second.",
		);
		assert.equal(made.code, 0, made.out);
		assert.match(made.out, new RegExp(`^made ${join(await realpath(code), "second")}\n`));
		assert.match(made.out, /^installed /m);
		const listed = JSON.parse((await roam("plugin", "list", "--json")).out) as { plugins: { name: string }[] };
		assert.ok(
			listed.plugins.some(({ name }) => name === "ana.second"),
			"the made plugin is loaded",
		);
		// The running Pi's sources root: refused through its control plugin as by the command's own check.
		const sources = await roam(
			"plugin",
			"new",
			join(piDirsIn(home).data, "plugin-sources", "x"),
			"--name",
			"ana.x",
			"--description",
			"D.",
		);
		assert.deepEqual([sources.code, /holds the plugin root/.test(sources.out)], [1, true], sources.out);
		// The server's own refusal, asked directly (the command's check refused before asking): nothing written there.
		const { data } = piDirsIn(home);
		const direct = await askServer(
			data,
			{
				kind: "command",
				name: "plugin-new",
				args: { folder: join(data, "plugin-sources", "x"), name: "ana.x", description: "D." },
			},
			60_000,
		);
		assert.ok(
			direct.kind === "answered" &&
				direct.answer.kind === "failed" &&
				/holds the plugin root/.test(direct.answer.error),
			JSON.stringify(direct),
		);
		assert.ok(!(await readdir(join(data, "plugin-sources"))).includes("x"), "nothing made in the sources root");
		const again = await roam("plugin", "new", join(code, "second"), "--name", "ana.third", "--description", "D.");
		assert.deepEqual([again.code, /already exists/.test(again.out)], [1, true], again.out);
		assert.equal((await roam("plugin", "new", join(code, "x"), "--name", "ana.x")).code, 2, "no --description");
		assert.equal((await roam("status", "--name", "ana.x")).code, 2, "plugin new's flags only");
	});

	it("lists a Pi that runs with no config file at all", async (t) => {
		const { roam, configDir } = await homeOf(t, "release");
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		await assert.rejects(access(join(configDir, "pi.json")), "a start writes no config");
		assert.match((await roam("list")).out, /^default\s+running\s+\d+/m, "a running Pi is listed without its config");
		await roam("stop");
		assert.match((await roam("list")).out, /^default\s+stopped\s+8799/m, "stopped, it stays listed: it started once");
	});

	it("lists the Pis as one JSON object: the text's Pis in its order, their states and ports, none never started", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const running = await roam("--port", "0");
		assert.equal(running.code, 0, running.out);
		const port = Number(/port (\d+)\. Open \S+$/m.exec(running.out)?.[1]);
		const two = await roam("--pi", "two");
		assert.equal(two.code, 0, two.out);
		// The server keeps its picked port before it says it listens; stopped, the list reads it from there.
		const kept = JSON.parse(await readFile(join(piDirsIn(home, "two").data, "port.json"), "utf8")) as {
			port?: number;
		};
		assert.equal((await roam("stop", "--pi", "two")).out.trim(), "stopped");
		// A data directory with no config and nothing holding its sockets: a Pi that never started.
		await mkdir(join(pisDirsIn(home).data, "never"), { recursive: true, mode: 0o700 });
		const json = await roam("list", "--json");
		assert.equal(json.code, 0, json.out);
		assert.deepEqual(JSON.parse(json.out), {
			v: 1,
			pis: [
				{ name: "default", state: "running", port, dataDir: piDirsIn(home).data },
				{ name: "two", state: "stopped", port: kept.port, dataDir: piDirsIn(home, "two").data },
			],
		});
		const width = Math.max(String(port).length, String(kept.port).length);
		assert.equal(
			(await roam("list")).out,
			[
				`default  running  ${String(port).padEnd(width)}  ${piDirsIn(home).data}`,
				`two      stopped  ${String(kept.port).padEnd(width)}  ${piDirsIn(home, "two").data}`,
				"",
			].join("\n"),
		);
	});

	// Astra, code review: the list read the port by hand from a pi.json the start refuses whole, and named a port the
	// next start doesn't take.
	it("lists a stopped Pi's port as its next start takes it: none from a pi.json the reader refuses", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const dirs = piDirsIn(home, "other");
		await mkdir(dirs.config, { recursive: true, mode: 0o700 });
		await mkdir(join(dirs.data, "server"), { recursive: true, mode: 0o700 });
		await writeFile(join(dirs.config, "pi.json"), '{ "port": 9000, "plugins": { "off": false } }');
		await writeFile(join(dirs.data, "port.json"), '{ "port": 9001 }');
		const json = await roam("list", "--json");
		assert.equal(json.code, 0, json.out);
		const listed = JSON.parse(json.out) as { pis: { name: string; port?: number }[] };
		assert.equal(
			listed.pis.find(({ name }) => name === "other")?.port,
			9001,
			"the picked port, as the start takes it",
		);
	});

	it("gives a Pi's data directory as its real path once it was accepted, else as built", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		// The Pis' data folder, a link to a folder elsewhere. "two" is accepted; "bad" too, then fails on its malformed
		// picked port; "loose" resolves and is refused (not private), its error naming the real path.
		const folder = pisDirsIn(home).data;
		const real = join(home, "real");
		// Each started once: its data folder holds the server's.
		for (const name of ["bad", "loose", "two"])
			await mkdir(join(real, name, "server"), { recursive: true, mode: 0o700 });
		await chmod(join(real, "loose"), 0o755);
		await mkdir(dirname(folder), { recursive: true, mode: 0o700 });
		await symlink(real, folder);
		const config = piDirsIn(home, "two").config;
		await mkdir(config, { recursive: true, mode: 0o700 });
		await writeFile(join(config, "pi.json"), JSON.stringify({ port: 51234 }));
		await writeFile(join(real, "bad", "port.json"), "{");
		const json = await roam("list", "--json");
		assert.equal(json.code, 0, json.out);
		const listed = JSON.parse(json.out) as {
			pis: { name: string; state: string; dataDir: string; error?: string }[];
		};
		assert.deepEqual(
			listed.pis.map(({ name, state, dataDir }) => [name, state, dataDir]),
			[
				["bad", "unknown", join(real, "bad")],
				["loose", "unknown", join(folder, "loose")],
				["two", "stopped", join(real, "two")],
			],
		);
		const refused = listed.pis[1]?.error ?? "";
		assert.ok(refused.includes(`the data directory ${join(real, "loose")} is not private`), refused);
	});

	// An empty list reads as every Pi gone: only a missing folder is no Pi. A file where the folder goes fails on every
	// account (root reads a folder it may not).
	it("fails the list when it cannot read the Pis' folder, never saying there is no Pi", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const folder = pisDirsIn(home).data;
		await mkdir(dirname(folder), { recursive: true, mode: 0o700 });
		await writeFile(folder, "");
		for (const args of [["list", "--json"], ["list"]]) {
			const failed = await roam(...args);
			assert.equal(failed.code, 1, failed.out);
			assert.match(failed.out, /^pi-roam: cannot list the Pis in .*ENOTDIR/m);
			assert.doesNotMatch(failed.out, /"pis"|no Pi yet/);
		}
	});

	// Valid JSON has no lone surrogate: a strict parser (Swift's JSONDecoder) refuses it, and with it the whole list.
	it("gives a diagnostic cut inside a character as well-formed JSON", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		// An answer Pi Roam does not understand, quoted in its error cut at 200 UTF-16 units: between the emoji's halves.
		const head = '{"kind":"odd","text":"';
		const answer = { kind: "odd", text: `${"a".repeat(199 - head.length)}\u{1F600} and more` };
		assert.equal(JSON.stringify(answer).charCodeAt(199), 0xd83d);
		const odd = await takeSocket(serverSocket(dataDir), context, async () => answer);
		t.after(() => (odd.kind === "taken" ? odd.socket.release() : undefined));
		const json = await roam("list", "--json");
		assert.equal(json.code, 0, json.out);
		assert.doesNotMatch(json.out, /\\ud83d/i);
		const error = `pi-roam: ${serverSocket(dataDir)} answered ${JSON.stringify(answer).slice(0, 199)}\ufffd`;
		assert.deepEqual(JSON.parse(json.out), {
			v: 1,
			pis: [{ name: "default", state: "unknown", dataDir, error }],
		});
		assert.equal((await roam("list")).out, `default  unknown  -  ${error}\n`);
	});

	it("lists no Pi as an empty JSON list", async (t) => {
		const { roam } = await homeOf(t, "release");
		const json = await roam("list", "--json");
		assert.equal(json.code, 0, json.out);
		assert.equal(json.out, '{"v":1,"pis":[]}\n');
	});

	it("turns a plugin off and on with `pi-roam plugin`, lists the plugins, and says a stopped Pi switches nothing", async (t) => {
		const { home, roam } = await homeOf(t, "release");
		const dir = join(piDirsIn(home, "default").plugins[0]!, "polls");
		await mkdir(dir, { recursive: true });
		await writeFile(
			join(dir, "plugin.json"),
			JSON.stringify({ name: "acme.polls", version: "1.0.0", title: "Polls", description: "Polls." }),
		);
		await writeFile(
			join(dir, "server.ts"),
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => {});\n',
		);
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		assert.match((await roam("plugin", "list")).out, /^yours\s+acme\.polls\s+on\s+1\.0\.0$/m);
		const off = await roam("plugin", "off", "acme.polls");
		assert.equal(off.code, 0, off.out);
		assert.match(off.out, /^acme\.polls {2}off$/m);
		const listed = JSON.parse((await roam("plugin", "list", "--json")).out) as {
			v: number;
			plugins: { name: string; switch: unknown }[];
		};
		assert.deepEqual(listed.plugins.find(({ name }) => name === "acme.polls")?.switch, {
			kind: "free",
			on: false,
			from: "app",
		});
		assert.deepEqual(await roam("plugin", "on", "acme.gone"), { code: 1, out: "acme.gone: no plugin has it\n" });
		assert.equal((await roam("plugin", "off", "Not A Name")).code, 1);
		assert.equal((await roam("plugin", "on", "acme.polls")).code, 0);
		await roam("stop");
		assert.deepEqual(await roam("plugin", "off", "acme.polls"), {
			code: 1,
			out: "pi-roam: not running: start it, or set it in pi.json's plugins.off\n",
		});
	});

	it("refuses a command line it does not understand", async (t) => {
		const { roam } = await homeOf(t, "release");
		assert.equal((await roam("bogus")).code, 2);
		assert.equal((await roam("--pi", "Not A Name")).code, 2);
		assert.equal((await roam("status", "--port", "1")).code, 2);
		assert.equal((await roam("status", "--wait", "1")).code, 2);
		assert.equal((await roam("status", "--json")).code, 2);
		assert.equal((await roam("list", "--json", "--pi", "two")).code, 2);
		assert.equal((await roam("status", "--host", "0.0.0.0")).code, 2, "--host is a start's only");
		assert.equal((await roam("--host", "192.168.1.5")).code, 2, "loopback or every interface, nothing between");
		assert.equal((await roam("--host", "::")).code, 2);
		assert.equal((await roam("status", "--public-host", "pi.example.com")).code, 2, "--public-host: a start's");
		for (const name of ["localhost", "a.localhost:80", "127.0.0.5", "a@b", "[::1]", "pi_example.com"])
			assert.equal((await roam("--public-host", name)).code, 2, `${name}: no host name a proxy forwards`);
		assert.equal((await roam("--public-host", "pi.example.com:99999")).code, 2, "a port past 65535");
	});

	it("refuses a --public-host naming loopback or no address in any spelling the URL parser makes one", async (t) => {
		const { roam } = await homeOf(t, "release");
		for (const name of ["127.1", "2130706433", "0x7f.0.0.1", "0", "LOCALHOST.", "A.Localhost.:8443"])
			assert.equal((await roam("--public-host", name)).code, 2, `${name}: loopback or no address`);
	});

	it("a start admits the browser host of its public URL", async (t) => {
		const { roam } = await homeOf(t, "release");
		const started = await roam("--port", "0", "--public-host", "pi.example.com:08443");
		assert.equal(started.code, 0, started.out);
		const port = Number(/port (\d+)/.exec(started.out)?.[1]);
		assert.match(started.out, /^or through the proxy: https:\/\/pi\.example\.com:8443\/\S+$/m, "the link at it");
		assert.match((await roam("status")).out, /^\s+start's hosts\s+pi\.example\.com:8443$/m);
		// What a browser at https://pi.example.com:08443/ sends: the port as the URL parser writes it.
		const browser = { headers: { origin: "https://pi.example.com:8443" } };
		assert.equal(
			await statusAt("127.0.0.1", port, "pi.example.com:8443", browser),
			"200",
			"the browser's host admitted",
		);
	});

	it("starts with --host and --public-host handed to its server: every interface, the host name admitted, the owner link there too, signing in through it", async (t) => {
		const { roam } = await homeOf(t);
		const started = await roam("--port", "0", "--host", "0.0.0.0", "--public-host", "Pi.Example.com:443");
		assert.equal(started.code, 0, started.out);
		const line = /port (\d+) on every IPv4 interface \(0\.0\.0\.0\)\. Open http:\/\/127\.0\.0\.1:\d+(\/\S+)$/m.exec(
			started.out,
		);
		assert.ok(line !== null, started.out);
		const proxied = /^or through the proxy: https:\/\/pi\.example\.com(\/\S+)$/m.exec(started.out);
		assert.equal(proxied?.[1], line[2], "one link, at either origin, on a line of its own");
		const port = Number(line[1]);
		const status = await roam("status");
		assert.match(status.out, /^\s+listens on\s+0\.0\.0\.0 \(every IPv4 interface\)$/m);
		assert.match(status.out, /^\s+start's hosts\s+pi\.example\.com$/m);
		const address = OTHER_ADDRESS ?? "127.0.0.1";
		assert.equal(await statusAt(address, port, "pi.example.com"), "200", "the start's host name is admitted");
		assert.equal(await statusAt(address, port, "other.example"), "403");
		// The owner link's token, posted as its page at the host name does: a sign-in through the proxy.
		const token = new URL(`https://pi.example.com${line[2]}`).hash.slice(1);
		assert.equal(await ownerPost(address, port, "pi.example.com", token), "200", "the owner link signs in there");
		const login = await roam("login", "--link", "--public-host", "pi.example.com");
		assert.match(login.out, /^or through the proxy: https:\/\/pi\.example\.com\/\S+#\S+$/m, "a later link there too");
		// Asked otherwise than it runs: refused with the way to change it, the server as it was.
		const local = await roam("--host", "127.0.0.1");
		const refusal = /runs already on 0\.0\.0\.0, not --host 127\.0\.0\.1: pi-roam restart with them/;
		assert.match(local.out, refusal, "a start asking for another --host is refused");
		assert.equal(local.code, 1, local.out);
		const another = await roam("--public-host", "other.example.com");
		assert.equal(another.code, 1, another.out);
		assert.match(another.out, /runs already without --public-host other\.example\.com/);
		assert.equal((await roam()).code, 0, "a start that asks nothing of it finds it running");
		const same = await roam("restart");
		assert.equal(same.code, 0, same.out);
		assert.match(same.out, /on every IPv4 interface/, "a restart that names no listen flag keeps the start's");
		assert.match(same.out, /^or through the proxy: https:\/\/pi\.example\.com\/\S+#\S+$/m, "its host name too");
		const restarted = await roam("restart", "--port", String(port));
		assert.equal(restarted.code, 0, restarted.out);
		assert.doesNotMatch(restarted.out, /every IPv4 interface|through the proxy/, "a restart with another drops them");
		assert.match((await roam("restart")).out, new RegExp(`port ${port}\\.`), "a plain one keeps the port given");
	});

	it("listens where pi.json's host says, --host before it, reports it against where the server listens, and holds one it doesn't take", async (t) => {
		const { roam, configDir } = await homeOf(t);
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await writeFile(join(configDir, "pi.json"), '{ "host": "0.0.0.0" }');
		const hostEntry = async () => {
			const said = JSON.parse((await roam("config", "--json")).out) as {
				files: { name: string; entries: { at: string; status: string }[] }[];
			};
			return said.files.find(({ name }) => name === "pi.json")?.entries.find(({ at }) => at === "/host")?.status;
		};
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		assert.match(started.out, /on every IPv4 interface \(0\.0\.0\.0\)/, "pi.json's host");
		assert.equal(await hostEntry(), "applied");
		const restarted = await roam("restart", "--port", "0", "--host", "127.0.0.1");
		assert.equal(restarted.code, 0, restarted.out);
		assert.doesNotMatch(restarted.out, /every IPv4 interface/, "--host before pi.json's");
		assert.equal(await hostEntry(), "next-start", "pi.json's host applies at the next start");
		await roam("stop");
		// A pi.json that doesn't validate is held, as with a bad port: the start keeps to loopback, the config says why.
		await writeFile(join(configDir, "pi.json"), '{ "host": "192.168.1.5" }');
		const held = await roam("--port", "0");
		assert.equal(held.code, 0, held.out);
		assert.doesNotMatch(held.out, /every IPv4 interface/, "a listen address it doesn't take: loopback");
		assert.match((await roam("config")).out, /\/host/, "the config names the bad listen address");
	});

	it("prints the owner link at --public-host in the foreground too", async (t) => {
		const env = await homeEnv(t);
		const dataDir = join(env.HOME!, "pi");
		const child = spawn(
			process.execPath,
			[...COMMAND, "server", "--dir", dataDir, "--port", "0", "--public-host", "pi.example.com"],
			{ env, stdio: ["ignore", "pipe", "inherit"] },
		);
		const exited = new Promise((resolve) => child.once("exit", resolve));
		t.after(async () => {
			child.kill("SIGTERM");
			await exited;
		});
		let out = "";
		child.stdout.on("data", (chunk: Buffer) => {
			out += chunk.toString();
		});
		await eventually(
			() => out,
			(text) => /^or through the proxy: https:\/\/pi\.example\.com\/\S+#\S+$/m.test(text),
		);
	});

	it("checks a plugin's repository with `pi-roam plugin check`, no Pi asked; refuses a verb, words or flags it lacks", async (t) => {
		const { home, roam } = await homeOf(t);
		const hello = fileURLToPath(new URL("../examples/hello", import.meta.url));
		assert.deepEqual(await roam("plugin", "check", hello), { code: 0, out: `${hello}: no findings\n` });
		assert.deepEqual(await roam("plugin", "check", hello, "--json"), { code: 0, out: "[]\n" });
		const gone = join(home, "gone");
		assert.deepEqual(await roam("plugin", "check", gone), { code: 1, out: `pi-roam: ${gone} is no folder\n` });
		assert.equal((await roam("plugin")).code, 2);
		assert.equal((await roam("plugin", "bogus")).code, 2);
		assert.equal((await roam("plugin", "check", hello, "two")).code, 2);
		assert.equal((await roam("plugin", "check", hello, "--pi", "two")).code, 2);
		assert.equal((await roam("plugin", "check", hello, "--wait", "1")).code, 2);
		assert.equal((await roam("plugin", "list", "extra")).code, 2);
		assert.equal((await roam("status", "--only")).code, 2, "only plugin's verbs take --only");
		assert.equal((await roam("status", "extra")).code, 2, "only plugin takes words");
		assert.deepEqual(await readdir(home), [], "no Pi made");
	});

	it("says where a Pi keeps its files and its plugin roots, as lines and as JSON, and makes none of them", async (t) => {
		const { home, roam } = await homeOf(t);
		const { config, plugins, data, state, cache } = piDirsIn(home, "work");
		const log = serverLog(state);
		const { sources, copies } = { sources: join(data, "plugin-sources"), copies: join(data, "plugin-copies") };
		const json = await roam("paths", "--pi", "work", "--json");
		assert.equal(json.code, 0, json.out);
		assert.deepEqual(JSON.parse(json.out), { config, plugins, data, state, cache, log, sources, copies });
		const lines = await roam("paths", "--pi", "work");
		assert.deepEqual(lines.out.trim().split("\n"), [
			`config   ${config}`,
			`plugins  ${plugins[0]}`,
			`plugins  ${plugins[1]}`,
			`data     ${data}`,
			`state    ${state}`,
			`cache    ${cache}`,
			`log      ${log}`,
			`sources  ${sources}`,
			`copies   ${copies}`,
		]);
		const dir = join(home, "one");
		const one = JSON.parse((await roam("paths", "--dir", dir, "--json")).out) as unknown;
		assert.deepEqual(one, {
			config: dir,
			plugins: [join(dir, "plugins")],
			data: dir,
			state: dir,
			cache: join(dir, "cache"),
			log: join(dir, "logs", "server.log"),
			sources: join(dir, "plugin-sources"),
			copies: join(dir, "plugin-copies"),
		});
		assert.deepEqual(await readdir(home), [], "paths makes nothing");
	});

	// A Pi in use is never written over: `--from` refuses a data directory that holds anything (below), the restore on
	// the Pi's page a Pi with sessions (`notNewPi`, the backup plugin's onboarding test).
	it("restore asks whose backup when a folder holds several Pis', and takes --from or --radius, not both", async (t) => {
		const { roam, home, env } = await homeOf(t);
		const folder = join(home, "backups");
		await mkdir(folder);
		const writer = await storeWithWriter();
		try {
			const remote = new FileSystemSyncRemote(new NodeExecutionEnv({ cwd: folder }), folder);
			await writer.add(1);
			// Two Pis' server stores, each with a published history (stand-ins: a restore takes any store).
			for (const device of ["aaa", "bbb"]) {
				const body = encodeSnapshot(writer.store.export(context));
				await remote.putBatch(`server-${device}`, 0, writer.store.lastSeq, device, body, context, {
					archive: true,
				});
			}
		} finally {
			await writer.close();
		}
		// No input to answer with (its stdin ends at once): it names both and ends.
		const which = await withInput(["restore", "--from", folder, "--pi", "two", "--port", "0"], env, "");
		assert.equal(which.code, 1, which.out);
		assert.match(which.out, /Restore which:/);
		assert.match(which.out, /aaa/);
		assert.match(which.out, /bbb/);
		assert.match(which.out, /no answer: the input ended/);
		await roam("stop", "--pi", "two");
		assert.equal((await roam("restore", "--from", folder, "--radius")).code, 2, "a folder or Radius, not both");
		assert.equal((await roam("status", "--from", folder)).code, 2, "--from is restore's only");
		assert.equal((await roam("status", "--radius")).code, 2, "--radius is restore's only");
	});

	it("restore --from never writes over a Pi made before, also one with no session yet", async (t) => {
		const { roam, home } = await homeOf(t, "release");
		const folder = join(home, "backups");
		await backedUpTo(folder);
		// Started once and stopped: no session, but stores that may hold projects, notes, people and settings.
		const started = await roam("--pi", "two", "--port", "0");
		assert.equal(started.code, 0, started.out);
		await roam("stop", "--pi", "two");
		const used = await roam("restore", "--from", folder, "--pi", "two");
		assert.equal(used.code, 1, used.out);
		assert.match(used.out, /is not empty: restore --from makes a new Pi only/);
	});

	it("restores a Pi a folder backed up and starts it: its port and its owner's sign-in link", async (t) => {
		const { roam, home } = await homeOf(t);
		const folder = join(home, "backups");
		await backedUpTo(folder);
		const restored = await roam("restore", "--from", folder, "--pi", "two", "--port", "0");
		assert.equal(restored.code, 0, restored.out);
		assert.match(restored.out, /restoring… the Pi restarts as the restored one/);
		assert.match(restored.out, /port \d+\. Open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+$/m);
		assert.match((await roam("status", "--pi", "two")).out, /running/);
	});

	it("restores through the new Pi: asks where, restarts as the restored one, its owner's link", async (t) => {
		const { home, env } = await homeOf(t);
		const folder = join(home, "backups");
		await backedUpTo(folder);
		// The answers: a folder, then its path; one Pi's backup there, so no question whose.
		const ran = await withInput(["restore", "--pi", "two", "--port", "0"], env, `1\n${folder}\n`);
		assert.equal(ran.code, 0, ran.out);
		assert.match(ran.out, /a new Pi on port \d+/);
		assert.match(ran.out, /restoring… the Pi restarts as the restored one/);
		assert.match(ran.out, /port \d+\. Open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+$/m);
		const status = await withInput(["status", "--pi", "two"], env, "");
		assert.match(status.out, /running/);
	});

	it("restores from a folder on a machine: the owner's machines, connect another… prints the page's link", async (t) => {
		const { home, env } = await homeOf(t);
		const folder = join(home, "backups");
		await backedUpTo(folder);
		// The answers: a folder on a machine; no Radius sign-in; connect another…, Enter (none connected); then the first
		// (a fresh Pi's only one: This device); its path.
		const input = `3\nn\n2\n\n1\n${folder}\n`;
		const ran = await withInput(["restore", "--pi", "two", "--port", "0"], env, input);
		assert.equal(ran.code, 0, ran.out);
		assert.match(ran.out, /Which machine:\n {2}1\) \S.*\n {2}2\) connect another…/);
		assert.match(
			ran.out,
			/Connect it in the new Pi: open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+, then/,
		);
		assert.match(ran.out, /port \d+\. Open http:\/\/127\.0\.0\.1:\d+\/_pi-roam\/sign-in\/owner\/#\S+$/m);
	});

	it("refuses a second server on a data directory that has one", async (t) => {
		const { roam } = await homeOf(t, "release");
		assert.equal((await roam("--port", "0")).code, 0);
		const second = await roam("server", "--port", "0");
		assert.equal(second.code, 1);
		assert.match(second.out, /another server runs/);
	});

	it("starts a crashed server again under its supervisor (slow)", async (t) => {
		const { roam, pids } = await homeOf(t);
		assert.equal((await roam("--port", "0")).code, 0);
		const { pid, supervisor } = await pids();
		process.kill(pid, "SIGKILL");
		const after = await pids(pid);
		assert.equal(after.supervisor, supervisor);
	});

	it("clears the sockets a killed server and supervisor left, at the next start", async (t) => {
		const { roam, pids, dataDir } = await homeOf(t, "release");
		assert.equal((await roam("--port", "0")).code, 0);
		const { pid, supervisor } = await pids();
		process.kill(supervisor!, "SIGKILL");
		process.kill(pid, "SIGKILL");
		await reaped(pid, supervisor!);
		await access(join(dataDir, "server.sock"));
		assert.match((await roam("status")).out, /not running/);
		const again = await roam("--port", "0");
		assert.equal(again.code, 0, again.out);
	});

	// Opus, review round 2 (N8): a kill was reported as "stopped".
	it("kills a server that does not stop, with its supervisor, and says so (slow)", async (t) => {
		const { roam, pids } = await homeOf(t, "release");
		assert.equal((await roam("--port", "0")).code, 0);
		const { pid, supervisor } = await pids();
		process.kill(pid, "SIGSTOP");
		const stopped = await roam("stop", "--wait", "1");
		assert.equal(stopped.out.trim(), "killed", stopped.out);
		await reaped(pid, supervisor!);
	});

	it("says the starts that died before the server served, which its supervisor handed it", async (t) => {
		const home = await homeOf(t);
		const failed = [{ at: Date.parse("2026-12-15T15:43:57.000Z"), exit: "exit 1" }];
		await launchPi(COMMAND, "default", home.dataDir, { ...home.env, [FAILED_STARTS]: JSON.stringify(failed) }).then(
			(server) => t.after(() => void server.kill("SIGKILL")),
		);
		const status = await home.roam("status");
		assert.match(
			status.out,
			/^ {2}failed starts {3}1 before this one: exit 1 at 2026-12-15T15:43:57\.000Z \(the log says why\)$/m,
		);
	});

	// An agent's `pi-roam restart` ends with its session's worker once the server stops: the Pi stayed down.
	it(
		"restarts though what ran the command is killed once the old server went, as an agent's command is",
		{
			// Its shell and what it runs as one process group; Windows has none (a job object there).
			skip: process.platform === "win32",
		},
		async (t) => {
			const { roam, pids, env, dataDir, log } = await homeOf(t);
			assert.equal((await roam("--port", "0")).code, 0);
			const { pid } = await pids();
			// A process group of its own, as an agent's command has.
			const restart = spawn(process.execPath, [...COMMAND, "restart"], { env, detached: true, stdio: "ignore" });
			const ended = new Promise<unknown>((resolve) => restart.once("exit", (_code, signal) => resolve(signal)));
			await eventually(
				() => alive(pid),
				(lives) => !lives,
			);
			process.kill(-restart.pid!, "SIGKILL");
			assert.equal(await ended, "SIGKILL", "the command had not finished");
			await eventually(
				() => runningOn(dataDir),
				(now) => now !== undefined && now !== pid,
			);
			assert.ok((await pids()).supervisor !== undefined, "the new server runs under a supervisor");
			assert.match(
				await readFile(log, "utf8"),
				/supervisor: a restart is asked: its helper runs/,
				"not the command's own",
			);
		},
	);

	// Astra, code review: a helper that came late stopped the server another restart had started.
	it("replaces only the server it was asked to: two restarts at once leave one new server, a late helper leaves it", async (t) => {
		const { home, roam, pids, env, log } = await homeOf(t);
		assert.equal((await roam("--port", "0")).code, 0);
		const old = await pids();
		// Asked for the same server by its name: on a busy machine one may come when the other has replaced it, and says so.
		// Without the name it would ask for the new one, rightly.
		const restart = () => roam("restart", "--replacing", String(old.pid));
		const both = await Promise.all([restart(), restart()]);
		const said = both.map(({ out }) => out).join("\n");
		assert.ok(
			both.some(({ code }) => code === 0),
			said,
		);
		for (const { code, out } of both) if (code !== 0) assert.match(out, /pi-roam: not restarted: /, said);
		const now = await pids();
		assert.notEqual(now.pid, old.pid);
		const late = { dirs: piDirsIn(home), listen: {}, waitMs: 5000, target: [old.pid, old.supervisor] };
		await run(process.execPath, [...COMMAND, "restart"], {
			env: { ...env, PI_ROAM_HAND_OVER: JSON.stringify(late) },
			timeout: 60_000,
		});
		assert.equal((await pids()).pid, now.pid, "the late helper's target was gone: nothing done");
		assert.equal((await readFile(log, "utf8")).match(/restart: the old server: stopped/g)?.length, 1, "one stop");
	});

	it("fetches the Pi Roam its plugins were written for before it stops the server it replaces", async (t) => {
		const { temp, clean } = folders();
		const registry = await npmRegistry(["1.12.0"], temp);
		t.after(async () => {
			await registry.close();
			await clean();
		});
		registry.down();
		const { home, roam, env, dataDir, log } = await homeOf(t);
		const plugin = join(piDirsIn(home).plugins[0]!, "needs");
		await cp(fileURLToPath(new URL("./plugins-by-release/1.12.0/needs", import.meta.url)), plugin, {
			recursive: true,
		});
		const first = await roam("--port", "0");
		assert.match(first.out, /^failing: /m, "no network, as with a Pi of an older build, which kept no package");
		registry.up();
		env.npm_config_registry = process.env.npm_config_registry;
		const restarted = await roam("restart");
		assert.equal(restarted.code, 0, restarted.out);
		assert.match(restarted.out, /^fetching Pi Roam 1\.12\.0, which a plugin was written for$/m);
		assert.ok(existsSync(join(dataDir, "pi-roam-packages", "1.12.0", "package.json")));
		assert.deepEqual(registry.asked, ["@earendil-works/pi-roam@1.12.0"], "the new server had it");
		assert.doesNotMatch(restarted.out, /^failing: /m);
		assert.match(await readFile(log, "utf8"), /restart: the old server: stopped/);
	});

	it("restarts with --replacing only the server it names: not another, not a stopped Pi", async (t) => {
		const { roam, pids } = await homeOf(t);
		assert.equal((await roam("--port", "0")).code, 0);
		const { pid } = await pids();
		const other = await roam("restart", "--replacing", String(process.pid));
		assert.equal(other.code, 1, other.out);
		assert.match(other.out, /not restarted: process \d+ does not run the Pi any more/);
		assert.equal((await pids()).pid, pid, "the server runs on");
		assert.equal((await roam("restart", "--replacing", String(pid))).code, 0);
		assert.notEqual((await pids()).pid, pid);
		await roam("stop");
		const stopped = await roam("restart", "--replacing", String(pid));
		assert.equal(stopped.code, 1, stopped.out);
		assert.match((await roam("status")).out, /^not running$/m, "a stop stays a stop");
	});

	// Astra, code review: a helper replaced the server started after the one --replacing named, and took a server that had
	// not answered for a new one.
	it("hands its helper what it may replace: all that runs the Pi, a server only its supervisor names too, or --replacing alone", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		const targets: unknown[] = [];
		// Its pids are no live process's: nothing here signals them.
		const supervisor = await takeSocket(supervisorSocket(dataDir), context, async (request) => {
			const asked = request as { kind: string; helper?: { env: { PI_ROAM_HAND_OVER: string } } };
			if (asked.kind === "status")
				return { kind: "supervising", pid: 999_998, server: 999_999, command: ["server"] };
			targets.push(JSON.parse(asked.helper!.env.PI_ROAM_HAND_OVER).target);
			return { kind: "handed-over", pid: 999_997 };
		});
		assert.ok(supervisor.kind === "taken");
		try {
			await roam("restart");
			await roam("restart", "--replacing", "999999");
		} finally {
			// Before the case's teardown, whose stop would ask it.
			await supervisor.socket.release();
		}
		assert.deepEqual(targets, [[999_998, 999_999], [999_999]]);
	});

	// Astra, code review: such a restart went on and replaced whoever answered later, or started a stopped Pi.
	it("refuses a restart while what runs the Pi does not say who it is (slow)", async (t) => {
		const { roam, dataDir, log } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		const silent = await takeSocket(supervisorSocket(dataDir), context);
		assert.ok(silent.kind === "taken");
		const refused = await roam("restart").finally(() => silent.socket.release());
		assert.equal(refused.code, 1, refused.out);
		assert.match(refused.out, /not restarted: what runs the Pi on .* does not answer/);
		assert.ok(!existsSync(log), "no helper ran");
	});

	it("restarts a server no supervisor runs, starting the helper itself, and leaves it supervised", async (t) => {
		const home = await homeOf(t);
		const server = await foreground(t, home);
		const restarted = await home.roam("restart", "--port", "0");
		assert.equal(restarted.code, 0, restarted.out);
		assert.match(restarted.out, /port \d+\. Open \S+$/m);
		assert.equal(await server.exited, 0, "the old one stopped cleanly");
		const { pid, supervisor } = await home.pids();
		assert.ok(pid !== server.pid && supervisor !== undefined);
	});

	it("starts a Pi that does not run on a restart, saying so", async (t) => {
		const { roam } = await homeOf(t);
		const restarted = await roam("restart", "--port", "0");
		assert.equal(restarted.code, 0, restarted.out);
		assert.match(restarted.out, /^not running$[\s\S]*^Pi Roam on /m);
	});

	// Opus, ERNDL-1843 W1 review: a restart started a server its config would refuse.
	it("refuses to restart while the start would refuse the Pi's config, and leaves the server running", async (t) => {
		const { roam, configDir } = await homeOf(t);
		const file = join(configDir, "pi.json");
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await writeFile(file, "{}");
		const started = await roam("--port", "0");
		assert.equal(started.code, 0, started.out);
		await chmod(file, 0o666);
		const refused = await roam("restart");
		assert.equal(refused.code, 1, refused.out);
		assert.match(refused.out, /not restarted: the start would refuse its config; the server keeps running/);
		assert.match(refused.out, new RegExp(`${file}: owned by uid \\d+, mode 666: others may write it`));
		assert.match((await roam("status")).out, /running/, "the server still runs");
		await chmod(file, 0o600);
	});

	it("says a required plugin that failed to start, by its name and not what it threw, from the start and in status", async (t) => {
		const copy = await copyApp();
		t.after(() => copy.remove());
		const home = await temporaryHome("pi-roam-home-");
		t.after(() => rm(home, { recursive: true, force: true }));
		const env = envWithHome(home);
		// The plugins Pi can't run without alone, the chrome's server facet throwing.
		await writeFile(
			join(copy.app, "plugins", "package.json"),
			JSON.stringify({ type: "module", chord: { plugins: [...REQUIRED_BUILT_INS] } }),
		);
		await writeFile(
			join(copy.app, "plugins", "chrome", "server.ts"),
			'import { defineFacet } from "@earendil-works/pi-roam/v1";\nexport default defineFacet(() => { throw new Error("chrome broken"); });\n',
		);
		const copied = async (...args: string[]): Promise<Ran> => {
			try {
				const { stdout } = await run(process.execPath, [...copy.command, ...args], { env, timeout: 60_000 });
				return { code: 0, out: stdout };
			} catch (error) {
				const failed = error as { readonly code?: number; readonly stdout?: string; readonly stderr?: string };
				return { code: failed.code ?? 1, out: `${failed.stdout ?? ""}${failed.stderr ?? ""}` };
			}
		};
		const line = "pi.chrome failed to start, and Pi can't run without it";
		const started = await copied("start", "--port", "0");
		assert.equal(started.code, 1, started.out);
		assert.ok(started.out.includes(line), started.out);
		assert.ok(!started.out.includes("chrome broken"), "what it threw is the log's alone");
		const kept = await lastStartFailure(piDirsIn(home).state);
		assert.deepEqual(kept?.failure, { code: "plugins", problems: [{ text: line }] });
		const status = await copied("status");
		assert.ok(status.out.includes(line), status.out);
	});

	it("says a missing built-in plugins folder as a plugins refusal naming it, in start.json too", async (t) => {
		const copy = await copyApp();
		t.after(() => copy.remove());
		const home = await temporaryHome("pi-roam-home-");
		t.after(() => rm(home, { recursive: true, force: true }));
		const env = envWithHome(home);
		const shipped = join(copy.app, "plugins");
		await rename(shipped, join(copy.app, "plugins-away"));
		const started = await run(process.execPath, [...copy.command, "start", "--port", "0"], {
			env,
			timeout: 60_000,
		}).then(
			() => undefined,
			(error: { readonly code?: number; readonly stdout?: string; readonly stderr?: string }) => error,
		);
		assert.ok(started !== undefined && started.code === 1, "the start fails");
		const kept = await lastStartFailure(piDirsIn(home).state);
		assert.equal(kept?.failure.code, "plugins", JSON.stringify(kept));
		assert.ok(
			kept?.failure.problems.some(
				({ text }) => text.includes(shipped) && text.includes("lists none of Pi's plugins"),
			),
			JSON.stringify(kept),
		);
	});

	it("refuses to restart onto a checkout the server would not start on, before it stops anything", async (t) => {
		const copy = await copyApp();
		// Its own directory, which the Pi's teardown removes once the Pi stopped.
		const dataDir = await temporaryHome("pi-roam-unbuilt-");
		// The copy goes after the Pi's teardown, which stops it with the copy's command.
		const pi = await supervisedPi(t, copy.command, dataDir, 60_000).finally(() => t.after(() => copy.remove()));
		const before = await pi.serverPid();
		const refused = (why: RegExp) => (error: { stderr?: string }) => {
			assert.match(
				error.stderr ?? "",
				/^pi-roam: not restarted: the server would not start on the checkout as it is$/m,
			);
			assert.match(error.stderr ?? "", why, "refused, saying why");
			return true;
		};
		// The lockfile names a package nobody installed: `npm ci` was not run since it changed.
		const lockfile = join(copy.app, "..", "..", "package-lock.json");
		const locked = await readFile(lockfile, "utf8");
		const more = JSON.parse(locked);
		more.packages["node_modules/not-installed"] = { version: "1.0.0" };
		await writeFile(lockfile, JSON.stringify(more));
		await assert.rejects(
			pi.roam("restart"),
			refused(/installed packages differ from package-lock\.json \(not-installed\): run `npm ci/),
		);
		assert.equal(await pi.serverPid(), before, "the server still runs");

		await writeFile(lockfile, locked);
		const supervisor = join(copy.app, "src", "supervisor.ts");
		await writeFile(supervisor, `${await readFile(supervisor, "utf8")}\nexport const ;\n`);
		await assert.rejects(
			pi.roam("restart"),
			refused(/the supervisor's code does not load \(\S+ exited with 1\): SyntaxError/),
		);
		assert.equal(await pi.serverPid(), before, "the server still runs under its supervisor");
	});

	it("says the status of a server that reports no failed starts (an older checkout's)", async (t) => {
		const home = await homeOf(t);
		await mkdir(home.dataDir, { recursive: true, mode: 0o700 });
		// The status an older server answers: no `failedStarts`.
		const older = {
			kind: "running",
			pid: process.pid,
			workers: [],
			port: 2333,
			version: "0.0.1",
			startedAt: 1,
			applying: null,
		};
		const held = await takeSocket(serverSocket(home.dataDir), context, async () => older);
		assert.ok(held.kind === "taken");
		// Released before the case's teardown, whose stop would kill the pid it answers: this test's own.
		try {
			const status = await home.roam("status");
			assert.equal(status.code, 0, status.out);
			assert.match(status.out, /^running\n/);
			assert.doesNotMatch(status.out, /failed starts/);
		} finally {
			await held.socket.release();
		}
	});

	// Opus, review round 2 (B1, M16): nothing failed when the server's socket answered a stop without stopping.
	it("stops a foreground server on its socket's command, cleanly", async (t) => {
		const home = await homeOf(t);
		const server = await foreground(t, home);
		// Not "killed": the server stopped on its own within the wait.
		const stopped = await home.roam("stop", "--wait", "5");
		assert.equal(stopped.out.trim(), "stopped", stopped.out);
		await eventually(
			() => alive(server.pid),
			(lives) => !lives,
		);
	});

	// Astra, review round 4 (open point a of round 3): the case above checks only that the server went. On the raw
	// socket a stop is answered `stopping` or, when the close ended the socket first, not at all (no order is promised),
	// never left hanging; the server exits 0 and frees its socket.
	it("ends on a stop asked on its socket, answering `stopping` or nothing, and exits 0", async (t) => {
		const home = await homeOf(t);
		const server = await foreground(t, home);
		const reply = await exchange(serverSocket(home.dataDir), { kind: "command", name: "stop" });
		assert.notEqual(reply.kind, "silent");
		if (reply.kind === "answered") assert.deepEqual(reply.answer, { kind: "answer", value: "stopping" });
		assert.equal(await server.exited, 0);
		assert.deepEqual(await exchange(serverSocket(home.dataDir), { kind: "status" }), { kind: "none" });
	});

	// Sol (S1), Astra (S1) and Opus (S5), review round 2: a foreground server that did not answer was reported "not
	// running" with exit 0 while it still held the data directory, and `pi-roam list` threw on it.
	it("says a hung foreground server does not answer, never that it is gone: stop and start fail, status and list say so (slow)", async (t) => {
		const home = await homeOf(t);
		const server = await foreground(t, home);
		process.kill(server.pid, "SIGSTOP");
		// None of these commands can change the hung server: let their unanswered asks wait together.
		const [stopped, status, list, json, start] = await Promise.all([
			home.roam("stop", "--wait", "1"),
			home.roam("status"),
			home.roam("list"),
			home.roam("list", "--json"),
			home.roam(),
		]);
		assert.equal(stopped.code, 1, stopped.out);
		assert.match(stopped.out, /does not answer.*it was not stopped/);
		assert.ok(alive(server.pid));
		assert.deepEqual([status.code, status.out.split("\n")[0]], [1, "not answering"]);
		assert.match(list.out, /^default\s+not answering\s/m);
		assert.equal((JSON.parse(json.out) as { pis: { state: string }[] }).pis[0]?.state, "notAnswering");
		// A start says so at once, not after its start time with "see the log" (Opus N4, Fable nit 3, review round 3).
		assert.equal(start.code, 1, start.out);
		assert.match(start.out, /the server on .* does not answer/);
		// `--wait 0` would disable the asks' timeouts, and a wait under 1 s kill a healthy server unasked (Opus, review
		// round 3, N8): refused.
		assert.equal((await home.roam("stop", "--wait", "0")).code, 2);
		assert.equal((await home.roam("stop", "--wait", "0.5")).code, 2);
		process.kill(server.pid, "SIGCONT");
		assert.equal((await home.roam("stop")).out.trim(), "stopped");
	});

	// Astra, review round 3 (B1): workers lead process groups of their own, so the kill of the supervisor's group left a
	// stuck worker alive, holding its store and its session's lock, after `pi-roam stop` said "killed".
	it("kills a session worker that does not stop along with its server, by the pids the server answers (slow)", async (t) => {
		const { roam, pids, withProbe, dataDir } = await homeOf(t);
		await withProbe();
		const first = await roam("--port", "0");
		assert.equal(first.code, 0, first.out);
		const started = await exchange(serverSocket(dataDir), { kind: "command", name: "probe.start" }, 60_000);
		assert.equal(started.kind, "answered", JSON.stringify(started));
		const { workers } = await pids();
		assert.equal(workers.length, 1);
		const worker = workers[0]!;
		process.kill(worker, "SIGSTOP");
		// The server's close waits 5 s for the stuck worker: longer than the wait.
		const stopped = await roam("stop", "--wait", "1");
		assert.equal(stopped.out.trim(), "killed", stopped.out);
		await eventually(
			() => alive(worker),
			(lives) => !lives,
		);
	});

	it("waits for a start that says its steps, printing each new one once", async (t) => {
		const { env, dataDir } = await homeOf(t);
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		const named = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
		t.after(() => named.kill("SIGKILL"));
		// A stand-in supervisor (so the command spawns none) and a server that says two steps, then runs.
		const supervisor = await takeSocket(supervisorSocket(dataDir), context, async () => ({
			kind: "supervising",
			pid: named.pid,
			server: named.pid,
		}));
		const steps = ["installing npm:@acme/tools", "installing npm:@acme/tools", "loading the plugins"];
		const server = await takeSocket(serverSocket(dataDir), context, async (request) => {
			const { kind } = request as { readonly kind: string };
			if (kind !== "status") return { kind: "unknown", name: "owner-link" };
			const step = steps.shift();
			return step === undefined
				? {
						kind: "running",
						pid: named.pid,
						workers: [],
						port: 4242,
						version: "test",
						startedAt: 0,
						applying: null,
						failedStarts: [],
						failing: [],
					}
				: { kind: "starting", pid: named.pid, workers: [], step };
		});
		// Released before the home's cleanup, which would otherwise ask these stand-ins to stop and kill.
		const ran = await run(process.execPath, [...COMMAND, "--port", "0"], { env, timeout: 60_000 }).finally(
			async () => {
				if (server.kind === "taken") await server.socket.release();
				if (supervisor.kind === "taken") await supervisor.socket.release();
			},
		);
		assert.match(ran.stdout, /port 4242/);
		assert.deepEqual(
			ran.stderr.split("\n").filter((line) => line.startsWith("starting: ")),
			["starting: installing npm:@acme/tools", "starting: loading the plugins"],
			"each new step said once",
		);
	});

	// Astra (S2) and Fable (S5), review round 3: a foreground server still starting answered the stop with its status;
	// nobody asked again, and the wait ended in a kill. A stand-in on the socket answers as such a server does.
	it("asks a server that starts again to stop until it runs its commands, and kills nothing", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		// The pid the stand-in names: a process the kill would hit, never this one.
		const named = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], { stdio: "ignore" });
		t.after(() => named.kill("SIGKILL"));
		let stops = 0;
		let running = false;
		const status = () =>
			running
				? { kind: "running", pid: named.pid, workers: [], port: 1, version: "test", startedAt: 0, failing: [] }
				: { kind: "starting", pid: named.pid, workers: [] };
		let taken: Awaited<ReturnType<typeof takeSocket>> | undefined;
		taken = await takeSocket(serverSocket(dataDir), context, async (request) => {
			if ((request as { kind: string }).kind === "status") return status();
			stops++;
			if (!running) {
				// Its commands are there from now on: the next ask runs.
				const answer = status();
				running = true;
				return answer;
			}
			setImmediate(() => void (taken?.kind === "taken" && taken.socket.release()));
			return { kind: "answer", value: "stopping" };
		});
		t.after(() => (taken?.kind === "taken" ? taken.socket.release() : undefined));
		const stopped = await roam("stop", "--wait", "3");
		assert.equal(stopped.out.trim(), "stopped", stopped.out);
		assert.equal(stops, 2);
		assert.ok(alive(named.pid!));
	});

	// Astra, review round 3 (nit): with no server, a supervisor that did not answer read as "starting".
	it("says a supervisor that does not answer does not, instead of starting (slow)", async (t) => {
		const { roam, dataDir, configDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		await mkdir(configDir, { recursive: true, mode: 0o700 });
		await writeFile(join(configDir, "pi.json"), "{}");
		// Held, answering nothing: as a hung supervisor.
		const silent = await takeSocket(supervisorSocket(dataDir), context);
		assert.equal(silent.kind, "taken");
		// Release before the home's cleanup: a stop on this stand-in would wait out another unanswered ask.
		const [status, list, json] = await Promise.all([roam("status"), roam("list"), roam("list", "--json")]).finally(
			() => silent.socket.release(),
		);
		assert.deepEqual([status.code, status.out.split("\n")[0]], [1, "supervisor not answering"]);
		assert.match(list.out, /^default\s+supervisor not answering\s/m);
		// The JSON's state is a code programs match, apart from the text's label.
		const listed = JSON.parse(json.out) as { pis: { name: string; state: string }[] };
		assert.deepEqual(
			listed.pis.map(({ name, state }) => ({ name, state })),
			[{ name: "default", state: "supervisorNotAnswering" }],
		);
	});

	// Windows only: there another process may hold a channel's pipe name (local-pipe.ts); a POSIX socket is proven by
	// its file.
	it(
		"says a holder that could not prove it is this Pi's by its code in the JSON, its label in the text",
		{
			skip: process.platform !== "win32",
		},
		async (t) => {
			const { roam, dataDir, configDir } = await homeOf(t, "release");
			await mkdir(dataDir, { recursive: true, mode: 0o700 });
			await mkdir(configDir, { recursive: true, mode: 0o700 });
			await writeFile(join(configDir, "pi.json"), "{}");
			const said = async () => {
				const [list, json] = await Promise.all([roam("list"), roam("list", "--json")]);
				const listed = JSON.parse(json.out) as { pis: { name: string; state: string }[] };
				return { text: list.out, codes: listed.pis.map(({ name, state }) => ({ name, state })) };
			};
			await unprovenHolder(t, supervisorSocket(dataDir));
			const supervisor = await said();
			assert.match(
				supervisor.text,
				/^default\s+supervisor's pipe held by a process that could not prove it is this Pi's\s/m,
			);
			assert.deepEqual(supervisor.codes, [{ name: "default", state: "supervisorUnproven" }]);
			await unprovenHolder(t, serverSocket(dataDir));
			const server = await said();
			assert.match(server.text, /^default\s+held by a process that could not prove it is this Pi's server\s/m);
			assert.deepEqual(server.codes, [{ name: "default", state: "unproven" }]);
		},
	);

	// Opus, review round 3 (S2): on Linux any local user can hold the abstract socket that guards a take; a start then
	// waited for ever, silently, and every `pi-roam` left a supervisor behind.
	it("fails a start whose take guard stays held, naming the guard (slow)", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		const guard = await processLock(`pi-roam-socket:${serverSocket(dataDir)}`, context);
		t.after(() => guard.release());
		const failed = await roam("server", "--port", "0");
		assert.equal(failed.code, 1, failed.out);
		assert.match(failed.out, /take guard of .*server\.sock stayed held for 10 s/);
	});

	// Astra, review round 4 (S3): a background start whose supervisor could not take its socket said "see the log", and
	// the log said nothing: the supervisor's stderr goes nowhere.
	it("fails a background start whose supervisor's take guard stays held, its log naming the guard (slow)", async (t) => {
		const { roam, dataDir, log } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		const guard = await processLock(`pi-roam-socket:${supervisorSocket(dataDir)}`, context);
		t.after(() => guard.release());
		const failed = await roam("--port", "0");
		assert.equal(failed.code, 1, failed.out);
		assert.ok(failed.out.includes(`did not start: it exited; see ${log}`), failed.out);
		assert.match(
			await readFile(log, "utf8"),
			/supervisor: could not take .*supervisor\.sock: .*take guard of .*supervisor\.sock stayed held for 10 s/,
		);
	});

	// Astra, review round 4 (nit): the kill asked the server and the supervisor at once and signalled both once the slower
	// had answered: with a server that did not answer, the supervisor's pid was 5 s old by then. The stand-in supervisor
	// names one process while an ask of the server is under way and another once none is: only the second may die.
	it("kills each holder by the pid it answered after the other's ask ended, never by one answered meanwhile (slow)", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		await mkdir(dataDir, { recursive: true, mode: 0o700 });
		// Leaders of process groups of their own, as a supervisor is.
		const [stale, fresh] = [0, 1].map(() => {
			const named = spawn(process.execPath, ["-e", "setInterval(() => {}, 1000)"], {
				detached: true,
				stdio: "ignore",
			});
			t.after(() => named.kill("SIGKILL"));
			return named;
		}) as [ChildProcess, ChildProcess];
		const died = new Promise<void>((resolve) => fresh.once("exit", () => resolve()));
		// A server that does not answer, its asks under way tracked.
		const asking = new Set<Socket>();
		const server = createServer((socket) => {
			asking.add(socket);
			// Read (and dropped): a socket nobody reads never sees its peer close.
			socket.resume();
			socket.on("error", () => {});
			socket.once("close", () => asking.delete(socket));
		});
		await new Promise<void>((resolve) => server.listen(serverSocket(dataDir), resolve));
		const supervisor = await takeSocket(supervisorSocket(dataDir), context, async (request) => {
			if ((request as { kind: string }).kind !== "status") return { kind: "stopping" };
			// An ask of the server that ended right before this one may be seen closing only in the next turn.
			if (asking.size > 0) await new Promise((resolve) => setImmediate(resolve));
			return { kind: "supervising", pid: (asking.size > 0 ? stale : fresh).pid, server: null };
		});
		const release = async () => {
			for (const socket of asking) socket.destroy();
			await new Promise((resolve) => server.close(resolve));
			if (supervisor.kind === "taken") await supervisor.socket.release();
		};
		t.after(() => (server.listening ? release() : undefined));
		// Killed, both holders go: the stop ends.
		void died.then(release);
		const stopped = await roam("stop", "--wait", "1");
		assert.equal(stopped.out.trim(), "killed", stopped.out);
		await died;
		assert.ok(alive(stale.pid!), "the pid answered while the server's ask was under way was not signalled");
	});

	// Astra, review round 2 (S2): of two `pi-roam` started at once on an empty Pi, the one whose supervisor lost the
	// socket to the other's said "the server did not start".
	it("starts once when two `pi-roam` start the Pi at once; both print its port", async (t) => {
		const { roam } = await homeOf(t, "release");
		const both = await Promise.all([roam("--port", "0"), roam("--port", "0")]);
		const ports = both.map(({ code, out }) => {
			assert.equal(code, 0, out);
			const port = /port (\d+)\. Open \S+$/m.exec(out)?.[1];
			assert.ok(port, out);
			return port;
		});
		assert.equal(ports[0], ports[1]);
	});

	// Astra (S2) and Opus (S6), review round 2: a stop the supervisor answered before it had started its server was
	// ignored; it started the server afterwards and ran on.
	it("a supervisor asked to stop while it starts ends without starting its server", async (t) => {
		const { home } = await homeOf(t);
		const dataDir = join(home, "supervised");
		await mkdir(dataDir, { mode: 0o700 });
		const started = join(home, "started");
		// A "server" that marks its start and never ends: only a stop ends the supervisor then.
		const server = [
			"-e",
			`require("node:fs").writeFileSync(${JSON.stringify(started)}, ""); setInterval(() => {}, 1000)`,
		];
		// Holding the guard of the supervisor's socket keeps it before its socket is in place, listening on its
		// temporary name (`local-socket.ts`): the stop reaches it there, at the earliest moment it can.
		const guard = await processLock(`pi-roam-socket:${supervisorSocket(dataDir)}`, context);
		const supervisor = spawn(process.execPath, [...SUPERVISOR, dataDir, dataDir, ...server], { stdio: "ignore" });
		t.after(() => supervisor.kill("SIGKILL"));
		const exited = new Promise<number | null>((resolve) => supervisor.once("exit", resolve));
		try {
			// Asked again until it listens: the file is there from the bind on, before the listen (Fable, review round 3,
			// nit 2).
			const reply = await eventually(
				async () => {
					const temporary = (await readdir(dataDir)).find((name) => name.startsWith("."));
					return temporary === undefined ? undefined : await exchange(join(dataDir, temporary), { kind: "stop" });
				},
				(found) => found?.kind === "answered",
			);
			assert.deepEqual(reply, { kind: "answered", answer: { kind: "stopping" } });
		} finally {
			await guard.release();
		}
		assert.equal(await exited, 0);
		await assert.rejects(access(started), { code: "ENOENT" });
	});

	// Astra, review round 4 (open point b of round 3): a stop after a crash is a stop, not a crash. Asked once the wait
	// is announced, it may come during the wait or after the server started again; asked once the server started again,
	// it ends that server. Either way the end state holds (`stoppedAfterCrash`).
	for (const [when, seen, suffix] of [
		["once the wait after the crash is announced", /the server exited with 1; starting it again in 1000 ms/, ""],
		["once the server started again", /starting it again in 1000 ms\n.* supervisor: the server starts/, " (slow)"],
	] as const) {
		it(`a supervisor stopped ${when} exits 0, leaves nothing running and starts nothing after${suffix}`, (t) =>
			stoppedAfterCrash(t, seen));
	}

	// Opus, review round 2 (B1, M23; N7): the supervisor's wait after a crash, doubled for each crash in a row. Read
	// from the supervisor's log, whose times are the supervisor's own: the test's polling adds nothing to them.
	it("waits 1 s before starting a crashed server again, then 2 s after the next crash (slow)", async (t) => {
		const { roam, pids, log: logFile } = await homeOf(t);
		assert.equal((await roam("--port", "0")).code, 0);
		let { pid } = await pids();
		for (const _ of [1, 2]) {
			process.kill(pid, "SIGKILL");
			pid = (await pids(pid)).pid;
		}
		const log = await readFile(logFile, "utf8");
		const said = [
			...log.matchAll(
				/^(\S+) supervisor: (?:the server exited with \d+; starting it again in (\d+) ms|the server starts)/gm,
			),
		];
		const lines = said.map(([, at, delay]) => ({
			at: Date.parse(at!),
			delay: delay === undefined ? undefined : Number(delay),
		}));
		// Started, crashed, started, crashed, started.
		assert.deepEqual(
			lines.map(({ delay }) => delay),
			[undefined, 1000, undefined, 2000, undefined],
		);
		for (const index of [1, 3]) {
			const waited = lines[index + 1]!.at - lines[index]!.at;
			assert.ok(waited >= lines[index]!.delay!, `waited ${waited} ms of ${lines[index]!.delay} ms`);
		}
	});

	// Sol, review round 2 (S2): a failed store left the server answering "running" on a closed host.
	it("ends a server whose store failed, and its supervisor starts it again (slow)", async (t) => {
		const { roam, pids, withProbe, dataDir, log: logFile } = await homeOf(t);
		await withProbe();
		const first = await roam("--port", "0");
		assert.equal(first.code, 0, first.out);
		const { pid, supervisor } = await pids();
		// Another connection holds the store's write lock: the server's next commit fails after SQLite's busy wait.
		const blocker = new DatabaseSync(join(dataDir, "server", "store.sqlite"), { timeout: 0 });
		blocker.exec("BEGIN IMMEDIATE");
		try {
			// The probe's command commits.
			await exchange(serverSocket(dataDir), { kind: "command", name: "probe.commit" }, 30_000);
		} finally {
			blocker.exec("ROLLBACK");
			blocker.close();
		}
		const after = await pids(pid);
		assert.equal(after.supervisor, supervisor);
		const log = await readFile(logFile, "utf8");
		assert.match(log, /storage_failed/);
		assert.match(log, /the server exited with 1/);
	});

	// Opus (N10) and Astra (S6), review round 2: `stop` and `status` asked the sockets of a data directory others could
	// have written to, and `stop` signalled the pids their answers named.
	it("refuses to ask the sockets of a data directory that is not private", async (t) => {
		const { roam, dataDir } = await homeOf(t, "release");
		assert.equal((await roam("--port", "0")).code, 0);
		await chmod(dataDir, 0o755);
		try {
			for (const command of ["status", "stop", "apply"]) {
				const refused = await roam(command);
				assert.equal(refused.code, 1, command);
				assert.match(refused.out, /is not private/, command);
			}
		} finally {
			await chmod(dataDir, 0o700);
		}
	});

	// An apply is the control plugin's command over the socket.
	it("applies the changed plugins with `pi-roam apply`, and fails on a Pi that does not run", async (t) => {
		const { roam } = await homeOf(t);
		assert.equal((await roam("apply")).code, 1);
		assert.equal((await roam("--port", "0")).code, 0);
		const applied = await roam("apply");
		assert.equal(applied.code, 0, applied.out);
		assert.match(applied.out, /^applied$/m);
	});

	// Opus, review round 2 (N12): the server's log kept a looser mode it had.
	it("keeps the server's log private, also when it existed looser", async (t) => {
		const { roam, log } = await homeOf(t, "release");
		await mkdir(dirname(log), { recursive: true });
		await writeFile(log, "");
		await chmod(log, 0o644);
		assert.equal((await roam("--port", "0")).code, 0);
		assert.equal((await stat(log)).mode & 0o777, 0o600);
	});

	it("warns once in the server's log for each environment variable set by its name before the rename", async (t) => {
		const { roam, env, log } = await homeOf(t, "release");
		env.P4_RADIUS_GATEWAY = "not an origin";
		env.P4_PI_ENV_DAEMONS = "/nowhere";
		assert.equal((await roam("--port", "0")).code, 0);
		const warned = (text: string) => [...text.matchAll(/warning: (pi-roam: P4_\w+ is no longer read; set \w+)$/gm)];
		const text = await eventually(
			() => readFile(log, "utf8"),
			(read) => warned(read).length >= 2,
		);
		assert.deepEqual(
			warned(text).map(([, line]) => line),
			[
				"pi-roam: P4_RADIUS_GATEWAY is no longer read; set PI_ROAM_RADIUS_GATEWAY",
				"pi-roam: P4_PI_ENV_DAEMONS is no longer read; set PI_ROAM_PI_ENV_DAEMONS",
			],
		);
	});

	it("fails at once when the server cannot start, without waiting out its start time", async (t) => {
		const { roam } = await homeOf(t, "release");
		const busy = createServer();
		await new Promise<void>((resolve) => busy.listen(0, "127.0.0.1", resolve));
		try {
			const port = (busy.address() as { readonly port: number }).port;
			const failed = await roam("--port", String(port));
			assert.equal(failed.code, 1);
			// The early end says why, from the failure the supervisor kept; waiting out the start's 30 s would say it is still
			// starting (ERNDL-1412: an upper bound on the elapsed time, 15 s, then 30 s, failed under four suites at once on a
			// busy machine).
			assert.match(
				failed.out,
				new RegExp(`did not start:\\n {2}cannot listen on 127\\.0\\.0\\.1:${port}: the port is in use\\nsee `),
				"the start says why it failed",
			);
		} finally {
			busy.close();
		}
	});
});

/**
 * Another process's hold of the pipe of the channel `path` (Windows), until the case ends: it answers each nonce with a
 * proof made of no key, beside a key file it did not write, so it never proves it is this Pi's.
 */
async function unprovenHolder(t: TestContext, path: string): Promise<void> {
	const sockets = new Set<Socket>();
	const server = createServer((socket) => {
		sockets.add(socket);
		socket.setEncoding("utf8");
		socket.on("data", () => socket.write(`${"0".repeat(64)}\n`));
	});
	await new Promise<void>((resolve) => server.listen(pipeOf(path), resolve));
	await writeFile(join(dirname(path), `${basename(path, ".sock")}.key`), "a".repeat(64));
	t.after(() => {
		for (const socket of sockets) socket.destroy();
		return new Promise<void>((resolve) => server.close(() => resolve()));
	});
}
