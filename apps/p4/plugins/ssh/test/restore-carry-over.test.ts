// The SSH hosts' part of a restore's carry-over (`restore-carry-over.ts`), beside the things, secrets, environments and
// backup plugins (no SSH server needed): exported, each host in Pi with its name, address, trusted keys and sign-in,
// its secrets read from the vault; a host whose secret the vault can't give is left out, and none is no record.
// Applied, the host in Pi at the same address (the port's default the same as 22) gets the carried keys and sign-in,
// its secrets into the vault, the one it had retired; with none, a host is made in Pi, once: applied again (after a
// crash), nothing more is made and the hosts end the same.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	type JsonValue,
	type P4Principal,
	type PluginFacet,
	until,
} from "@earendil-works/p4/v1";
import { FileVaultKind } from "@earendil-works/p4/v1/secrets";
import { callerKey, Gives, OneThing, ServerRuntime } from "@earendil-works/p4/v1/server";
import { type RestoreCarryOver, RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { Secrets } from "@earendil-works/p4/v1/server/secrets";
import {
	builtInPlugin,
	type KindServer,
	kindServer,
	owner as machineOwner,
	pluginFacet,
	within,
} from "@earendil-works/p4/v1/testing";
import { type SignInChoice, type SshAddress, SshHost, type SshHostId } from "../contract.ts";
import { SshDraft } from "../own.ts";
import { sshPlugin } from "../plugin.ts";
import sshServer from "../server.ts";
import { SshStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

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

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-ssh-carry-"));
	const dataDir = join(dir, "data");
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
	const { person } = await owner();
	const gives = await k.host.get(
		Gives,
		{ workspace: k.pi, callerKey: callerKey({ kind: "person", person, name: "" }) },
		context,
	);
	try {
		const answers = await until(gives.answers, () => true, within("the owner's answers", context));
		return new Map(
			Object.entries(answers)
				.filter(([, answer]) => answer.kind === SshHost.name)
				// The answers are keyed by thing id: an SSH host's, by the filter.
				.map(([thing, answer]) => [answer.name, thing as SshHostId]),
		);
	} finally {
		gives.release();
	}
}

/** The record's one host named `name`. */
function hostIn(record: JsonValue | null, name: string) {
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
		const spare = await make("Spare", SPARE, { kind: "system" });
		const record = await asServer(async (ctx) => (await carryOver()).exported(ctx));
		assert.ok(record !== null);
		// The restored Pi as the test stands it in: the build box there under another sign-in and key, the lab box with
		// its port 22 written out, the spare box not there.
		const store = await k.host.get(SshStore, {}, context);
		const restored = { hostKeys: [OTHER_KEY], signIn: { kind: "system" as const }, revision: 7, retired: [] };
		await store.set({ thing: build, host: { address: BUILD, ...restored } }, context);
		await store.set({ thing: lab, host: { address: { ...LAB, port: 22 }, ...restored } }, context);
		await k.things.remove({ workspace: k.pi, thing: spare }, context);
		const apply = async () => asServer(async (ctx) => (await carryOver()).apply(record, ctx));
		await apply();
		const after = await stored(build);
		assert.ok(after?.signIn.kind === "managed", "the build box takes the carried sign-in");
		assert.equal(after.signIn.publicKey, managed.publicKey);
		assert.equal(
			await vaulted(build, after.signIn.token),
			Buffer.from(String(hostIn(record, "Build")?.signIn.privateKey), "base64").toString(),
		);
		assert.deepEqual(after.hostKeys, [HOST_KEY], "and the carried keys");
		assert.equal(after.revision, 8, "a change its connections see");
		assert.deepEqual((await stored(lab))?.address, LAB, "the lab box at port 22 is the carried one");
		const hosts = await hostsInPi();
		const made = hosts.get("Spare");
		assert.ok(made !== undefined && made !== spare, "a host is made for the spare box");
		assert.deepEqual((await stored(made))?.address, SPARE);
		assert.equal(hosts.size, 3, "and none for the others");
		await apply();
		assert.deepEqual(await hostsInPi(), hosts, "applied again, nothing more is made");
		assert.equal((await stored(build))?.revision, 9);
	});
});
