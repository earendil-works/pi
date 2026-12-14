// The ssh plugin's part of a restore's carry-over (`RestoreCarryOvers`, stage `machines`): the SSH hosts the new Pi's
// owner added in Pi before restoring. A restore replaces the server store, so their things, their address and trusted
// keys (the hosts' documents) and their sign-in's tokens go; their secrets (a password, Pi's key made for the host, a
// pasted key and its passphrase) were in the vault's table, which the restore replaces too. Pi's key is one per host, in the
// vault, never a file of the data directory: it is carried like any other secret. Exported: each host's name, address,
// trusted keys and sign-in with its secrets read from the vault (the record is sealed). Applied on the restored Pi:
// the host in Pi at the same address (host, port, user) gets the carried keys and sign-in (`SshAccess.adopt`), so its
// sessions keep their machine; with none, a host is made in Pi under the carried host's id as its key (made once, even
// when the apply runs again after a crash), then gets them the same way.

import {
	arr,
	type Ctx,
	checkValue,
	contribute,
	type FacetHost,
	idOf,
	int,
	invalid,
	lit,
	obj,
	opt,
	type P4Principal,
	PluginError,
	type Reference,
	type Static,
	str,
	type ThingId,
	union,
} from "@earendil-works/p4/v1";
import { callerKey, Gives, makeThing, Things } from "@earendil-works/p4/v1/server";
import { RestoreCarryOvers } from "@earendil-works/p4/v1/server/backup";
import { reconnectMachine } from "@earendil-works/p4/v1/server/environments";
import { Secrets, withSecret } from "@earendil-works/p4/v1/server/secrets";
import { SshAccess } from "./access.ts";
import { type SshAddress, SshHost, type SshHostId } from "./contract.ts";
import type { CarriedSignIn } from "./own.ts";
import { sshPlugin } from "./plugin.ts";
import { SshStore, type StoredSignIn } from "./store.ts";

/** A carried sign-in as the record holds it: secrets in base64 (the record is JSON). */
const RecordSignIn = union([
	obj({ kind: lit("password"), password: str() }),
	obj({ kind: lit("managed"), privateKey: str(), publicKey: str() }),
	obj({ kind: lit("pasted"), privateKey: str(), publicKey: str(), passphrase: opt(str()) }),
	obj({ kind: lit("system"), identityFile: opt(str()) }),
]);

/** One carried host: its id on the new Pi (the key a host made for it is kept under), name, address, keys, sign-in. */
const RecordHost = obj({
	thing: str(),
	name: str({ min: 1, max: 200 }),
	address: obj({ host: str(), port: opt(int()), user: opt(str()) }),
	hostKeys: arr(str()),
	signIn: RecordSignIn,
});

/** The ssh plugin's carried record: the hosts in Pi. */
const CarriedHosts = obj({ hosts: arr(RecordHost) });

type CarriedHosts = Static<typeof CarriedHosts>;

/** Contributes the SSH hosts' carry-over on `host`. */
export function contributeCarryOver(host: FacetHost<P4Principal>): void {
	contribute(host, sshPlugin.id("carry-over"), (self) => {
		const things = self.get(Things, {});
		const store = self.get(SshStore, {});
		const access = self.get(SshAccess, {});
		const secrets = self.get(Secrets, {});
		self.contribute(RestoreCarryOvers, [
			{
				name: sshPlugin.id("hosts"),
				stage: "machines",
				exported: async (ctx) => {
					const hosts: Static<typeof RecordHost>[] = [];
					for (const { thing, name } of await hostsInPi(things, ctx)) {
						const stored = await store.hosts.get(thing, ctx);
						if (stored === undefined) continue;
						const signIn = await exportedSignIn(secrets, thing, stored.signIn, ctx).catch(unreadable);
						// A host whose secret can't be read here is left: it asks for its sign-in again as it is.
						if (signIn === undefined) continue;
						hosts.push({ thing, name, address: stored.address, hostKeys: stored.hostKeys, signIn });
					}
					return hosts.length === 0 ? null : { hosts };
				},
				apply: async (record, ctx) => {
					// A record this plugin exported, read back from a file (a trust boundary).
					if (checkValue(CarriedHosts, record) !== undefined) {
						throw invalid("args", "ssh: the carried hosts are not ones this plugin exported");
					}
					const pi = await things.pi({}, ctx);
					const owner = await things.owner({}, ctx);
					for (const carried of (record as CarriedHosts).hosts) {
						const machine =
							(await sameAddress(things, store, carried.address, ctx)) ??
							(
								await makeThing(
									things,
									SshHost,
									{
										workspace: pi,
										name: carried.name,
										// The machine's own setup until `adopt` below: the owner's to choose.
										input: {
											address: carried.address,
											hostKeys: carried.hostKeys,
											signIn: { kind: "system" },
										},
										by: { kind: "person", person: owner },
										key: carried.thing,
									},
									ctx,
								)
							).thing;
						const { address, hostKeys } = carried;
						await access.adopt({ machine, address, hostKeys, signIn: signInOf(carried.signIn) }, ctx);
						await reconnectMachine(machine, ctx);
					}
				},
			},
		]);
	});
}

/** `undefined` for a secret the vault can't give (missing, unreadable, its key gone); any other failure passes on. */
function unreadable(error: unknown): undefined {
	if (error instanceof PluginError && error.code.startsWith("pi.secrets.")) return undefined;
	throw error;
}

/** The SSH hosts in Pi with their names, as the machine's owner is let in on them there. */
async function hostsInPi(
	things: Reference<typeof Things>,
	ctx: Ctx<P4Principal>,
): Promise<{ readonly thing: SshHostId; readonly name: string }[]> {
	const pi = await things.pi({}, ctx);
	// A caller key reads the person's id alone (the name is no part of it).
	const owner = callerKey({ kind: "person", person: await things.owner({}, ctx), name: "" });
	const answers = (await ctx.get(Gives, { workspace: pi, callerKey: owner })).answers.value;
	return Object.entries(answers).flatMap(([thing, answer]) => {
		// The answers are keyed by thing id: an SSH host's when its kind is.
		const host = answer.depth === 0 ? idOf(SshHost, { thing: thing as ThingId, kind: answer.kind }) : undefined;
		return host === undefined ? [] : [{ thing: host, name: answer.name }];
	});
}

/** The SSH host in Pi at `address` (host, port, user: the port's default the same as 22), if any. */
async function sameAddress(
	things: Reference<typeof Things>,
	store: Reference<typeof SshStore>,
	address: SshAddress,
	ctx: Ctx<P4Principal>,
): Promise<SshHostId | undefined> {
	for (const { thing } of await hostsInPi(things, ctx)) {
		const stored = (await store.hosts.get(thing, ctx))?.address;
		if (
			stored !== undefined &&
			stored.host === address.host &&
			(stored.port ?? 22) === (address.port ?? 22) &&
			stored.user === address.user
		) {
			return thing;
		}
	}
	return undefined;
}

/** Host `machine`'s stored sign-in with its secrets read from the vault, in base64. */
async function exportedSignIn(
	secrets: Reference<typeof Secrets>,
	machine: SshHostId,
	signIn: StoredSignIn,
	ctx: Ctx<P4Principal>,
): Promise<Static<typeof RecordSignIn>> {
	const read = (token: string) =>
		withSecret(secrets, { thing: machine, token }, (bytes) => Buffer.from(bytes).toString("base64"), ctx);
	switch (signIn.kind) {
		case "system":
			return signIn;
		case "password":
			return { kind: "password", password: await read(signIn.token) };
		case "managed":
			return { kind: "managed", privateKey: await read(signIn.token), publicKey: signIn.publicKey };
		case "pasted":
			return {
				kind: "pasted",
				privateKey: await read(signIn.token),
				publicKey: signIn.publicKey,
				...(signIn.passphrase === "" ? {} : { passphrase: await read(signIn.passphrase) }),
			};
	}
}

/** A record's sign-in as the hosts' writer takes it: its secrets as bytes. */
function signInOf(signIn: Static<typeof RecordSignIn>): CarriedSignIn {
	const bytes = (text: string) => new Uint8Array(Buffer.from(text, "base64"));
	switch (signIn.kind) {
		case "system":
			return signIn;
		case "password":
			return { kind: "password", password: bytes(signIn.password) };
		case "managed":
			return { kind: "managed", privateKey: bytes(signIn.privateKey), publicKey: signIn.publicKey };
		case "pasted":
			return {
				kind: "pasted",
				privateKey: bytes(signIn.privateKey),
				publicKey: signIn.publicKey,
				...(signIn.passphrase === undefined ? {} : { passphrase: bytes(signIn.passphrase) }),
			};
	}
}
