// Password sign-in end to end, against a real SSH server that takes passwords: a test sshd can't check one without
// root (it would need the OS account's own), so this runs only when `PI_ROAM_SSH_PASSWORD_HOST`, `PI_ROAM_SSH_PASSWORD_USER`,
// `PI_ROAM_SSH_PASSWORD` and `PI_ROAM_SSH_PASSWORD_FINGERPRINT` (the host key's `SHA256:…`, checked before the password goes) are
// set (`PI_ROAM_SSH_PASSWORD_PORT` optional), the password only in the environment, never in a file or a log. Test connection signs in through the server's master connection (the password through the askpass
// broker) and passes every step; a wrong password is refused, naming the methods the host offers; a host made with the
// password is reached by Files through the server's master, and the session's worker runs commands over that master
// without the password. With `PI_ROAM_SSH_PASSWORD_INSTALL=1` also "Install it with the password": Pi's key is added to the
// account's `~/.ssh/authorized_keys` (and taken out again at the end), and the key then signs in.

import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { type E2eWorld, e2eWorld, output } from "./e2e-world.ts";

const HOST = process.env.PI_ROAM_SSH_PASSWORD_HOST;
const USER = process.env.PI_ROAM_SSH_PASSWORD_USER;
const PASSWORD = process.env.PI_ROAM_SSH_PASSWORD;
const PORT = process.env.PI_ROAM_SSH_PASSWORD_PORT;
const FINGERPRINT = process.env.PI_ROAM_SSH_PASSWORD_FINGERPRINT;

/** Why the cases can't run: no password server named, or no fingerprint to check it by before the password goes. */
const SKIP =
	HOST === undefined || USER === undefined || PASSWORD === undefined || FINGERPRINT === undefined
		? "set PI_ROAM_SSH_PASSWORD_HOST, PI_ROAM_SSH_PASSWORD_USER, PI_ROAM_SSH_PASSWORD and PI_ROAM_SSH_PASSWORD_FINGERPRINT to test password sign-in"
		: false;

let w: E2eWorld;

before(async () => {
	if (SKIP === false) w = await e2eWorld();
});

after(() => w?.close());

/** The password server's address. */
function address() {
	return { host: HOST!, user: USER!, ...(PORT === undefined ? {} : { port: Number(PORT) }) };
}

/**
 * The host's keys, trusted on first contact (a test with no sign-in stops at the key), only when one of them has the
 * expected fingerprint: the real password never goes to a host that isn't the one named.
 */
async function trustedKeys(): Promise<string[]> {
	const first = await w.test({ address: address(), hostKeys: [] });
	assert.ok(first.hostKey !== null, "the host presents its key");
	assert.ok(
		first.hostKey.presented.some(({ fingerprint }) => fingerprint === FINGERPRINT),
		"the host presents the expected key (PI_ROAM_SSH_PASSWORD_FINGERPRINT) before any password goes",
	);
	return first.hostKey.presented.map(({ key }) => key);
}

describe("password sign-in", { skip: SKIP }, () => {
	it("Test connection passes every step with the password, and a wrong one is refused naming the methods", async () => {
		const hostKeys = await trustedKeys();
		const handle = await w.drafting((draft, ctx) => draft.stagePassword({ password: PASSWORD!, use: "signIn" }, ctx));
		const passed = await w.test({ address: address(), hostKeys, signIn: { kind: "password", handle } });
		assert.deepEqual(
			passed.steps.map(({ step, status }) => [step, status]),
			[
				["reach", "passed"],
				["hostKey", "passed"],
				["signIn", "passed"],
				["pi", "passed"],
			],
		);
		const wrong = await w.drafting((draft, ctx) =>
			draft.stagePassword({ password: `${PASSWORD!}-wrong`, use: "signIn" }, ctx),
		);
		const refused = await w.test({ address: address(), hostKeys, signIn: { kind: "password", handle: wrong } });
		const signIn = refused.steps.find(({ step }) => step === "signIn");
		assert.equal(signIn?.message?.key, "signInRefused", "a wrong password is refused");
	});

	it("a host made with the password is reached through the server's master, and the worker runs over it", async () => {
		const hostKeys = await trustedKeys();
		const handle = await w.drafting((draft, ctx) => draft.stagePassword({ password: PASSWORD!, use: "signIn" }, ctx));
		const box = await w.make("Password box", { address: address(), hostKeys, signIn: { kind: "password", handle } });
		const host = await w.reach(box);
		assert.equal(await output(host!.env, ["sh", "-c", "printf ok"]), "ok", "Files' path runs there");
		await w.statusIs(box, "ready");
		const home = (await output(host!.env, ["sh", "-c", 'printf %s "$HOME"'])).trim();
		const env = await w.workerEnv(box, home);
		assert.equal(await output(env, ["sh", "-c", "printf worker"]), "worker", "the worker runs over the master");
	});

	it(
		"installs Pi's key with the password, then signs in with the key",
		{ skip: process.env.PI_ROAM_SSH_PASSWORD_INSTALL !== "1" },
		async () => {
			const hostKeys = await trustedKeys();
			const managed = await w.drafting((draft, ctx) => draft.stageManagedKey(ctx));
			const password = await w.drafting((draft, ctx) =>
				draft.stagePassword({ password: PASSWORD!, use: "signIn" }, ctx),
			);
			const run = await w.test({
				address: address(),
				hostKeys,
				signIn: { kind: "managed", handle: managed.handle },
				install: { key: managed.handle, password },
			});
			assert.equal(run.status, "passed", "Pi's key signs in once installed");
			// Pi's test key leaves the account again, through a host signed in with it.
			const box = await w.make("Key box", {
				address: address(),
				hostKeys,
				signIn: { kind: "managed", handle: managed.handle },
			});
			const host = await w.reach(box);
			const blob = managed.publicKey.split(" ").slice(0, 2).join(" ");
			await output(host!.env, [
				"sh",
				"-c",
				`grep -vF '${blob}' ~/.ssh/authorized_keys > ~/.ssh/authorized_keys.p4 ; mv ~/.ssh/authorized_keys.p4 ~/.ssh/authorized_keys`,
			]);
		},
	);
});
