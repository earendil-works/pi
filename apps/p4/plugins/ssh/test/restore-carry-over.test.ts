// The SSH hosts' part of a restore's carry-over (`restore-carry-over.ts`), beside the things, secrets, environments and
// backup plugins (no SSH server needed): exported, each host in Pi with its name, address, trusted keys and sign-in,
// its secrets read from the vault; a host whose secret the vault can't give is left out, and none is no record.
// Applied, the host in Pi at the same address (an omitted port only the same as an omitted one) gets the carried keys
// and sign-in, its secrets into the vault, the one it had retired; with none, a host is made in Pi with the carried
// sign-in, once: applied again (after a crash), nothing more is made and no host changes. A trust that fails leaves no
// token behind; the decoded secrets are cleared.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm, rmdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type P4Principal,
	type PluginFacet,
	until,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { callerKey, Gives, OneThing, ServerRuntime, ThingRecords } from "@earendil-works/p4/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	owner as machineOwner,
	pluginFacet,
	within,
} from "@earendil-works/p4/v1/testing";
import { type SignInChoice, type SshAddress, SshHost, type SshHostId } from "../contract.ts";
import { type CarriedSignIn, SshDraft } from "../own.ts";
import { sshPlugin } from "../plugin.ts";
import { withCarried } from "../restore-carry-over.ts";
import sshServer from "../server.ts";
import { SshStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** The secrets plugin's records' owner on the things store: its name. */
const SECRETS_OWNER = ids.plugin("pi.secrets");

/** A host key as a make hands it over. */
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";

/** A second host key, the carried one for a host the restored Pi has at the same address. */
const OTHER_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJYvTzDFWJ2bCvBMaxBVtOHDRKLsB4q5IOiaPjEr8jcB";

/** The build box's address, the lab box's (port 22 by default) and a spare box's. */
const BUILD = { host: "build.example", port: 2222, user: "anna" };
const LAB = { host: "lab.example", user: "anna" };
const SPARE = { host: "spare.example" };

let k: KindServer<typeof SshHost>;
let dir: string;
let dataDir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-ssh-carry-"));
	dataDir = join(dir, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const runtime: PluginFacet<P4Principal> = {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets and the ssh plugin the data directory.
				compose: () => ({ machine: { user: "ann", hostname: "test" }, dataDir }) as unknown as ServerRuntime,
			}),
		),
	};
	// The backup plugin's registry alone: its server facet needs the sessions' world.
	const registry: PluginFacet<P4Principal> = {
		name: "pi.backup",
		facet: defineFacet((host) => host.serve(RestoreCarryOvers, { compose: (table) => byName(table) })),
	};
	k = await kindServer({ name: sshPlugin.name, root: ROOT, server: sshServer }, SshHost, context, [
		runtime,
		registry,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
	]);
	const vault = await k.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
	vault.release();
});

afterEach(async () => {
	try {
		await k.close();
	} finally {
		await rm(dir, { recursive: true, force: true });
	}
});

/** The carry-overs by name, as the backup plugin composes them (each contribution a list). */
function byName(table: readonly { readonly value: readonly RestoreCarryOver[]; readonly plugin: string }[]) {
	return new Map(table.flatMap(({ value, plugin }) => value.map((entry) => [entry.name, { value: entry, plugin }])));
}

/** The ssh plugin's carry-over, as the backup plugin calls it. */
async function carryOver(): Promise<RestoreCarryOver> {
	const found = (await k.host.registry(RestoreCarryOvers, context)).value.get(sshPlugin.id("hosts"))?.value;
	assert.ok(found, "the ssh plugin contributes its carry-over");
	return found;
}

/** Runs `fn` as the server, as the backup plugin runs a carry-over. */
function asServer<T>(fn: (ctx: Ctx<P4Principal>) => Promise<T>): Promise<T> {
	return k.host.root(fn, context);
}

/** The machine's owner, as a principal. */
async function owner(): Promise<Extract<P4Principal, { kind: "person" }>> {
	const { person, name } = await machineOwner(k, context);
	return { kind: "person", person, name };
}

/** Makes an SSH host in Pi as the owner, named `name`, at `address` with `signIn` (the owner's staged handle). */
async function make(name: string, address: SshAddress, signIn: SignInChoice): Promise<SshHostId> {
	const { person } = await owner();
	// The make made a thing of the SSH host kind.
	return (await k.things.make(
		{
			kind: SshHost.name,
			name,
			workspace: k.pi,
			input: { address, hostKeys: [HOST_KEY], signIn },
			by: { kind: "person", person },
		},
		context,
	)) as SshHostId;
}

/** Stages through the owner's draft in Pi. */
async function staging<T>(fn: (draft: Awaited<ReturnType<typeof draftOf>>, ctx: Ctx<P4Principal>) => Promise<T>) {
	const principal = await owner();
	return k.host.root(async (ctx) => fn(await draftOf(ctx), ctx), context, { principal });
}

const draftOf = (ctx: Ctx<P4Principal>) => ctx.get(SshDraft, { workspace: k.pi });

/** A new private key, OpenSSH format, with `passphrase`: its text. */
function newKey(passphrase: string): string {
	const file = join(dir, `key-${Math.random().toString(16).slice(2)}`);
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", passphrase, "-f", file]);
	return execFileSync("cat", [file], { encoding: "utf8" });
}

/** SSH host `thing`'s stored data. */
async function stored(thing: SshHostId) {
	return (await k.host.get(SshStore, {}, context)).hosts.get(thing, context);
}

/** The vault's bytes of token `token` of `thing`, as text. */
async function vaulted(thing: SshHostId, token: string): Promise<string> {
	const secrets = await k.host.get(Secrets, {}, context);
	return new TextDecoder().decode(await secrets.get({ thing, token }, context));
}

/** The SSH hosts in Pi, by name, as the owner is let in on them. */
async function hostsInPi(): Promise<Map<string, SshHostId>> {
	return new Map(await hostEntries());
}

/** The SSH hosts in Pi with their names, as the owner is let in on them. */
async function hostEntries(): Promise<[string, SshHostId][]> {
	const { person } = await owner();
	const gives = await k.host.get(
		Gives,
		{ workspace: k.pi, callerKey: callerKey({ kind: "person", person, name: "" }) },
		context,
	);
	try {
		const answers = await until(gives.answers, () => true, within("the owner's answers", context));
		return (
			Object.entries(answers)
				.filter(([, answer]) => answer.kind === SshHost.name)
				// The answers are keyed by thing id: an SSH host's, by the filter.
				.map(([thing, answer]) => [answer.name, thing as SshHostId])
		);
	} finally {
		gives.release();
	}
}

/** The Secrets tokens bound to `thing`. */
async function bound(thing: SshHostId): Promise<string[]> {
	const records = await k.host.get(ThingRecords, {}, context);
	try {
		return (await records.records.ofThing.page({ owner: SECRETS_OWNER, thing }, 50, context)).items.map(
			({ token }) => token,
		);
	} finally {
		records.release();
	}
}

/** The restored Pi as a test stands it in: host `thing` at `address` there under the machine's own setup, another key. */
async function restoredAs(thing: SshHostId, address: SshAddress): Promise<void> {
	const host = { address, hostKeys: [OTHER_KEY], signIn: { kind: "system" as const }, revision: 7, retired: [] };
	await (await k.host.get(SshStore, {}, context)).set({ thing, host }, context);
}

/** Applies `record` as the backup plugin does. */
async function apply(record: unknown): Promise<void> {
	// The record as exported: the carry-over's own schema.
	await asServer(async (ctx) => (await carryOver()).apply(record as never, ctx));
}

/** The record's one host named `name`. */
function hostIn(record: unknown, name: string) {
	const hosts = (record as { hosts: { name: string; signIn: Record<string, unknown> }[] }).hosts;
	return hosts.find((host) => host.name === name);
}

describe("exported", () => {
	it("carries each host in Pi with its address, keys and sign-in, its secrets from the vault", async () => {
		const managed = await staging((draft, ctx) => draft.stageManagedKey(ctx));
		const build = await make("Build", BUILD, { kind: "managed", handle: managed.handle });
		const key = newKey("phrase");
		const pasted = await staging((draft, ctx) => draft.stageKey({ key, passphrase: "phrase" }, ctx));
		await make("Lab", LAB, { kind: "pasted", handle: pasted.handle });
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		const carried = hostIn(record, "Build");
		const own = await stored(build);
		assert.ok(carried !== undefined && own?.signIn.kind === "managed");
		assert.deepEqual(
			{ ...carried, signIn: { ...carried.signIn, privateKey: "" } },
			{
				thing: build,
				name: "Build",
				address: BUILD,
				hostKeys: [HOST_KEY],
				signIn: { kind: "managed", privateKey: "", publicKey: managed.publicKey },
			},
		);
		assert.equal(
			Buffer.from(String(carried.signIn.privateKey), "base64").toString(),
			await vaulted(build, own.signIn.token),
			"Pi's key comes from the vault",
		);
		const lab = hostIn(record, "Lab");
		assert.equal(Buffer.from(String(lab?.signIn.privateKey), "base64").toString(), `${key.trim()}\n`);
		assert.equal(Buffer.from(String(lab?.signIn.passphrase), "base64").toString(), "phrase");
	});

	it("is no record with no host, and leaves out a host whose secret is gone", async () => {
		assert.equal(await asServer(async (ctx) => (await carryOver()).exported(ctx)), null, "no host: no record");
		const managed = await staging((draft, ctx) => draft.stageManagedKey(ctx));
		const build = await make("Build", BUILD, { kind: "managed", handle: managed.handle });
		const own = await stored(build);
		assert.ok(own?.signIn.kind === "managed");
		await (await k.host.get(Secrets, {}, context)).remove({ thing: build, token: own.signIn.token }, context);
		assert.equal(await asServer(async (ctx) => (await carryOver()).exported(ctx)), null, "its secret gone: left out");
	});
});

describe("applied", () => {
	it("updates the host at the same address, makes one for the others, and once only", async () => {
		const managed = await staging((draft, ctx) => draft.stageManagedKey(ctx));
		const build = await make("Build", BUILD, { kind: "managed", handle: managed.handle });
		const lab = await make("Lab", LAB, { kind: "system" });
		const spare = await make("Spare", SPARE, {
			kind: "managed",
			handle: (await staging((d, c) => d.stageManagedKey(c))).handle,
		});
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		assert.ok(record !== null);
		// The build box there under another sign-in and key, the lab box too, the spare box not there.
		await restoredAs(build, BUILD);
		await restoredAs(lab, LAB);
		await k.things.remove({ workspace: k.pi, thing: spare }, context);
		await apply(record);
		const after = await stored(build);
		assert.ok(after?.signIn.kind === "managed", "the build box takes the carried sign-in");
		assert.equal(after.signIn.publicKey, managed.publicKey);
		assert.equal(
			await vaulted(build, after.signIn.token),
			Buffer.from(String(hostIn(record, "Build")?.signIn.privateKey), "base64").toString(),
		);
		assert.deepEqual(after.hostKeys, [HOST_KEY], "and the carried keys");
		assert.equal(after.revision, 8, "a change its connections see");
		assert.deepEqual(await bound(build), [after.signIn.token], "the replaced token leaves the vault");
		assert.deepEqual((await stored(lab))?.signIn, { kind: "system" }, "the lab box takes its own setup back");
		assert.deepEqual((await stored(lab))?.hostKeys, [HOST_KEY]);
		const hosts = await hostsInPi();
		const made = hosts.get("Spare");
		assert.ok(made !== undefined && made !== spare, "a host is made for the spare box");
		const madeHost = await stored(made);
		assert.deepEqual(madeHost?.address, SPARE);
		assert.ok(madeHost?.signIn.kind === "managed", "made with the carried sign-in, never the machine's own");
		assert.equal(madeHost.revision, 1, "made once, no change after");
		assert.equal(
			await vaulted(made, madeHost.signIn.token),
			Buffer.from(String(hostIn(record, "Spare")?.signIn.privateKey), "base64").toString(),
		);
		assert.equal(hosts.size, 3, "and none for the others");
		const before = new Map(await Promise.all([...hosts.values()].map(async (h) => [h, await stored(h)] as const)));
		await apply(record);
		assert.deepEqual(await hostsInPi(), hosts, "applied again, nothing more is made");
		for (const [host, was] of before) {
			assert.deepEqual(await stored(host), was, "and no host changes: its tokens and revision stay");
		}
	});

	it("matches an omitted port only to an omitted port", async () => {
		// The alias's port is ssh's configuration's (it may say 2222): never taken for an explicit 22.
		const alias = { host: "box", user: "anna" };
		await make("Box", alias, { kind: "system" });
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		const [box] = (await hostsInPi()).values();
		assert.ok(box !== undefined);
		await restoredAs(box, { ...alias, port: 22 });
		await apply(record);
		assert.deepEqual((await stored(box))?.address, { ...alias, port: 22 }, "the explicit 22 is left as it is");
		assert.equal((await stored(box))?.revision, 7);
		const hosts = await hostEntries();
		assert.equal(hosts.length, 2, "a host is made for the omitted port");
		const made = hosts.find(([, thing]) => thing !== box)?.[1];
		assert.ok(made !== undefined);
		assert.deepEqual((await stored(made))?.address, alias);
	});

	it("carries a password of multibyte characters", async (t) => {
		if (process.platform === "win32") return t.skip("no password sign-in on Windows");
		const password = "é".repeat(600);
		const staged = await staging((draft, ctx) => draft.stagePassword({ password }, ctx));
		const box = await make("Box", SPARE, { kind: "password", handle: staged });
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		await k.things.remove({ workspace: k.pi, thing: box }, context);
		await apply(record);
		const made = (await hostsInPi()).get("Box");
		assert.ok(made !== undefined);
		const host = await stored(made);
		assert.ok(host?.signIn.kind === "password");
		assert.equal(await vaulted(made, host.signIn.token), password);
	});

	it("leaves no token behind when a trust fails, and finishes on a retry", async () => {
		const managed = await staging((draft, ctx) => draft.stageManagedKey(ctx));
		const build = await make("Build", BUILD, { kind: "managed", handle: managed.handle });
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		await restoredAs(build, BUILD);
		const tokens = await bound(build);
		// Pi's known-hosts file can't be written: the trust fails.
		const knownHosts = join(dataDir, "ssh", "known_hosts");
		await rm(knownHosts, { force: true });
		await mkdir(knownHosts);
		await assert.rejects(apply(record));
		assert.deepEqual(await bound(build), tokens, "no new token is left in the vault");
		assert.equal((await stored(build))?.revision, 7);
		await rmdir(knownHosts);
		await apply(record);
		const after = await stored(build);
		assert.ok(after?.signIn.kind === "managed");
		assert.deepEqual(await bound(build), [after.signIn.token], "the host's one token, no other");
	});
});

describe("withCarried", () => {
	const record = {
		kind: "pasted" as const,
		privateKey: Buffer.from("key").toString("base64"),
		publicKey: "ssh-ed25519 AAAA",
		passphrase: Buffer.from("phrase").toString("base64"),
	};
	const secretsOf = (signIn: CarriedSignIn) =>
		signIn.kind === "pasted" ? [signIn.privateKey, signIn.passphrase ?? new Uint8Array()] : [];

	it("clears the decoded secrets once the host has them", async () => {
		let seen: Uint8Array[] = [];
		await withCarried(record, async (signIn) => {
			seen = secretsOf(signIn);
			assert.equal(Buffer.from(seen[0]!).toString(), "key");
		});
		assert.ok(seen.length === 2 && seen.every((bytes) => bytes.every((byte) => byte === 0)));
	});

	it("clears them when the host's write fails", async () => {
		let seen: Uint8Array[] = [];
		await assert.rejects(
			withCarried(record, async (signIn) => {
				seen = secretsOf(signIn);
				throw new Error("write failed");
			}),
			/write failed/,
		);
		assert.ok(seen.length === 2 && seen.every((bytes) => bytes.every((byte) => byte === 0)));
	});
});
