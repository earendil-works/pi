// The SSH host kind on the server, beside the things, secrets and environments plugins (no SSH server needed). Secrets
// come staged (`SshDraft`): a make's input and a sign-in change carry a one-time handle of the person who staged it,
// which goes into the vault there, never into state or input; another person's handle, or one used already, is refused;
// a pasted key must open (with its passphrase). A make stores the address, the trusted host keys (pinned at once) and
// the sign-in; Edit gives the address, the sign-in as shown (no secret), the trusted fingerprints and the setters (a
// person with Use only gets none of it); a new host needs newly trusted keys; a replaced sign-in leaves the vault and
// the agent. This machine's own SSH setup is an owner's. Every write is one at a time per host. `SshDraft`'s Test
// connection is refused to a person who may not make (or edit) the host, and this machine's setup to all but owners;
// tests asked at once start in the order they came.
// `SshTargets` admits only a session's agent with Work there, and its first connection after a start pins the host's
// keys again (forgetting those a Pi before the rename to Pi Roam pinned under its old alias); without `ssh-agent` a
// key can't be prepared, and the error says why. Deleting the host forgets its pins (those under its alias before the
// rename to Pi Roam too), its key in the agent and its data. A host device policy holds back (the machines' interface
// may not be made) gives its agent no target and its Editor no Test, nor a new host's, until the policy relaxes.

import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { appendFile, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, it } from "node:test";
import { fileURLToPath } from "node:url";
import {
	type Ctx,
	BACKGROUND_CONTEXT as context,
	defineFacet,
	isChordError,
	type PiRoamPrincipal,
	type PluginFacet,
	type Reference,
	type SessionId,
	until,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine } from "@earendil-works/pi-roam/v1/environments";
import { FileVaultKind } from "@earendil-works/pi-roam/v1/secrets";
import { OneThing, type ServerConfig, ServerRuntime, ThingBlocks } from "@earendil-works/pi-roam/v1/server";
import { Secrets } from "@earendil-works/pi-roam/v1/server/secrets";
import {
	builtInPlugin,
	ids,
	type KindServer,
	kindServer,
	owner as machineOwner,
	pluginFacet,
	standInConfig,
	within,
} from "@earendil-works/pi-roam/v1/testing";
import { type PolicedConfig, policedConfig } from "../../../test/device-runtime.ts";
import { eventually } from "../../../test/until.ts";
import { hostKeyAlias, SshAccess } from "../access.ts";
import { agentPaths } from "../agent.ts";
import { type SignInChoice, SshHost, type SshHostId, type SshHostInput } from "../contract.ts";
import { SshDraft, SshTargets } from "../own.ts";
import { sshPlugin } from "../plugin.ts";
import sshServer from "../server.ts";
import { SshStore } from "../store.ts";

const ROOT = fileURLToPath(new URL("../", import.meta.url));

/** A host key as a make hands it over. */
const HOST_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIMJisdjhOE8uazpIcQL5GaHK6ZUG4lN3O0mlesuTlkOQ";

/** A second host key, for a new pin. */
const OTHER_KEY = "ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAIJYvTzDFWJ2bCvBMaxBVtOHDRKLsB4q5IOiaPjEr8jcB";

/** A box's address. */
const ADDRESS = { host: "build.example", port: 2222, user: "anna" };

let k: KindServer<typeof SshHost>;
let dir: string;
let dataDir: string;

beforeEach(async () => {
	dir = await mkdtemp(join(tmpdir(), "pi-roam-ssh-"));
	dataDir = join(dir, "data");
	await mkdir(dataDir, { mode: 0o700 });
	k = await sshServerOn(standInConfig());
});

/** The kind server of SSH hosts, its runtime reading the config files through `config`. */
async function sshServerOn(config: ServerConfig): Promise<KindServer<typeof SshHost>> {
	const runtime: PluginFacet<PiRoamPrincipal> = {
		name: "pi.server",
		facet: defineFacet((host) =>
			host.serve(ServerRuntime, {
				// The things plugin reads the machine, Secrets and the ssh plugin the data directory.
				compose: () =>
					({
						machine: { user: "ann", hostname: "test" },
						config,
						dataDir,
					}) as unknown as ServerRuntime,
			}),
		),
	};
	const server = await kindServer({ name: sshPlugin.name, root: ROOT, server: sshServer }, SshHost, context, [
		runtime,
		await pluginFacet(builtInPlugin("secrets"), "server", context),
		await pluginFacet(builtInPlugin("environments"), "server", context),
	]);
	const vault = await server.host.get(OneThing, { kind: FileVaultKind.name }, context);
	await until(vault.thing, (thing) => thing !== "", within("the file vault", context));
	vault.release();
	return server;
}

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
async function owner(): Promise<Extract<PiRoamPrincipal, { kind: "person" }>> {
	const { person, name } = await machineOwner(k, context);
	return { kind: "person", person, name };
}

/** A reference to a person's `SshDraft`. */
type Draft = Reference<typeof SshDraft>;

/** Runs `fn` with `person`'s own `SshDraft` in `where` (Pi by default), of a make or of host `machine`'s Settings. */
function drafting<T>(
	person: PiRoamPrincipal,
	fn: (draft: Draft, ctx: Ctx<PiRoamPrincipal>) => Promise<T>,
	where: WorkspaceId = k.pi,
	machine: SshHostId | "" = "",
): Promise<T> {
	return k.host.root(async (ctx) => fn(await ctx.get(SshDraft, { workspace: where, machine }), ctx), context, {
		principal: person,
	});
}

/** Makes an SSH host in `where` as `person`, with `signIn` (their staged handle) and `input`'s rest. */
function makeAs(
	person: Extract<PiRoamPrincipal, { kind: "person" }>,
	signIn: SignInChoice,
	where: WorkspaceId = k.pi,
	input: Omit<SshHostInput, "signIn"> = { address: ADDRESS, hostKeys: [HOST_KEY] },
): Promise<SshHostId> {
	// The make made a thing of the SSH host kind.
	return k.things.make(
		{
			kind: SshHost.name,
			name: "Box",
			workspace: where,
			input: { ...input, signIn },
			by: { kind: "person", person: person.person },
		},
		context,
	) as Promise<SshHostId>;
}

/** A new private key, OpenSSH format, with `passphrase` (`""`: none): its text and its public key line. */
function newKey(passphrase: string): { readonly key: string; readonly publicKey: string } {
	const file = join(dir, `key-${Math.random().toString(16).slice(2)}`);
	execFileSync("ssh-keygen", ["-q", "-t", "ed25519", "-N", passphrase, "-f", file]);
	return {
		key: execFileSync("cat", [file], { encoding: "utf8" }),
		publicKey: execFileSync("cat", [`${file}.pub`], { encoding: "utf8" }).trim(),
	};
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
		return execFileSync("ssh-add", ["-L"], {
			encoding: "utf8",
			env: { ...process.env, SSH_AUTH_SOCK: socket },
			stdio: ["ignore", "pipe", "ignore"],
		})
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

/** The pins Pi's known-hosts file holds for SSH host `box` (each as type and key). */
async function pins(box: SshHostId): Promise<string[]> {
	const text = await readFile(join(dataDir, "ssh", "known_hosts"), "utf8").catch(() => "");
	return text
		.split("\n")
		.filter((line) => line.startsWith(`${hostKeyAlias(box)} `))
		.map((line) => line.split(" ").slice(1, 3).join(" "));
}

/** The vault's bytes of token `token` of `box`, as text; `undefined` once gone. */
async function vaulted(box: SshHostId, token: string): Promise<string | undefined> {
	const secrets = await k.host.get(Secrets, {}, context);
	return secrets.get({ thing: box, token }, context).then(
		(value) => new TextDecoder().decode(value),
		() => undefined,
	);
}

describe("secrets come staged", () => {
	it("Pi's key: staged before the host exists, its private key into the vault at the make, only a handle in the input", async () => {
		const ann = await k.person("Ann");
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx));
		assert.match(staged.publicKey, /^ssh-ed25519 /);
		assert.match(staged.fingerprint, /^SHA256:/);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle });
		const row = (await stored(box))!;
		assert.ok(row.signIn.kind === "managed" && row.signIn.publicKey === staged.publicKey, "the staged key is kept");
		assert.match((await vaulted(box, row.signIn.token)) ?? "", /^-----BEGIN OPENSSH PRIVATE KEY-----\n/);
		assert.deepEqual(await pins(box), [HOST_KEY], "the accepted pin is there right after the make");
		await k.holding(ann, k.pi, box, async (ref) => {
			assert.deepEqual(ref.signIn!.value, {
				kind: "managed",
				publicKey: staged.publicKey,
				type: staged.type,
				fingerprint: staged.fingerprint,
			});
			assert.doesNotMatch(JSON.stringify([ref.address!.value, ref.signIn!.value]), /PRIVATE KEY/);
		});
	});

	it("a password and a pasted key with its passphrase go into the vault; the view shows no secret", async () => {
		const ann = await k.person("Ann");
		const password = await drafting(ann, (draft, ctx) =>
			draft.stagePassword({ password: "s3cret pass", use: "signIn" }, ctx),
		);
		const byPassword = await makeAs(ann, { kind: "password", handle: password });
		const passwordRow = (await stored(byPassword))!;
		assert.ok(passwordRow.signIn.kind === "password");
		assert.equal(await vaulted(byPassword, passwordRow.signIn.token), "s3cret pass", "the password is in the vault");
		const { key, publicKey } = newKey("open sesame");
		const pasted = await drafting(ann, (draft, ctx) => draft.stageKey({ key, passphrase: "open sesame" }, ctx));
		assert.equal(blobOf(pasted.publicKey), blobOf(publicKey), "the key's own public key, read as it opened");
		const byKey = await makeAs(ann, { kind: "pasted", handle: pasted.handle });
		const keyRow = (await stored(byKey))!;
		assert.ok(keyRow.signIn.kind === "pasted" && keyRow.signIn.passphrase !== "");
		assert.equal(await vaulted(byKey, keyRow.signIn.passphrase), "open sesame", "the passphrase is in the vault");
		await k.holding(ann, k.pi, byKey, async (ref) => {
			assert.deepEqual(ref.signIn!.value, {
				kind: "pasted",
				type: pasted.type,
				fingerprint: pasted.fingerprint,
				passphrase: true,
			});
		});
		await k.holding(ann, k.pi, byPassword, async (ref) => {
			assert.deepEqual(ref.signIn!.value, { kind: "password" });
		});
	});

	it("a pasted key without a passphrase, and one whose passphrase is wrong refused", async () => {
		const ann = await k.person("Ann");
		const plain = newKey("");
		const staged = await drafting(ann, (draft, ctx) => draft.stageKey({ key: plain.key }, ctx));
		assert.equal(blobOf(staged.publicKey), blobOf(plain.publicKey));
		const locked = newKey("right");
		assert.equal(
			await refusal(drafting(ann, (draft, ctx) => draft.stageKey({ key: locked.key, passphrase: "wrong" }, ctx))),
			"badKey",
			"a key that doesn't open is refused",
		);
		assert.equal(await refusal(drafting(ann, (draft, ctx) => draft.stageKey({ key: "not a key" }, ctx))), "badKey");
	});

	it("a handle is the person's who staged it, and is used once", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		assert.equal(await refusal(makeAs(bob, { kind: "password", handle })), "staleHandle", "another's handle");
		await makeAs(ann, { kind: "password", handle });
		assert.equal(await refusal(makeAs(ann, { kind: "password", handle })), "staleHandle", "a handle used already");
	});
});

describe("this machine's SSH setup", () => {
	it("is an owner's: a maker or an editor who is no owner is refused it", async () => {
		const ann = await k.person("Ann");
		assert.equal(await refusal(makeAs(ann, { kind: "system" })), "systemOwnerOnly", "a maker who is no owner");
		const box = await makeAs(await owner(), { kind: "system", identityFile: "/keys/id" });
		assert.deepEqual((await stored(box))?.signIn, { kind: "system", identityFile: "/keys/id" });
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const other = await makeAs(ann, { kind: "password", handle });
		await k.holding(ann, k.pi, other, async (ref, ctx) => {
			assert.equal(
				await refusal(ref.setSignIn!({ signIn: { kind: "system" } }, ctx)),
				"systemOwnerOnly",
				"an editor who is no owner",
			);
		});
	});
});

describe("Edit", () => {
	it("gives an Editor the address, the sign-in and the fingerprints; a person with Use only gets none", async () => {
		const ann = await k.person("Ann");
		// Bob an Editor of a place below Pi alone: Use is read there (Editor), Edit capped (Participant from below).
		const place = await k.workspace(ids.session("s7"));
		const bob = await k.person("Bob", place);
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle });
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			assert.deepEqual(ref.address!.value, ADDRESS);
			await until(ref.hostKey!, (keys) => keys.rows[0]?.type === "ssh-ed25519", within("the trusted key", ctx));
			await ref.setAddress!({ address: { ...ADDRESS, user: "root" }, hostKeys: [] }, ctx);
			await until(ref.address!, (address) => address.user === "root", within("the new user", ctx));
		});
		assert.deepEqual(await k.granted(bob, place, box), ["read", "use"], "Bob uses it, and gets nothing of Edit's");
	});

	it("refuses a new host without newly trusted keys, replaces the pins at once with them", async () => {
		const ann = await k.person("Ann");
		// Pi's key signs a challenge and gives nothing away: it may go along to a new destination.
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx));
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle });
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			const moved = { ...ADDRESS, host: "other.example" };
			assert.equal(
				await refusal(ref.setAddress!({ address: moved, hostKeys: [] }, ctx)),
				"scanAgain",
				"a new host without newly trusted keys is refused",
			);
			await ref.setAddress!({ address: moved, hostKeys: [OTHER_KEY] }, ctx);
		});
		assert.deepEqual(await pins(box), [OTHER_KEY], "the old pin is gone, the new one there");
	});

	it("a changed key at an unchanged address is trusted with Save, no address change needed", async () => {
		const ann = await k.person("Ann");
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx));
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle });
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			await ref.setAddress!({ address: ADDRESS, hostKeys: [OTHER_KEY] }, ctx);
		});
		assert.deepEqual(await pins(box), [OTHER_KEY], "the new key is trusted, the address the same");
	});

	it("a replaced sign-in leaves the vault and the agent, and raises the revision", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const before = (await stored(box))!;
		const target = await targetOf(session, workspace, box);
		assert.ok(agentKeys(target.identityAgent!).includes(blobOf(staged.publicKey)), "the agent holds Pi's key");
		const handle = await drafting(
			ann,
			(draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx),
			workspace,
		);
		await k.holding(ann, workspace, box, async (ref, ctx) => {
			await ref.setSignIn!({ signIn: { kind: "password", handle } }, ctx);
			await until(ref.signIn!, (signIn) => signIn.kind === "password", within("the new sign-in", ctx));
		});
		assert.ok(before.signIn.kind === "managed");
		assert.equal(await vaulted(box, before.signIn.token), undefined, "Pi's key is gone from the vault");
		assert.ok(
			!agentKeys(target.identityAgent!).includes(blobOf(staged.publicKey)),
			"Pi's key is gone from the agent",
		);
		assert.ok((await stored(box))!.revision > before.revision, "the revision rose");
	});
});

describe("one write at a time per host", () => {
	it("the pins end as the store's after concurrent saves of new keys", async () => {
		const ann = await k.person("Ann");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle });
		const access = await k.host.get(SshAccess, {}, context);
		await Promise.allSettled([
			access.change({ machine: box, address: ADDRESS, hostKeys: [OTHER_KEY] }, context),
			access.change({ machine: box, address: ADDRESS, hostKeys: [HOST_KEY] }, context),
			access.change({ machine: box, address: ADDRESS, hostKeys: [OTHER_KEY] }, context),
		]);
		assert.deepEqual(await pins(box), (await stored(box))?.hostKeys, "the pins are the store's");
	});

	it("an address change and a sign-in change at once both hold, and the token kept has its secret", async () => {
		const ann = await k.person("Ann");
		const first = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "one", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle: first });
		const second = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "two", use: "signIn" }, ctx));
		const access = await k.host.get(SshAccess, {}, context);
		await Promise.all([
			access.changeSignIn(
				{ machine: box, signIn: { kind: "password", handle: second }, person: ann.person },
				context,
			),
			access.change({ machine: box, address: { ...ADDRESS, user: "root" }, hostKeys: [] }, context),
		]);
		const row = (await stored(box))!;
		assert.ok(row.signIn.kind === "password");
		assert.deepEqual(
			[row.address.user, await vaulted(box, row.signIn.token)],
			["root", "two"],
			"both changes hold, the token kept has its secret",
		);
		assert.deepEqual(row.retired, [], "every replaced secret cleaned up");
	});
});

describe("Test connection's rights", () => {
	it("is a drafter's: refused to a guest, a person without Make, or one testing a host they don't edit", async () => {
		const ann = await k.person("Ann");
		const bob = await k.person("Bob");
		await k.role(k.pi, k.pi, { kind: "person", person: bob.person }, "participant");
		const { person: owned } = await machineOwner(k, context);
		const { link } = await k.things.createInvite(
			{ workspace: k.pi, role: "viewer", by: { kind: "person", person: owned } },
			context,
		);
		const redeemed = await k.things.redeemInvite({ link, name: "Gus" }, context);
		if (redeemed.kind !== "made") throw new Error(`the guest's invite redeemed as ${redeemed.kind}`);
		const gus: PiRoamPrincipal = { kind: "person", person: redeemed.person, name: "Gus" };
		const elsewhere = await k.workspace(ids.session("s9"));
		const theirs = await makeAs(await owner(), { kind: "system" }, elsewhere);
		const test = (person: PiRoamPrincipal, machine: SshHostId | undefined, signIn: SignInChoice | undefined) =>
			drafting(
				person,
				(draft, ctx) =>
					draft.test(
						{
							address: { host: "127.0.0.1", port: 1 },
							hostKeys: [],
							...(signIn === undefined ? {} : { signIn }),
						},
						ctx,
					),
				k.pi,
				machine ?? "",
			);
		assert.equal(await refusal(test(gus, undefined, undefined)), "noMake", "a guest can't draft");
		assert.equal(await refusal(test(bob, undefined, undefined)), "noMake", "a person without Make can't draft");
		assert.equal(await refusal(test(ann, theirs, undefined)), "noEdit", "a host she doesn't edit");
		assert.equal(await refusal(test(ann, undefined, { kind: "system" })), "systemOwnerOnly");
		assert.notEqual(await refusal(test(ann, undefined, undefined)), "noMake", "an Editor tests");
	});

	it("tests asked at once start in the order they came: the last one asked is the person's run", async () => {
		const ann = await k.person("Ann");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle });
		// The first has more to check before it starts (the saved sign-in, the host's own pins) than the second.
		const slow = { address: ADDRESS, hostKeys: [], signIn: { kind: "saved" as const } };
		const fast = { address: { host: "127.0.0.1", port: 1 }, hostKeys: [HOST_KEY] };
		const last = await drafting(
			ann,
			async (draft, ctx) => {
				const [, second] = await Promise.all([draft.test(slow, ctx), draft.test(fast, ctx)]);
				// A run a newer one ended reports nothing more: the end shown is the last run's.
				return until(
					draft.run,
					(run) => run !== null && run.status !== "running",
					within("the last run's end", ctx),
				).then((run) => ({ second, run: run?.run }));
			},
			k.pi,
			box,
		);
		assert.equal(last.run, last.second, "the test asked last is the one that ran");
	});

	it("staged secrets are capped per person, across their drafts", async () => {
		const ann = await k.person("Ann");
		const drafts = [k.pi, await k.workspace(ids.session("s1")), await k.workspace(ids.session("s2"))];
		const stage = (where: WorkspaceId, use: "signIn" | "install") =>
			drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use }, ctx), where);
		for (const where of drafts.slice(0, 2)) {
			await stage(where, "signIn");
			await stage(where, "install");
		}
		await stage(drafts[2]!, "signIn");
		assert.equal(await refusal(stage(drafts[2]!, "install")), "tooManyStaged", "a sixth waiting secret is refused");
		// Staging again for a use replaces its secret: no room taken.
		await stage(drafts[2]!, "signIn");
	});

	it("a draft keeps one secret per use: a form opened again finds Pi's key, staging again replaces", async () => {
		const ann = await k.person("Ann");
		// Five forms opened and closed without a make leave one Pi's key waiting, handed out again to the sixth.
		const keys = [];
		for (let opened = 0; opened < 6; opened++)
			keys.push(await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx)));
		assert.equal(new Set(keys.map(({ handle }) => handle)).size, 1, "one key, the same each time");
		const first = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "one", use: "signIn" }, ctx));
		const second = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "two", use: "signIn" }, ctx));
		assert.equal(await refusal(makeAs(ann, { kind: "password", handle: first })), "staleHandle", "replaced");
		const box = await makeAs(ann, { kind: "password", handle: second });
		const row = (await stored(box))!;
		assert.ok(row.signIn.kind === "password");
		assert.equal(await vaulted(box, row.signIn.token), "two");
	});

	it("two trusted keys of one type are refused, in a make and in a test", async () => {
		const ann = await k.person("Ann");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const twice = { address: ADDRESS, hostKeys: [HOST_KEY, OTHER_KEY] };
		assert.equal(await refusal(makeAs(ann, { kind: "password", handle }, k.pi, twice)), "duplicateKeyType");
		assert.equal(
			await refusal(
				drafting(ann, (draft, ctx) => draft.test({ address: ADDRESS, hostKeys: [HOST_KEY, OTHER_KEY] }, ctx)),
			),
			"duplicateKeyType",
			"a test with two keys of one type is refused, never run",
		);
	});
});

describe("saved credentials stay bound to their destination", () => {
	it("an Editor can't move the owner's own-setup host, nor test its saved sign-in", async () => {
		const ann = await k.person("Ann");
		const box = await makeAs(await owner(), { kind: "system" });
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			assert.equal(
				await refusal(ref.setAddress!({ address: { ...ADDRESS, user: "root" }, hostKeys: [] }, ctx)),
				"systemOwnerOnly",
				"the stored sign-in is checked, not only a new one",
			);
		});
		assert.equal(
			await refusal(
				drafting(
					ann,
					(draft, ctx) => draft.test({ address: ADDRESS, hostKeys: [], signIn: { kind: "saved" } }, ctx),
					k.pi,
					box,
				),
			),
			"systemOwnerOnly",
			"a saved test resolves to the stored kind",
		);
	});

	it("a saved password is tested only at its own host, port and keys", async () => {
		const ann = await k.person("Ann");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle });
		const test = (address: typeof ADDRESS, hostKeys: string[]) =>
			drafting(ann, (draft, ctx) => draft.test({ address, hostKeys, signIn: { kind: "saved" } }, ctx), k.pi, box);
		assert.equal(await refusal(test({ ...ADDRESS, host: "evil.example" }, [])), "savedElsewhere", "another host");
		assert.equal(await refusal(test({ ...ADDRESS, port: 2223 }, [])), "savedElsewhere", "another port");
		assert.equal(await refusal(test(ADDRESS, [OTHER_KEY])), "savedElsewhere", "a host presenting other keys");
		assert.equal(await refusal(test(ADDRESS, [])), "admitted", "its own destination");
	});

	it("a password host moved or given new keys needs the password again", async () => {
		const ann = await k.person("Ann");
		const handle = await drafting(ann, (draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx));
		const box = await makeAs(ann, { kind: "password", handle });
		const before = (await stored(box))!;
		await k.holding(ann, k.pi, box, async (ref, ctx) => {
			const moved = { ...ADDRESS, host: "other.example" };
			assert.equal(
				await refusal(ref.setAddress!({ address: moved, hostKeys: [OTHER_KEY] }, ctx)),
				"credentialsAgain",
				"the saved password doesn't go to the new host",
			);
			assert.equal(
				await refusal(ref.setAddress!({ address: ADDRESS, hostKeys: [OTHER_KEY] }, ctx)),
				"credentialsAgain",
				"nor to a host presenting a new key",
			);
			const again = await drafting(ann, (draft, inner) =>
				draft.stagePassword({ password: "pw2", use: "signIn" }, inner),
			);
			await ref.setAddress!(
				{ address: moved, hostKeys: [OTHER_KEY], signIn: { kind: "password", handle: again } },
				ctx,
			);
		});
		const after = (await stored(box))!;
		assert.ok(after.signIn.kind === "password" && before.signIn.kind === "password");
		assert.equal(await vaulted(box, after.signIn.token), "pw2", "the new password is kept with the move");
		assert.equal(await vaulted(box, before.signIn.token), undefined, "the old one left the vault");
	});
});

describe("a pasted key shared by two hosts", () => {
	it("stays usable by one after the other switched away from it", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const { key, publicKey } = newKey("");
		const stage = () => drafting(ann, (draft, ctx) => draft.stageKey({ key }, ctx), workspace);
		const a = await makeAs(ann, { kind: "pasted", handle: (await stage()).handle }, workspace);
		const b = await makeAs(ann, { kind: "pasted", handle: (await stage()).handle }, workspace);
		await targetOf(session, workspace, a);
		const target = await targetOf(session, workspace, b);
		const handle = await drafting(
			ann,
			(draft, ctx) => draft.stagePassword({ password: "pw", use: "signIn" }, ctx),
			workspace,
		);
		await k.holding(ann, workspace, a, async (ref, ctx) => {
			await ref.setSignIn!({ signIn: { kind: "password", handle } }, ctx);
		});
		await targetOf(session, workspace, b);
		assert.ok(agentKeys(target.identityAgent!).includes(blobOf(publicKey)), "B's key is in the agent again");
	});
});

describe("the workers' targets", () => {
	it("admit only a session's agent with Work, and answer the agent's socket, never the key", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const agent: PiRoamPrincipal = { kind: "worker", session };
		const target = await targetOf(session, workspace, box);
		assert.deepEqual(
			[target.host, target.user, target.port, target.hostKeyAlias],
			["build.example", "anna", 2222, hostKeyAlias(box)],
		);
		assert.equal(await readFile(target.identityFile!, "utf8"), `${staged.publicKey}\n`, "the public key file");
		assert.equal(target.identityAgent, (await agentPaths(dataDir)).socket, "Pi's agent holds the key");
		const hold = (principal: PiRoamPrincipal) =>
			k.host.root(async (ctx) => (await ctx.get(SshTargets, { workspace, machine: box })).release(), context, {
				principal,
			});
		assert.equal(await refusal(hold(ann)), "notAgent", "a person gets no target");
		await k.role(workspace, box, { kind: "agent", session }, "none");
		assert.equal(await refusal(hold(agent)), "notAgent", "Work withheld, the agent gets no target");
	});

	it("at the first connection after a start, pin the host's keys again and forget those under its old alias", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const knownHosts = join(dataDir, "ssh", "known_hosts");
		// The file as a Pi before the rename to Pi Roam left it: the host's pin under its old alias alone; then a start.
		await writeFile(knownHosts, `p4-ssh-${box} ${OTHER_KEY}\n`);
		assert.deepEqual(await pins(box), [], "nothing under the new alias yet");
		await k.reload();
		await targetOf(session, workspace, box);
		assert.doesNotMatch(
			await readFile(knownHosts, "utf8"),
			new RegExp(`p4-ssh-${box}`),
			"the old alias's pin is gone",
		);
		assert.deepEqual(await pins(box), [HOST_KEY], "the host's key is pinned under its alias again");
	});
});

describe("an SSH host device policy holds back", () => {
	let admin: string;
	let reader: PolicedConfig;

	/** Writes device policy's pi.json with `kinds`. */
	const policy = (kinds: object) => writeFile(join(admin, "pi.json"), JSON.stringify({ kinds }), { mode: 0o600 });

	beforeEach(async () => {
		// This describe's own server, its runtime reading a device policy folder of the test's own.
		await k.close();
		admin = await realpath(await mkdtemp(join(tmpdir(), "pi-roam-ssh-admin-")));
		reader = await policedConfig(dir, admin, context);
		k = await sshServerOn(reader);
	});

	afterEach(async () => {
		reader.close();
		await rm(admin, { recursive: true, force: true });
	});

	it("gives its agent no target and its Editor no Test, nor a new host's; once relaxed, both again", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const target = (await targetOf(session, workspace, box)).host;
		assert.equal(target, "build.example", "a target while allowed");
		const test = (machine: SshHostId | "") =>
			refusal(
				drafting(ann, (draft, ctx) => draft.test({ address: ADDRESS, hostKeys: [] }, ctx), workspace, machine),
			);
		const blocks = await k.host.get(ThingBlocks, { thing: box, kind: SshHost.name }, context);
		await policy({ [Machine.name]: { make: "none" } });
		await until(blocks.judged, ({ block }) => block?.reason === "noMake", within("held back", context));
		// Its answer withheld: the agent's Work, the Editor's Edit and Pi's offer to make SSH hosts with it.
		await eventually(async () => {
			const key = await refusal(targetOf(session, workspace, box));
			if (key !== "notAgent") throw new Error(`the agent's target refused while held back: ${key}`);
		});
		assert.equal(await test(box), "noEdit", "no Test of the held-back host");
		assert.equal(await test(""), "noMake", "no Test of a new host");
		await policy({});
		await until(blocks.judged, ({ block }) => block === null, within("let in again", context));
		await eventually(async () => {
			const key = await refusal(targetOf(session, workspace, box));
			if (key !== "admitted") throw new Error(`the agent's target once relaxed: ${key}`);
		});
		assert.equal(await test(box), "admitted", "its Test once relaxed");
		assert.equal(await test(""), "admitted", "a new host's Test once relaxed");
		blocks.release();
	});
});

describe("Pi's agent", () => {
	it("missing on this machine, a key can't be prepared, and the error says so", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const path = process.env.PATH;
		// No program is found: `ssh-agent` among them.
		process.env.PATH = dir;
		try {
			await assert.rejects(targetOf(session, workspace, box), /ssh-agent is not available on this machine/);
		} finally {
			process.env.PATH = path;
		}
	});
});

describe("a host's last problem", () => {
	it("from a connection prepared before the host changed is dropped: the newer connection's word stands", async () => {
		const ann = await k.person("Ann");
		const box = await makeAs(ann, {
			kind: "managed",
			handle: (await drafting(ann, (d, ctx) => d.stageManagedKey(ctx))).handle,
		});
		const access = await k.host.get(SshAccess, {}, context);
		const old = (await stored(box))!.revision;
		await access.change({ machine: box, address: { ...ADDRESS, user: "root" }, hostKeys: [OTHER_KEY] }, context);
		const now = (await stored(box))!.revision;
		const problem = { message: { namespace: "pi.ssh", key: "refused", params: [] }, details: "refused" };
		await access.report({ machine: box, revision: now, problem }, context);
		// The connection made before the change ends late, and well.
		await access.report({ machine: box, revision: old, problem: null }, context);
		assert.deepEqual((await access.problems.get(box, context))?.problem, problem, "the newer problem stays");
		await access.forget({ machine: box }, context);
		await access.report({ machine: box, revision: now, problem }, context);
		assert.equal((await access.problems.get(box, context))?.problem ?? null, null, "nothing kept for a host gone");
	});
});

describe("a person's draft", () => {
	it("is one host's or a make's: Edit admits the host's alone, and a run shows only in its own draft", async () => {
		const ann = await k.person("Ann");
		const box = await makeAs(ann, {
			kind: "managed",
			handle: (await drafting(ann, (d, ctx) => d.stageManagedKey(ctx))).handle,
		});
		const elsewhere = await k.workspace(ids.session("s9"));
		const theirs = await makeAs(await owner(), { kind: "system" }, elsewhere);
		assert.equal(
			await refusal(drafting(ann, async (draft) => draft.release(), k.pi, theirs)),
			"noEdit",
			"a host she doesn't edit",
		);
		const fast = { address: { host: "127.0.0.1", port: 1 }, hostKeys: [HOST_KEY] };
		const id = await drafting(ann, (draft, ctx) => draft.test(fast, ctx), k.pi, box);
		await drafting(
			ann,
			(draft, ctx) => until(draft.run, (run) => run?.run === id && run.status !== "running", within("the run", ctx)),
			k.pi,
			box,
		);
		const shown = await drafting(ann, (draft, ctx) => until(draft.run, () => true, within("the make's draft", ctx)));
		assert.equal(shown, null, "the make's draft shows none of it");
	});
});

describe("deleting", () => {
	it("forgets the host's trusted keys, its key in the agent and its data", async () => {
		const session = ids.session("s1");
		const workspace = await k.workspace(session);
		const ann = await k.person("Ann", workspace);
		const staged = await drafting(ann, (draft, ctx) => draft.stageManagedKey(ctx), workspace);
		const box = await makeAs(ann, { kind: "managed", handle: staged.handle }, workspace);
		const target = await targetOf(session, workspace, box);
		assert.ok(agentKeys(target.identityAgent!).includes(blobOf(staged.publicKey)), "the agent holds the key");
		// A pin a Pi before the rename to Pi Roam wrote, under the host's old alias.
		await appendFile(target.knownHostsFile, `p4-ssh-${box} ${HOST_KEY}\n`);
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
		assert.doesNotMatch(
			await readFile(target.knownHostsFile, "utf8"),
			new RegExp(`p4-ssh-${box}`),
			"the deleted host's keys under its old alias are forgotten",
		);
		await assert.rejects(readFile(target.identityFile!, "utf8"), "the public key file is gone");
		assert.ok(
			!agentKeys(target.identityAgent!).includes(blobOf(staged.publicKey)),
			"the deleted host's key is gone from the agent",
		);
	});
});
