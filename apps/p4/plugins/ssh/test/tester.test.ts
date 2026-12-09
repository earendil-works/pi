// Test connection (`tester.ts`) against a disposable sshd, step by step: a pasted key without a passphrase passes
// every step (the system, home and round trip shown); a passphrase-protected key opens through the askpass broker; the
// reach step tells a refused port and a host that doesn't exist; the host-key step finds a new key, a key matching the
// server user's `~/.ssh/known_hosts`, and a changed key (failed, naming both fingerprints); the sign-in step names the
// methods the host offers when it refuses; the Pi step tells a system p4 has no daemon for; a run without a sign-in
// stops after the host key; a wrong password through the broker and a master is refused naming the methods; a run
// never rejects, and ends at its deadline as a failed step with nothing left running. A password that signs in runs in
// `password.e2e.test.ts` (it needs a real account's password).

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, beforeEach, describe, it } from "node:test";
import type { MessageData } from "@earendil-works/p4/v1";
import { piEnvDaemons } from "@earendil-works/p4/v1/server";
import { AskpassBroker } from "../askpass.ts";
import type { TestRun } from "../contract.ts";
import { fingerprintOf } from "../fingerprint.ts";
import { runTest, type TestPlan, type TestSignIn } from "../tester.ts";
import { freePort, SSHD_SKIP, type Sshd, startSshd } from "./sshd.ts";

let sshd: Sshd;
let dir: string;
let broker: AskpassBroker;
let plain: { readonly key: string; readonly publicKey: string };
let locked: { readonly key: string; readonly publicKey: string };

before(async () => {
	if (SSHD_SKIP !== false) return;
	sshd = await startSshd();
	dir = await mkdtemp(join(tmpdir(), "p4-ssh-tester-"));
	broker = await AskpassBroker.start(dir);
	plain = newKey("");
	locked = newKey("open sesame");
	await sshd.authorize(plain.publicKey);
	await sshd.authorize(locked.publicKey);
});

after(async () => {
	await broker?.close();
	await sshd?.close();
	if (dir !== undefined) await rm(dir, { recursive: true, force: true });
});

let home: string | undefined;

beforeEach(() => {
	if (home !== undefined) process.env.HOME = home;
	home = process.env.HOME;
});

/** A new private key with `passphrase` (`""`: none): its text and public key line. */
function newKey(passphrase: string): { readonly key: string; readonly publicKey: string } {
	const file = join(dir, `key-${Math.random().toString(16).slice(2)}`);
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", passphrase, "-f", file]);
	return {
		key: execFileSync("cat", [file], { encoding: "utf8" }),
		publicKey: execFileSync("cat", [`${file}.pub`], { encoding: "utf8" }).trim(),
	};
}

/** Signing in with `key` (and `passphrase`). */
function withKey(key: { readonly key: string; readonly publicKey: string }, passphrase?: string): TestSignIn {
	return {
		kind: "key",
		privateKey: Buffer.from(key.key),
		passphrase: passphrase === undefined ? undefined : Buffer.from(passphrase),
		publicKey: key.publicKey,
	};
}

/** The local sshd's address. */
function local(): TestPlan["address"] {
	return { host: "127.0.0.1", port: sshd.port, user: userInfo().username };
}

/** Runs a test of `plan` until `signal` ends it; its last state. */
function test(plan: Partial<TestPlan>, signal = new AbortController().signal): Promise<TestRun> {
	return runTest(
		"run",
		{ address: local(), hostKeys: [sshd.hostKey], signIn: undefined, install: undefined, ...plan },
		{ broker, dir, daemons: piEnvDaemons },
		() => {},
		signal,
	);
}

/** Step `name` of `run`. */
function stepOf(run: TestRun, name: TestRun["steps"][number]["step"]) {
	return run.steps.find((step) => step.step === name)!;
}

/** A message's key. */
function keyOf(message: MessageData | null): string | undefined {
	return message?.key;
}

describe("Test connection", { skip: SSHD_SKIP }, () => {
	it("a pasted key without a passphrase passes every step, with the system, home and round trip", async () => {
		const run = await test({ signIn: withKey(plain) });
		assert.deepEqual(
			run.steps.map(({ step, status }) => [step, status]),
			[
				["reach", "passed"],
				["hostKey", "passed"],
				["signIn", "passed"],
				["pi", "passed"],
			],
			"every step passed",
		);
		assert.equal(run.status, "passed");
		const facts = stepOf(run, "pi").facts.map(({ value }) => value);
		assert.ok(facts.includes(sshd.home), "the home is shown");
		assert.ok(
			facts.some((value) => /^\d+ ms$/.test(value)),
			"the round trip is shown",
		);
	});

	it("a pasted key with a passphrase opens through the askpass broker", async () => {
		const run = await test({ signIn: withKey(locked, "open sesame") });
		assert.equal(stepOf(run, "signIn").status, "passed", "the passphrase opened the key");
		assert.equal(run.status, "passed");
	});

	it("reach: tells a refused port and a host that doesn't exist", async () => {
		const closed = await freePort();
		const refused = await test({ address: { ...local(), port: closed }, signIn: withKey(plain) });
		assert.deepEqual(
			[stepOf(refused, "reach").status, keyOf(stepOf(refused, "reach").message)],
			["failed", "refused"],
		);
		assert.equal(stepOf(refused, "hostKey").status, "skipped", "nothing after a failed step runs");
		const missing = await test({ address: { host: "no-such-host.invalid" }, signIn: withKey(plain) });
		assert.equal(keyOf(stepOf(missing, "reach").message), "noSuchHost", "a host that doesn't exist");
	});

	it("host key: new on first contact, known from ~/.ssh/known_hosts, and changed (failed, both fingerprints)", async () => {
		const fresh = await test({ hostKeys: [], signIn: withKey(plain) });
		assert.deepEqual([fresh.status, fresh.hostKey?.match], ["attention", "new"], "a new key waits for Trust");
		assert.deepEqual(
			fresh.hostKey?.presented.map(({ fingerprint }) => fingerprint),
			[fingerprintOf(sshd.hostKey).fingerprint],
			"the presented fingerprint is the host key's own",
		);
		const userHome = join(dir, "user-home");
		await mkdir(join(userHome, ".ssh"), { recursive: true });
		await writeFile(join(userHome, ".ssh", "known_hosts"), `[127.0.0.1]:${sshd.port} ${sshd.hostKey}\n`);
		process.env.HOME = userHome;
		const known = await test({ hostKeys: [], signIn: withKey(plain) });
		assert.equal(known.hostKey?.match, "known", "it matches the server user's known hosts");
		const other = newKey("").publicKey.split(" ").slice(0, 2).join(" ");
		const changed = await test({ hostKeys: [other], signIn: withKey(plain) });
		assert.deepEqual([changed.status, changed.hostKey?.match], ["failed", "changed"], "a changed key fails");
		const params = stepOf(changed, "hostKey").message?.params ?? [];
		assert.ok(
			JSON.stringify(params).includes(fingerprintOf(other).fingerprint) &&
				JSON.stringify(params).includes(fingerprintOf(sshd.hostKey).fingerprint),
			"the warning names both fingerprints",
		);
	});

	it("sign-in: a key the host doesn't know is refused, naming the methods it offers", async () => {
		const run = await test({ signIn: withKey(newKey("")) });
		const signIn = stepOf(run, "signIn");
		assert.deepEqual(
			[signIn.status, keyOf(signIn.message)],
			["failed", "signInRefused"],
			"the host refused the sign-in",
		);
		assert.match(JSON.stringify(signIn.message?.params), /publickey/, "the methods the host offers");
	});

	it("sign-in: a wrong password, through the broker and a master, is refused naming the methods", async () => {
		const offering = await startSshd({ passwords: true });
		try {
			const address = { ...local(), port: offering.port };
			const password: TestSignIn = { kind: "password", password: Buffer.from("not the account's password") };
			const run = await test({ address, hostKeys: [offering.hostKey], signIn: password });
			const signIn = stepOf(run, "signIn");
			assert.deepEqual(
				[signIn.status, keyOf(signIn.message)],
				["failed", "signInRefused"],
				"a wrong password is refused, not a bare failure",
			);
			assert.match(
				JSON.stringify(signIn.message?.params),
				/password/,
				"the methods the host offers, password among them",
			);
		} finally {
			await offering.close();
		}
	});

	it("Pi on the host: a system p4 has no daemon for", async () => {
		const empty = join(dir, "no-daemons");
		await mkdir(empty, { recursive: true });
		const named = process.env.P4_PI_ENV_DAEMONS;
		process.env.P4_PI_ENV_DAEMONS = empty;
		try {
			const run = await test({ signIn: withKey(plain) });
			assert.deepEqual([stepOf(run, "pi").status, keyOf(stepOf(run, "pi").message)], ["failed", "noDaemon"]);
		} finally {
			if (named === undefined) delete process.env.P4_PI_ENV_DAEMONS;
			else process.env.P4_PI_ENV_DAEMONS = named;
		}
	});

	it("never rejects: a failure inside a step ends the run as a failed step", async () => {
		// Two trusted keys of one type: trusting them fails inside the run (the schema refuses them before a run).
		const other = newKey("").publicKey.split(" ").slice(0, 2).join(" ");
		const run = await test({ hostKeys: [sshd.hostKey, other], signIn: withKey(plain) });
		assert.equal(run.status, "failed", "the run resolved, failed");
		assert.ok(
			run.steps.some(({ status }) => status === "failed"),
			"a failed step says what went wrong",
		);
	});

	it("ends at its deadline as a failed step, its children stopped", async () => {
		const stop = new AbortController();
		const running = test({ signIn: withKey(plain) }, stop.signal);
		stop.abort();
		const run = await running;
		assert.equal(run.status, "failed", "stopped at the deadline");
		assert.ok(
			run.steps.some(({ status, message }) => status === "failed" && keyOf(message) === "testTimedOut"),
			"the failed step says the test took too long",
		);
		const left = execFileSync("sh", ["-c", `pgrep -f "${dir}/t-" || true`], { encoding: "utf8" }).trim();
		assert.equal(left, "", "nothing the run started is left running");
	});

	it("a run without a sign-in stops after the host key", async () => {
		const run = await test({});
		assert.deepEqual(
			run.steps.map(({ status }) => status),
			["passed", "passed", "skipped", "skipped"],
		);
	});
});
