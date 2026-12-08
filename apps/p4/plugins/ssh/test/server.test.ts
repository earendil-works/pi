// The SSH host kind on the server, beside the things, secrets and environments plugins (no SSH server needed): a make
// stores the address and trusted host keys, pins them at once, and for a key Pi makes puts its private key in the
// vault, never in state or input; Edit gives the address, the public key and `setAddress` (a person with Use only gets
// neither), which refuses a new host without trusted keys and a value outside the schema, replaces the pins at once,
// and drops Pi's key from the vault and the agent when the machine's own is chosen. This machine's own SSH setup is an
// owner's: a maker or editor who is no owner is refused it. Every write is one at a time per host: concurrent saves
// leave no token without its secret, a preparation puts back no key a save took out, and the pins are the store's.
// `SshHostKeyScan` admits a person who may make an SSH host in the workspace, never a guest or a person without Make.
// `SshTargets` admits only a session's agent with Work there, answers no private key, and its revision rises with a
// change of trust; without `ssh-agent` on this machine a key Pi makes can't be prepared, and the error says why.
// Deleting the host forgets its pins, its key in the agent and its data.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdir, mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	BACKGROUND_CONTEXT as context,
	defineFacet,
	FileVaultKind,
	isChordError,
	type P4Principal,
	type PluginFacet,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { OneThing, Secrets, ServerRuntime } from "@earendil-works/p4/v1/server";
import { ids } from "@earendil-works/p4/v1/testing";
import { eventually, within } from "../../../test/until.ts";
import environmentsServer from "../../environments/server.ts";
import secretsServer from "../../secrets/server.ts";
import { type KindServer, kindServer, refused } from "../../things/test/kind-server.ts";
import { hostKeyAlias, SshAccess } from "../access.ts";
import { agentPaths } from "../agent.ts";
import { SshHost, type SshHostId, type SshHostInput, SshHostKeyScan, SshTargets } from "../contract.ts";
import { sshPlugin } from "../plugin.ts";
import sshServer from "../server.ts";
import { SshStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A host key as a make hands it over. */
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";

/** A box reached with a key Pi makes. */
const INPUT: SshHostInput = {
	address: { host: "build.example", user: "anna", port: 2222, key: { kind: "managed" } },
	hostKeys: [HOST_KEY],
};

let k: KindServer<typeof SshHost>;
let dir: string;
let dataDir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "p4-ssh-"));
	dataDir = join(dir, "data");
	await mkdir(dataDir, { mode: 0o700 });
	const runtime: PluginFacet<P4Principal> = {
		name: "p4.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets and the ssh plugin the data directory.
				compose: () => ({ machine: { user: "ann", hostname: "test" }, dataDir }) as unknown as ServerRuntime,
			}),
		),
	};
	k = await kindServer({ name: sshPlugin.name, root: ROOT, server: sshServer }, SshHost, context, [
		runtime,
		{ name: "p4.secrets", facet: secretsServer },
		{ name: "p4.environments", facet: environmentsServer },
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

/** The message key `promise` was refused with (a ChordError's), or `admitted` when it resolved. */
async function refusal(promise: Promise<unknown>): Promise<string> {
	try {
		await promise;
		return "admitted";
	} catch (error) {
		if (!isChordError(error)) throw error;
		// The details are the refusal's own: `{ message }` as the plugin built it (a message as data).
		return (
			(error.details as { readonly message?: { readonly key?: string } } | undefined)?.message?.key ?? error.code
		);
	}
}

/** SSH host `thing`'s stored data. */
async function stored(thing: SshHostId) {
	return (await k.host.get(SshStore, {}, context)).hosts.get(thing, context);
}

/** The machine's owner, as a principal. */
async function owner(): Promise<P4Principal> {
	const { person, name } = await k.things.machineOwner({}, context);
	return { kind: "person", person, name };
}

/** SSH host `box`'s target as session `session`'s agent gets it in `workspace`. */
function targetOf(session: SessionId, workspace: WorkspaceId, box: SshHostId) {
	return k.host.root(async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).target(ctx), context, {
		principal: { kind: "worker", session },
	});
}

/** The public keys (type and key) the agent at `socket` holds. */
function agentKeys(socket: string): string[] {
	try {
		const listed = execFileSync("ssh-add", ["-L"], {
			encoding: "utf8",
			env: { ...process.env, SSH_AUTH_SOCK: socket },
		});
		return listed
			.split("\n")
			.filter((line) => line !== "")
			.map((line) => line.split(" ").slice(0, 2).join(" "));
	} catch {
		// `ssh-add -L` fails when the agent holds no key, or none runs.
		return [];
	}
}

/** A public key's type and key, as the agent lists it. */
function blobOf(publicKey: string): string {
	return publicKey.split(" ").slice(0, 2).join(" ");
}

/** A second host key, for a new pin. */
const OTHER_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJYvTzDFWJ2bCvBMaxBVtOHDRKLsB4q5IOiaPjEr8jcB";

/** The pins Pi's known-hosts file holds for SSH host `box` (each as type and key). */
async function pins(box: SshHostId): Promise<string[]> {
	const text = await readFile(join(dataDir, "ssh", "known_hosts"), "utf8").catch(() => "");
	return text
		.split("\n")
		.filter((line) => line.startsWith(`${hostKeyAlias(box)} `))
		.map((line) => line.split(" ").slice(1, 3).join(" "));
}

describe("making", () => {
	it("stores the address and keys; Pi's private key goes into the vault, never into state or input", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const row = await stored(box);
		assert.deepEqual([row?.address, row?.hostKeys], [INPUT.address, INPUT.hostKeys]);
		assert.match(row?.publicKey ?? "", /^ssh-ed25519 \S+ p4-ssh-/);
		const secrets = await k.host.get(Secrets, {}, context);
		const value = await secrets.get({ thing: box, token: row!.token }, context);
		assert.match(new TextDecoder().decode(value), /^-----BEGIN OPENSSH PRIVATE KEY-----\n/, "the vault has the key");
		const ann = await k.person("Ann");
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			const shown = JSON.stringify([ref.address!.value, ref.publicKey!.value, ref.status.value]);
			assert.doesNotMatch(shown, /PRIVATE KEY/, "no state member carries the private key");
			void ctx;
		});
	});

	it("pins the trusted keys at once, before any connection", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		assert.deepEqual(await pins(box), [HOST_KEY], "the accepted pin is there right after the make");
	});

	it("refuses this machine's SSH setup to a maker who is no owner; an owner may", async () => {
		const ann = await k.person("Ann");
		const system: SshHostInput = { ...INPUT, address: { host: "box", key: { kind: "system" } } };
		const make = (person: P4Principal, input: SshHostInput) =>
			person.kind === "person"
				? k.things.make(
						{
							kind: SshHost.name,
							name: "Box",
							workspace: k.pi,
							input,
							by: { kind: "person", person: person.person },
						},
						context,
					)
				: Promise.reject(new Error("a person makes"));
		assert.equal(await refusal(make(ann, system)), "systemOwnerOnly", "a maker who is no owner can't use it");
		await make(ann, INPUT);
		await make(await owner(), system);
	});

	it("keeps no key with this machine's SSH setup", async () => {
		const box = await k.thingIn(k.pi, "Box", {
			...INPUT,
			address: { host: "box", key: { kind: "system", identityFile: "/keys/id" } },
		});
		const row = await stored(box);
		assert.deepEqual([row?.token, row?.publicKey], ["", ""]);
	});
});

describe("the address, under Edit", () => {
	it("is shown to and changed by an Edit holder; a person with Use only gets no address", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		await k.role(k.pi, k.pi, { kind: "person", person: bob.person }, "participant");
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			assert.deepEqual(ref.address!.value, INPUT.address);
			await ref.setAddress!({ address: { ...INPUT.address, user: "root" }, hostKeys: [] }, ctx);
			await until(ref.address!, (address) => address.user === "root", within("the new user", ctx));
		});
		// A Participant uses it: Use and Read give no member, and the plain `status` is no grant.
		assert.deepEqual(await k.granted(bob, k.pi, box), ["read", "use"], "Bob uses it, and gets no address");
	});

	it("refuses a new host without newly trusted keys, and a value outside the schema", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const ann = await k.person("Ann");
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			const moved = { ...INPUT.address, host: "other.example" };
			assert.equal(
				await refusal(ref.setAddress!({ address: moved, hostKeys: [] }, ctx)),
				"scanAgain",
				"a new host without newly trusted keys is refused",
			);
			await refused(ref.setAddress!({ address: { ...INPUT.address, port: 70_000 }, hostKeys: [] }, ctx), "invalid");
			await refused(
				ref.setAddress!({ address: { ...INPUT.address, host: "-oProxyCommand=x" }, hostKeys: [] }, ctx),
				"invalid",
			);
			await ref.setAddress!({ address: moved, hostKeys: [HOST_KEY] }, ctx);
			await until(ref.address!, (address) => address.host === "other.example", within("the new host", ctx));
		});
	});

	it("drops Pi's key from the vault and the agent when this machine's SSH setup is chosen", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await k.thingIn(workspace, "Box", INPUT);
		const before = await stored(box);
		const { identityAgent } = await targetOf(session, workspace, box);
		assert.ok(agentKeys(identityAgent!).includes(blobOf(before!.publicKey)), "the agent holds Pi's key");
		await k.holding(await owner(), workspace, box, async (ref, ctx) => {
			await ref.setAddress!({ address: { ...INPUT.address, key: { kind: "system" } }, hostKeys: [] }, ctx);
			await until(ref.publicKey!, (key) => key === "", within("no public key", ctx));
		});
		const secrets = await k.host.get(Secrets, {}, context);
		await assert.rejects(
			secrets.get({ thing: box, token: before!.token }, context),
			/Secret access denied/,
			"Pi's key is gone from the vault",
		);
		assert.ok(!agentKeys(identityAgent!).includes(blobOf(before!.publicKey)), "Pi's key is gone from the agent");
	});

	it("refuses this machine's SSH setup to an editor who is no owner", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const ann = await k.person("Ann");
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			const system = { ...INPUT.address, key: { kind: "system" as const } };
			assert.equal(
				await refusal(ref.setAddress!({ address: system, hostKeys: [] }, ctx)),
				"systemOwnerOnly",
				"an editor who is no owner can't use it",
			);
		});
	});

	it("replaces the pins at once: right after a new host is saved the old pin is gone", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const ann = await k.person("Ann");
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			await ref.setAddress!({ address: { ...INPUT.address, host: "other.example" }, hostKeys: [OTHER_KEY] }, ctx);
		});
		assert.deepEqual(await pins(box), [OTHER_KEY], "the old pin is gone, the new one there");
	});
});

describe("one write at a time per host", () => {
	it("concurrent saves leave no token whose secret is gone", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		const system = { ...INPUT.address, key: { kind: "system" as const } };
		const access = await k.host.get(SshAccess, {}, context);
		// Both saves start from Pi's key: the first drops it, the second keeps a key; one after the other, the second
		// makes a new one.
		await Promise.all([
			access.change({ machine: box, address: system, hostKeys: [] }, context),
			access.change({ machine: box, address: INPUT.address, hostKeys: [] }, context),
		]);
		const row = (await stored(box))!;
		const secrets = await k.host.get(Secrets, {}, context);
		const secret = await secrets.get({ thing: box, token: row.token }, context).then(
			(value) => value.length > 0,
			() => false,
		);
		assert.ok(secret, "the stored token's secret is there");
		assert.deepEqual(row.retired, [], "every replaced key cleaned up");
	});

	it("a preparation never puts back a key a save took out", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await k.thingIn(workspace, "Box", INPUT);
		const { publicKey } = (await stored(box))!;
		const system = { ...INPUT.address, key: { kind: "system" as const } };
		await k.holding(await owner(), workspace, box, async (ref, ctx) => {
			await Promise.all([
				targetOf(session, workspace, box),
				ref.setAddress!({ address: system, hostKeys: [] }, ctx),
			]);
		});
		// A preparation that ran first loaded the key and the save took it out; one that ran after loaded none.
		const { socket } = agentPaths(dataDir);
		assert.ok(!agentKeys(socket).includes(blobOf(publicKey)), "the agent holds no key a save took out");
	});

	it("the pins end as the store's after concurrent saves of new keys", async () => {
		const box = await k.thingIn(k.pi, "Box", INPUT);
		await k.holding(await owner(), k.pi, box, async (ref, ctx) => {
			// Settled, not all: the pins are what this case asks about, whatever a save answered.
			await Promise.allSettled([
				ref.setAddress!({ address: INPUT.address, hostKeys: [OTHER_KEY] }, ctx),
				ref.setAddress!({ address: INPUT.address, hostKeys: [HOST_KEY] }, ctx),
				ref.setAddress!({ address: INPUT.address, hostKeys: [OTHER_KEY] }, ctx),
			]);
		});
		assert.deepEqual(await pins(box), (await stored(box))?.hostKeys, "the pins are the store's");
	});
});

describe("the host-key scan", () => {
	it("admits a person who may make an SSH host there, never a guest or a person without Make", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		// Ann makes in Pi (Editor); Bob only uses and changes content there (Participant); Gus is a guest an invite let in.
		await k.role(k.pi, k.pi, { kind: "person", person: bob.person }, "participant");
		const { person: owned } = await k.things.machineOwner({}, context);
		const { link } = await k.things.createInvite(
			{ workspace: k.pi, role: "viewer", by: { kind: "person", person: owned } },
			context,
		);
		const redeemed = await k.things.redeemInvite({ link, name: "Gus" }, context);
		if (redeemed.kind !== "made") throw new Error(`the guest's invite redeemed as ${redeemed.kind}`);
		const gus: P4Principal = { kind: "person", person: redeemed.person, name: "Gus" };
		const scan = (principal: P4Principal) =>
			k.host.root(async (ctx) => (await ctx.get(SshHostKeyScan, { workspace: k.pi })).release(), context, {
				principal,
			});
		await scan(ann);
		assert.equal(await refusal(scan(bob)), "noMake", "a person without Make can't scan");
		assert.equal(await refusal(scan(gus)), "noMake", "a guest can't scan");
	});
});

describe("the workers' targets", () => {
	it("admit only a session's agent with Work, and answer the agent's socket, never the key", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await k.thingIn(workspace, "Box", INPUT);
		const agent: P4Principal = { kind: "worker", session };
		const target = await k.host.root(
			async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).target(ctx),
			context,
			{ principal: agent },
		);
		const row = await stored(box);
		assert.deepEqual(
			[target.host, target.user, target.port, target.hostKeyAlias],
			["build.example", "anna", 2222, hostKeyAlias(box)],
		);
		assert.equal(await readFile(target.identityFile!, "utf8"), `${row?.publicKey}\n`, "the public key file");
		assert.ok(target.identityAgent !== undefined, "Pi's agent holds the key");
		assert.match(
			// None written yet: no file.
			await readFile(target.knownHostsFile, "utf8").catch(() => ""),
			new RegExp(`^${hostKeyAlias(box)} ${HOST_KEY}$`, "m"),
			"the host's keys are trusted under its alias",
		);
		const ann = await k.person("Ann", workspace);
		const hold = (principal: P4Principal) =>
			k.host.root(async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).release(), context, {
				principal,
			});
		assert.equal(await refusal(hold(ann)), "notAgent", "a person gets no target");
		await k.holding(await owner(), workspace, box, async (ref, ctx) => {
			await ref.setAddress!({ address: INPUT.address, hostKeys: [OTHER_KEY] }, ctx);
		});
		const after = await targetOf(session, workspace, box);
		assert.ok(after.revision > target.revision, "a change of trust raises the revision");
		await k.role(workspace, box, { kind: "agent", session }, "none");
		assert.equal(await refusal(hold(agent)), "notAgent", "Work withheld, the agent gets no target");
	});
});

describe("Pi's agent", () => {
	it("missing on this machine, a key Pi makes fails the connection's preparation, saying so", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await k.thingIn(workspace, "Box", INPUT);
		const path = process.env.PATH;
		// No program is found: `ssh-agent` among them.
		process.env.PATH = dir;
		try {
			await assert.rejects(
				k.host.root(async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).target(ctx), context, {
					principal: { kind: "worker", session },
				}),
				/ssh-agent is not available on this machine/,
			);
		} finally {
			process.env.PATH = path;
		}
	});
});

describe("deleting", () => {
	it("forgets the host's trusted keys, its key in the agent and its data", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const box = await k.thingIn(workspace, "Box", INPUT);
		const target = await k.host.root(
			async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).target(ctx),
			context,
			{ principal: { kind: "worker", session } },
		);
		const row = await stored(box);
		assert.ok(agentKeys(target.identityAgent!).includes(blobOf(row!.publicKey)), "the agent holds the key");
		await k.things.remove({ workspace, thing: box }, context);
		await eventually(
			async () => stored(box),
			(row) => row === undefined,
		);
		assert.doesNotMatch(
			await readFile(target.knownHostsFile, "utf8"),
			new RegExp(hostKeyAlias(box)),
			"the deleted host's keys are forgotten",
		);
		await assert.rejects(readFile(target.identityFile!, "utf8"), "the public key file is gone");
		assert.ok(
			!agentKeys(target.identityAgent!).includes(blobOf(row!.publicKey)),
			"the deleted host's key is gone from the agent",
		);
	});
});
