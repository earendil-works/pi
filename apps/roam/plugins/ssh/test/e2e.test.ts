// An SSH host end to end, over a disposable sshd on this machine: a real Pi Roam server and a session's worker. The
// owner pastes a private key (staged: only its handle leaves the page), tests the connection (first contact: the host's
// key waits for Trust; trusted, every step passes), and makes the host with the handle; Files' path reaches it
// (commands run there, in its home), it shows ready, the machine picker lists it, and the session's worker runs
// commands and programs on it through its own connection. The sign-in replaced by a passphrase-protected key (its
// passphrase in the vault, given to the agent through askpass) still connects; a key the host doesn't know leaves it
// unavailable with the reason (the methods it offers). Skipped where no sshd or no pi-env daemon for this machine is
// found.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir, userInfo } from "node:os";
import { join } from "node:path";
import { after, before, describe, it } from "node:test";
import { BACKGROUND_CONTEXT as context, until } from "@earendil-works/pi-roam/v1";
import { Machines } from "@earendil-works/pi-roam/v1/environments";
import { within } from "@earendil-works/pi-roam/v1/testing";
import { talked } from "../../../test/program.ts";
import { SshHost } from "../contract.ts";
import { type E2eWorld, e2eWorld, output } from "./e2e-world.ts";
import { SSHD_SKIP, type Sshd, startSshd } from "./sshd.ts";

let sshd: Sshd;
let w: E2eWorld;
let dir: string;

before(async () => {
	if (SSHD_SKIP !== false) return;
	sshd = await startSshd();
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-e2e-"));
	w = await e2eWorld();
});

after(async () => {
	try {
		await w?.close();
	} finally {
		await sshd?.close();
		if (dir !== undefined) await rm(dir, { recursive: true, force: true });
	}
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

describe("an SSH host", { skip: SSHD_SKIP }, () => {
	it("is tested, trusted, made with a pasted key, reached by Files, listed by the picker and worked on by the session", async () => {
		const address = { host: "127.0.0.1", port: sshd.port, user: userInfo().username };
		const key = newKey("");
		await sshd.authorize(key.publicKey);
		const pasted = await w.drafting((draft, ctx) => draft.stageKey({ key: key.key }, ctx));
		const signIn = { kind: "pasted" as const, handle: pasted.handle };

		// First contact: the host's key waits for Trust; trusted, every step passes.
		const first = await w.test({ address, hostKeys: [], signIn });
		assert.deepEqual([first.status, first.hostKey?.match], ["attention", "new"]);
		const hostKeys = first.hostKey!.presented.map(({ key: presented }) => presented);
		const passed = await w.test({ address, hostKeys, signIn });
		assert.equal(passed.status, "passed", JSON.stringify(passed.steps));
		const box = await w.make("Build box", { address, hostKeys, signIn });

		// Files' path: the server's kept connection.
		const host = await w.reach(box);
		assert.equal(host!.platform, "posix", "the detected system's platform");
		assert.equal(await output(host!.env, ["sh", "-c", 'printf %s "$HOME"']), sshd.home);
		await w.statusIs(box, "ready");
		const rows = await w.t.host.root(
			async (ctx) => {
				const machines = await ctx.get(Machines, { workspace: w.workspace });
				return (await until(machines.machines, (now) => now.rows.some((row) => row.machine === box), ctx)).rows;
			},
			context,
			{ principal: w.owner },
		);
		assert.deepEqual(
			rows.find((row) => row.machine === box),
			{
				machine: box,
				name: "Build box",
				sortName: "build box",
				access: "use",
				agentsWork: true,
				status: "ready",
			},
			"the picker lists it, usable, the agents working there",
		);

		// The session's tools: the worker's own connection, at the location's folder.
		const env = await w.workerEnv(box, sshd.home);
		assert.equal(await output(env, ["pwd"]), `${sshd.home}\n`, "the worker's command ran there");
		assert.deepEqual(
			await talked((options) => w.workerProgram(box, sshd.home, options)),
			{ output: `${sshd.home}\nhi there\n`, code: 0 },
			"the worker's program ran there, piped both ways",
		);

		// A passphrase-protected key replaces it: its passphrase in the vault, given to the agent through askpass.
		const locked = newKey("open sesame");
		await sshd.authorize(locked.publicKey);
		const staged = await w.drafting((draft, ctx) =>
			draft.stageKey({ key: locked.key, passphrase: "open sesame" }, ctx),
		);
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SshHost.contract, { workspace: w.workspace, thing: box });
				await ref.setSignIn!({ signIn: { kind: "pasted", handle: staged.handle } }, ctx);
			},
			context,
			{ principal: w.owner },
		);
		const again = await w.reach(box);
		assert.notEqual(again, host, "a new connection after the change");
		assert.equal(await output(again!.env, ["sh", "-c", 'printf %s "$HOME"']), sshd.home);

		// A key the host doesn't know: unavailable, the reason kept for Settings.
		const unknown = newKey("");
		const handle = (await w.drafting((draft, ctx) => draft.stageKey({ key: unknown.key }, ctx))).handle;
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SshHost.contract, { workspace: w.workspace, thing: box });
				await ref.setSignIn!({ signIn: { kind: "pasted", handle } }, ctx);
			},
			context,
			{ principal: w.owner },
		);
		await assert.rejects(w.reach(box));
		await w.statusIs(box, "unavailable");
		await w.t.host.root(
			async (ctx) => {
				const ref = await ctx.get(SshHost.contract, { workspace: w.workspace, thing: box });
				const problem = await until(ref.problem!, (now) => now !== null, within("the last problem", ctx));
				assert.equal(problem?.message.key, "signInRefused", "the reason: the host refused the sign-in");
			},
			context,
			{ principal: w.owner },
		);
	});
});
