// The askpass broker (`askpass.ts`): a program run with a grant's environment gets the granted secret from the helper
// (`SSH_ASKPASS`), as many times as granted and no more; a revoked grant, or another grant's id, gets nothing; nothing
// of the secret is in the environment; and the helper runs where Node's path has a space.

import assert from "node:assert/strict";
import { execFile } from "node:child_process";
import { mkdir, mkdtemp, rm, symlink } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import "@earendil-works/pi-roam/v1";
import { AskpassBroker, type AskpassEnv } from "../askpass.ts";

let dir: string;
let broker: AskpassBroker;

before(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-askpass-"));
	broker = await AskpassBroker.start(dir);
});

after(async () => {
	await broker.close();
	await rm(dir, { recursive: true, force: true });
});

/** What the helper prints when run with `env`, as ssh runs it; `undefined` when it fails. */
function ask(env: AskpassEnv): Promise<string | undefined> {
	// Not `spawnSync`: the broker answers from this process's event loop.
	return new Promise((resolve) =>
		execFile(env.SSH_ASKPASS!, ["Password:"], { env: { ...process.env, ...env } }, (error, stdout) =>
			resolve(error === null ? stdout : undefined),
		),
	);
}

describe("the askpass helper", () => {
	it("works where Node's path has a space (the Mac app's ~/Library/Application Support)", async () => {
		const spaced = join(dir, "Application Support");
		await mkdir(spaced);
		await symlink(process.execPath, join(spaced, "node"));
		const brokerDir = join(dir, "spaced-broker");
		await mkdir(brokerDir, { mode: 0o700 });
		const spacedBroker = await AskpassBroker.start(brokerDir, join(spaced, "node"));
		try {
			const grant = spacedBroker.grant(Buffer.from("s3cret"));
			assert.equal(await ask(grant.env), "s3cret\n", "the helper ran on the spaced Node path and answered");
		} finally {
			await spacedBroker.close();
		}
	});
});

describe("the askpass broker", () => {
	it("answers a grant's secret as many times as granted, then nothing; the environment holds no secret", async () => {
		const grant = broker.grant(Buffer.from("hunter2"), 2);
		assert.doesNotMatch(JSON.stringify(grant.env), /hunter2/, "the environment names the grant only");
		assert.equal(await ask(grant.env), "hunter2\n");
		assert.equal(await ask(grant.env), "hunter2\n");
		assert.equal(await ask(grant.env), undefined, "a grant used up answers nothing");
	});

	it("answers nothing for a revoked grant or an id it never granted", async () => {
		const grant = broker.grant(Buffer.from("secret"));
		grant.revoke();
		assert.equal(await ask(grant.env), undefined, "a revoked grant answers nothing");
		assert.equal(
			await ask({ ...grant.env, PI_ROAM_SSH_ASKPASS_ID: "made-up" }),
			undefined,
			"an unknown id answers nothing",
		);
	});
});
