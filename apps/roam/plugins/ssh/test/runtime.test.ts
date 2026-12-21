// The server's running SSH helpers (`runtime.ts`), against a disposable sshd that offers passwords and refuses every
// one a test sends: a password host's sign-in the host refused is not tried again at the same revision (a password
// tried on every connection could lock the account), only after the sign-in or the address changed (a new revision).
// On Windows (that case runs there only) the runtime refuses to start, for good, in the words every Windows refusal
// of Pi Roam shares.

import assert from "node:assert/strict";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { isChordError } from "@earendil-works/pi-roam/v1";
import { ids } from "@earendil-works/pi-roam/v1/testing";
import { SshHost } from "../contract.ts";
import { writeRoute } from "../route.ts";
import { HostRuntime } from "../runtime.ts";
import { SSHD_SKIP, type Sshd, startSshd } from "./sshd.ts";

const BOX = ids.thing("box", SshHost);

let sshd: Sshd;
let dir: string;
let runtime: HostRuntime;

before(async () => {
	if (SSHD_SKIP !== false) return;
	sshd = await startSshd({ passwords: true });
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-runtime-"));
	await mkdir(join(dir, "data"), { mode: 0o700 });
	runtime = await HostRuntime.start(join(dir, "data"));
});

after(async () => {
	await runtime?.close();
	await sshd?.close();
	if (dir !== undefined) await rm(dir, { recursive: true, force: true });
});

/** The local sshd as a password host's target: its key pinned, its route a password host's. */
async function target() {
	const address = { host: "127.0.0.1", port: sshd.port, user: userInfo().username };
	const configFile = join(dir, "route");
	await writeRoute(configFile, address, "password");
	const knownHostsFile = join(dir, "known_hosts");
	await writeFile(knownHostsFile, `pi-roam-ssh-runtime ${sshd.hostKey}\n`);
	return { ...address, configFile, knownHostsFile, hostKeyAlias: "pi-roam-ssh-runtime" };
}

/** A wrong password's bytes. */
const wrong = async () => Buffer.from("not the account's password");

/** The refusal's message key, or ssh's words. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	return promise.then(
		() => "signed in",
		(error: unknown) =>
			isChordError(error)
				? ((error.details as { message?: { key?: string } }).message?.key ?? error.code)
				: error instanceof Error
					? error.message
					: String(error),
	);
}

describe("a password host's master", { skip: SSHD_SKIP }, () => {
	it("isn't tried again with a refused password until a new revision", async () => {
		const to = await target();
		assert.match(await refusal(runtime.master(BOX, 1, to, wrong)), /Permission denied/, "the host refused it");
		const tried = sshd.connections();
		assert.equal(
			await refusal(runtime.master(BOX, 1, to, wrong)),
			"refusedBefore",
			"a refused sign-in isn't sent again at the same revision",
		);
		assert.equal(sshd.connections(), tried, "no new connection to the host");
		assert.match(await refusal(runtime.master(BOX, 2, to, wrong)), /Permission denied/, "a new revision tries again");
		assert.equal(sshd.connections(), tried + 1);
	});
});

describe("the runtime on Windows", { skip: process.platform !== "win32" }, () => {
	it("refuses to start, for good, saying Pi Roam on Windows is in progress", async () => {
		const data = await mkdtemp(join(tmpdir(), "pi-roam-ssh-windows-"));
		try {
			await assert.rejects(HostRuntime.start(data), /Pi Roam on Windows is in progress \(ERNDL-1059\)/);
		} finally {
			await rm(data, { recursive: true, force: true });
		}
	});
});
