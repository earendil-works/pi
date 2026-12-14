// Test connection, run on the server: the chain a connection takes, one step at a time, each reported as it runs
// (`report` gets every new state of the run). Reach: the host's route, then DNS and TCP with a timeout (refused,
// timed out, no such host); every sign-in but this machine's own SSH setup goes by the route file alone (`route.ts`:
// no jump host, proxy command, include or match of the server user's configuration), and the owner's own setup through
// a proxy is left to the sign-in, never showing the proxy. Host key: the keys the host presents, against the ones
// trusted for the test (a changed one is a red finding naming both fingerprints, never trusted silently) and, on first
// contact, the server user's `~/.ssh/known_hosts`; a new key stops the run for the person's Trust. Sign-in: a
// password through a master connection the test starts (its password through the askpass broker), a key through a
// throwaway agent, the machine's own setup as ssh has it; a refusal names the methods the host offers. Pi's key may
// first be installed with the password. Pi on the host: detect the system, deploy the daemon, start it; its system,
// home and round-trip time. A failed step says in plain words what went wrong and what to do, ssh's own words as its
// details. The run never rejects: any failure ends it as a failed step. `signal` ends it early (its deadline, a newer
// test, the server's end): what it started (a known-hosts file of the trusted keys, an agent, a master, ssh
// processes) lives in a folder of its own and is stopped and gone, awaited, at its end.

import { execFile, spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { lookup } from "node:dns/promises";
import { mkdir, rm, writeFile } from "node:fs/promises";
import { Socket } from "node:net";
import { homedir } from "node:os";
import { join } from "node:path";
import { BACKGROUND_CONTEXT, type MessageData, type Problem } from "@earendil-works/p4/v1";
import {
	acceptHostKey,
	type PiEnvDaemons,
	type SshTarget as PiEnvTarget,
	RemoteExecutionEnv,
	scanHostKey,
	sshArguments,
	sshConnection,
} from "@earendil-works/p4/v1/server";
import { Agent } from "./agent.ts";
import type { AskpassBroker } from "./askpass.ts";
import type { SshAddress, SshHostId } from "./contract.ts";
import { fingerprintOf } from "./fingerprint.ts";
import { type Master, PASSWORD_ASKS, startMaster } from "./master.ts";
import { messages } from "./messages.ts";
import type { StepFacts, TestRun } from "./own.ts";
import { problemOf } from "./problems.ts";
import { type RouteAuth, routeOf, writeRoute } from "./route.ts";
import { connectTo } from "./ssh-connection.ts";

/** How the test signs in: a password, a key (with its public key and passphrase), or the machine's own setup. */
export type TestSignIn =
	| { readonly kind: "password"; readonly password: Buffer }
	| {
			readonly kind: "key";
			readonly privateKey: Buffer;
			readonly passphrase: Buffer | undefined;
			readonly publicKey: string;
	  }
	| { readonly kind: "system"; readonly identityFile: string | undefined };

/**
 * What a test checks: the address, the host keys trusted for it, the sign-in (none: the host key only), and a key to
 * install first.
 */
export type TestPlan = {
	readonly address: SshAddress;
	readonly hostKeys: readonly string[];
	readonly signIn: TestSignIn | undefined;
	/** Pi's key, installed with this password before the sign-in is checked with the key. */
	readonly install: { readonly publicKey: string; readonly password: Buffer } | undefined;
};

/** What a test uses on the server: the askpass broker, a private folder, and the daemons p4 finds. */
export type TestTools = {
	readonly broker: AskpassBroker;
	readonly dir: string;
	readonly daemons: () => PiEnvDaemons;
};

/** How long reaching the host may take. */
const REACH_MS = 10_000;

/** The alias a test's trusted keys are written under, in its own known-hosts file. */
const TEST_ALIAS = "p4-ssh-test";

/** The steps in order, waiting. */
const STEPS = ["reach", "hostKey", "signIn", "pi"] as const;

/** A step's name. */
type StepName = (typeof STEPS)[number];

/** Runs the test of `plan` as run `id`, reporting each state of it, until `signal` ends it; resolves with the last. */
export async function runTest(
	id: string,
	plan: TestPlan,
	tools: TestTools,
	report: (run: TestRun) => void,
	signal: AbortSignal,
): Promise<TestRun> {
	let run: TestRun = {
		run: id,
		status: "running",
		steps: STEPS.map((step) => ({ step, status: "waiting", message: null, details: "", facts: NO_FACTS })),
		hostKey: null,
	};
	// Set once the run ended: steps still unwinding after a deadline change nothing shown.
	let finished = false;
	const set = (next: TestRun) => {
		if (finished) return;
		run = next;
		report(next);
	};
	const step = (name: StepName, change: Partial<TestRun["steps"][number]>) =>
		set({ ...run, steps: run.steps.map((one) => (one.step === name ? { ...one, ...change } : one)) });
	const end = (status: TestRun["status"]) => {
		set({
			...run,
			status,
			steps: run.steps.map((one) => (one.status === "waiting" ? { ...one, status: "skipped" } : one)),
		});
		finished = true;
		return run;
	};
	const home = join(tools.dir, `t-${randomBytes(4).toString("hex")}`);
	const cleanups: (() => Promise<void>)[] = [];
	const ended = new Promise<never>((_resolve, reject) => {
		const stop = () => reject(signal.reason);
		if (signal.aborted) stop();
		else signal.addEventListener("abort", stop, { once: true });
	});
	ended.catch(() => {});
	let work: Promise<void> | undefined;
	try {
		await mkdir(home, { mode: 0o700 });
		work = steps(plan, tools, home, cleanups, signal, step, set, () => run);
		// The steps' work or the run's end, whichever comes first.
		await Promise.race([work, ended]);
		return end(
			run.steps.some(({ status }) => status === "failed") ? "failed" : finalStatus(run, plan.signIn !== undefined),
		);
	} catch (error) {
		// Any failure (the deadline too) ends the run as a failed step: the one running, else the first waiting.
		const failed =
			run.steps.find(({ status }) => status === "running") ?? run.steps.find(({ status }) => status === "waiting");
		const problem: Problem = signal.aborted
			? { message: messages.message("testTimedOut"), details: "" }
			: problemOf(error);
		if (failed !== undefined) step(failed.step, { status: "failed", ...problem });
		return end("failed");
	} finally {
		// What the steps start after the end stops by `signal` (its children killed): wait for them, then stop the rest.
		await work?.catch(() => {});
		for (const cleanup of cleanups.reverse()) await cleanup().catch(() => {});
		await rm(home, { recursive: true, force: true });
	}
}

/**
 * The status of a run whose steps all ended: attention while a key waits for Trust, else passed when it signed in
 * (`signedIn`: a sign-in was tested, and Pi on the host with it), checked when it tested the host key only.
 */
function finalStatus(run: TestRun, signedIn: boolean): TestRun["status"] {
	if (run.steps.some(({ status }) => status === "attention")) return "attention";
	return signedIn ? "passed" : "checked";
}

/** A step that found nothing (yet). */
const NO_FACTS: StepFacts = {};

/** The steps of `plan`'s test, in order; a step that fails or waits ends them. */
async function steps(
	plan: TestPlan,
	tools: TestTools,
	home: string,
	cleanups: (() => Promise<void>)[],
	signal: AbortSignal,
	step: (name: StepName, change: Partial<TestRun["steps"][number]>) => void,
	set: (next: TestRun) => void,
	current: () => TestRun,
): Promise<void> {
	// Reach.
	const own = plan.signIn?.kind === "system";
	step("reach", { status: "running" });
	const reached = await reach(plan.address, own);
	step("reach", reached);
	if (reached.status === "failed") return;
	// Host key, through the route file unless the owner's own setup decides the route.
	step("hostKey", { status: "running" });
	const auth: RouteAuth = plan.signIn?.kind === "password" ? "password" : "key";
	const route = join(home, "route");
	if (!own) await writeRoute(route, plan.address, auth);
	const target: PiEnvTarget = {
		...addressOf(plan.address),
		knownHostsFile: join(home, "known_hosts"),
		hostKeyAlias: TEST_ALIAS,
		...(own ? {} : { configFile: route }),
	};
	const finding = await hostKeyFinding(plan.address, plan.hostKeys, { ...target, knownHostsFile: join(home, "scan") });
	if (finding.kind === "failed") {
		step("hostKey", { status: "failed", ...finding.problem });
		return;
	}
	set({ ...current(), hostKey: finding.finding });
	const { match } = finding.finding;
	if (match !== "trusted") {
		step("hostKey", {
			status: match === "changed" ? "failed" : "attention",
			message: hostKeyMessage(finding.finding, plan.hostKeys),
		});
		return;
	}
	step("hostKey", { status: "passed", message: messages.message("keyTrusted") });
	await acceptHostKey(
		target,
		plan.hostKeys.map((key) => `${TEST_ALIAS} ${key}`),
	);
	// Sign-in, once one is chosen.
	const way = plan.signIn;
	if (way === undefined) return;
	step("signIn", { status: "running" });
	const signedIn = await signIn(plan, way, target, home, tools, cleanups, signal);
	if (signedIn.kind === "failed") {
		step("signIn", { status: "failed", ...signedIn.problem });
		return;
	}
	step("signIn", { status: "passed" });
	// Pi on the host.
	step("pi", { status: "running" });
	step("pi", await piOnHost(signedIn.target, tools, signal));
}

/** An address as pi-env's target takes it. */
function addressOf(address: SshAddress): Pick<PiEnvTarget, "host" | "user" | "port"> {
	const { host, user, port } = address;
	return { host, ...(user === undefined ? {} : { user }), ...(port === undefined ? {} : { port }) };
}

/** A step's outcome: its status, message, details and facts. */
type StepOutcome = {
	readonly status: "passed" | "failed" | "skipped";
	readonly message: MessageData | null;
	readonly details: string;
	readonly facts: StepFacts;
};

/**
 * Reaches `address`: its route, then its name and port. Through a proxy only the owner's own setup (`own`) may go,
 * and then the sign-in checks it; the proxy is never shown.
 */
async function reach(address: SshAddress, own: boolean): Promise<StepOutcome> {
	const route = await routeOf(address);
	if (route.proxy) {
		return own
			? { status: "skipped", message: messages.message("throughProxy"), details: "", facts: NO_FACTS }
			: { status: "failed", message: messages.message("needsJump"), details: "", facts: NO_FACTS };
	}
	let ip: string;
	try {
		ip = (await lookup(route.hostname)).address;
	} catch (error) {
		return { status: "failed", message: messages.message("noSuchHost"), details: String(error), facts: NO_FACTS };
	}
	const facts: StepFacts = { address: ip, port: route.port };
	const outcome = await new Promise<{ readonly message: MessageData; readonly details: string } | null>((resolve) => {
		const socket = new Socket();
		socket.setTimeout(REACH_MS);
		socket.once("connect", () => {
			socket.destroy();
			resolve(null);
		});
		socket.once("timeout", () => {
			socket.destroy();
			resolve({ message: messages.message("timedOut"), details: `no answer from ${ip} port ${route.port}` });
		});
		socket.once("error", (error: NodeJS.ErrnoException) =>
			resolve({
				message:
					error.code === "ECONNREFUSED"
						? messages.message("refused")
						: error.code === "ETIMEDOUT"
							? messages.message("timedOut")
							: messages.message("unreachable"),
				details: error.message,
			}),
		);
		socket.connect(route.port, ip);
	});
	return outcome === null
		? { status: "passed", message: null, details: "", facts }
		: { status: "failed", ...outcome, facts };
}

/** What the host-key step found, or why it couldn't look. */
type Finding =
	| { readonly kind: "found"; readonly finding: NonNullable<TestRun["hostKey"]> }
	| { readonly kind: "failed"; readonly problem: Problem };

/** The keys `address` presents (scanned through `scan`), against `trusted` and the server user's known hosts. */
async function hostKeyFinding(address: SshAddress, trusted: readonly string[], scan: PiEnvTarget): Promise<Finding> {
	let lines: string[];
	try {
		lines = (await scanHostKey({ ...scan, hostKeyAlias: TEST_ALIAS })).lines;
	} catch (error) {
		return { kind: "failed", problem: problemOf(error) };
	}
	const presented = lines.map((line) => {
		const key = line.trim().split(/\s+/).slice(1, 3).join(" ");
		return { key, ...fingerprintOf(key) };
	});
	const finding = (match: "trusted" | "known" | "new" | "changed") => ({
		kind: "found" as const,
		finding: { match, presented },
	});
	if (presented.some(({ key }) => trusted.includes(key))) return finding("trusted");
	if (trusted.length > 0) return finding("changed");
	const known = await knownToUser(address);
	return finding(presented.some(({ key }) => known.includes(key)) ? "known" : "new");
}

/** The keys the server user's `~/.ssh/known_hosts` holds for `address` (`ssh-keygen -F`), as `<type> <key>`. */
async function knownToUser(address: SshAddress): Promise<readonly string[]> {
	const name = address.port === undefined || address.port === 22 ? address.host : `[${address.host}]:${address.port}`;
	const printed = await new Promise<string>((resolve) =>
		execFile("ssh-keygen", ["-F", name, "-f", join(homedir(), ".ssh", "known_hosts")], (error, stdout) =>
			resolve(error === null ? stdout : ""),
		),
	);
	return printed
		.split("\n")
		.filter((line) => line !== "" && !line.startsWith("#"))
		.map((line) => line.trim().split(/\s+/).slice(1, 3).join(" "));
}

/**
 * What the host-key step tells: the new key's fingerprint, a match with known hosts, or both sides of a change (the
 * `trusted` keys' fingerprints and the presented ones).
 */
function hostKeyMessage(finding: NonNullable<TestRun["hostKey"]>, trusted: readonly string[]): MessageData {
	switch (finding.match) {
		case "known":
			return messages.message("keyKnown");
		case "changed":
			return messages.message(
				"keyChanged",
				trusted.map((key) => fingerprintOf(key).fingerprint).join(", "),
				finding.presented.map(({ fingerprint }) => fingerprint).join(", "),
			);
		case "trusted":
			return messages.message("keyTrusted");
		case "new":
			return messages.message("keyNew");
	}
}

/** The sign-in's outcome: the target the rest connects with, or why it failed. */
type SignedIn =
	| { readonly kind: "passed"; readonly target: PiEnvTarget }
	| { readonly kind: "failed"; readonly problem: Problem };

/** Signs in to `target` by `way` (installing Pi's key first, with the password, when `plan` asks). */
async function signIn(
	plan: TestPlan,
	way: TestSignIn,
	target: PiEnvTarget,
	home: string,
	tools: TestTools,
	cleanups: (() => Promise<void>)[],
	signal: AbortSignal,
): Promise<SignedIn> {
	try {
		if (plan.install !== undefined) {
			const install = { ...target, configFile: join(home, "install-route") };
			await writeRoute(install.configFile, plan.address, "password");
			const master = await passwordMaster(install, plan.install.password, home, tools, cleanups);
			await sshRun({ ...install, controlPath: master.controlPath }, installCommand(plan.install.publicKey), signal);
			await master.close();
		}
		switch (way.kind) {
			case "password": {
				const master = await passwordMaster(target, way.password, home, tools, cleanups);
				return { kind: "passed", target: { ...target, controlPath: master.controlPath } };
			}
			case "key": {
				const agentHome = join(home, "a");
				const agent = new Agent({
					dir: agentHome,
					pidFile: join(agentHome, "agent.pid"),
					socket: join(agentHome, "agent.sock"),
				});
				cleanups.push(() => agent.close());
				const grant = way.passphrase === undefined ? undefined : tools.broker.grant(way.passphrase);
				try {
					// A throwaway agent's key belongs to no host.
					await agent.load("" as SshHostId, way.publicKey, way.privateKey, grant?.env);
				} finally {
					grant?.revoke();
				}
				const publicFile = join(home, "key.pub");
				await writeFile(publicFile, `${way.publicKey}\n`, { mode: 0o600 });
				const keyed = { ...target, identityFile: publicFile, identityAgent: await agent.socket() };
				await sshRun(keyed, "exit 0", signal);
				return { kind: "passed", target: keyed };
			}
			case "system": {
				const own = way.identityFile === undefined ? target : { ...target, identityFile: way.identityFile };
				await sshRun(own, "exit 0", signal);
				return { kind: "passed", target: own };
			}
		}
	} catch (error) {
		return { kind: "failed", problem: problemOf(error) };
	}
}

/** A master connection signed in to `target` with `password`, its socket in `home`, ended with the run. */
async function passwordMaster(
	target: PiEnvTarget,
	password: Buffer,
	home: string,
	tools: TestTools,
	cleanups: (() => Promise<void>)[],
): Promise<Master> {
	const grant = tools.broker.grant(password, PASSWORD_ASKS);
	try {
		const master = await startMaster(
			target,
			join(home, `m-${randomBytes(3).toString("hex")}`),
			grant.env,
			async (child) => {
				// Owned by the run from its spawn: its end stops it.
				cleanups.push(async () => {
					child.kill();
				});
			},
		);
		cleanups.push(() => master.close());
		return master;
	} finally {
		grant.revoke();
	}
}

/** The remote command that adds `publicKey` to `~/.ssh/authorized_keys` once (POSIX hosts). */
function installCommand(publicKey: string): string {
	const quoted = `'${publicKey.trim().replaceAll("'", "'\\''")}'`;
	return `umask 077; mkdir -p ~/.ssh && touch ~/.ssh/authorized_keys && (grep -qxF ${quoted} ~/.ssh/authorized_keys || printf '%s\\n' ${quoted} >> ~/.ssh/authorized_keys)`;
}

/**
 * Runs `command` on `target` over ssh, killed when `signal` ends the run; rejects with ssh's own words. Settles only
 * once ssh exited: the run's end removes the files its command line names.
 */
function sshRun(target: PiEnvTarget, command: string, signal: AbortSignal): Promise<void> {
	return new Promise((resolve, reject) => {
		// Spawned with an aborted signal, ssh would start only to be killed.
		if (signal.aborted) return reject(signal.reason);
		const child = spawn("ssh", [...sshArguments(target), command], { stdio: ["ignore", "ignore", "pipe"], signal });
		let stderr = "";
		let failure: Error | undefined;
		child.stderr.on("data", (chunk: Buffer) => {
			stderr += chunk.toString("utf8");
		});
		// An abort tells `error` as it kills ssh, before ssh exited; a program that never started may tell no `close`.
		child.once("error", (error) => {
			if (child.pid === undefined) reject(error);
			else failure = error;
		});
		child.once("close", (code, closeSignal) => {
			if (failure !== undefined) reject(failure);
			else if (code === 0) resolve();
			else reject(new Error(stderr.trim() || `ssh exited ${code ?? closeSignal}`));
		});
	});
}

/** Starts Pi on the host over `target`: its system, home and round-trip time. */
async function piOnHost(target: PiEnvTarget, tools: TestTools, signal: AbortSignal): Promise<StepOutcome> {
	const { connection } = connectTo({ ...target, revision: 0 }, { sshConnection, piEnvDaemons: tools.daemons });
	try {
		const info = await connection.info(signal);
		const env = new RemoteExecutionEnv({ connection, id: "pi.ssh:test", cwd: info.home });
		const started = performance.now();
		await env.exists(info.home, BACKGROUND_CONTEXT);
		const roundTrip = Math.max(1, Math.round(performance.now() - started));
		return {
			status: "passed",
			message: null,
			details: "",
			facts: { system: `${info.os} ${info.arch}`, home: info.home, roundTripMs: roundTrip },
		};
	} catch (error) {
		return { status: "failed", ...problemOf(error), facts: NO_FACTS };
	} finally {
		// Awaited: a detection or deployment under way stops, and its ssh and the daemon's are gone before the run ends.
		await connection.close();
	}
}
