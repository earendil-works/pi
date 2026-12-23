// SSH hosts for the ssh plugin's component tests, in the test process: one made by a person with a secret they staged, as
// their page would, another editor's changes to it, what one has saved, and the key staged for a make.

import { BACKGROUND_CONTEXT as context, type PersonId, type WorkspaceId } from "@earendil-works/pi-roam/v1";
import { makeThing, Things } from "@earendil-works/pi-roam/v1/server";
import { caseServer, owner } from "@earendil-works/pi-roam/v1/testing";
import { ownerCalls } from "../../../test/owner-calls.node.ts";
import { SshAccess } from "../access.ts";
import { type SignInChoice, type SshAddress, SshHost, type SshHostId } from "../contract.ts";
import { fingerprintOf } from "../fingerprint.ts";
import { SshStore } from "../store.ts";

/** An SSH host, and what its Settings show of it: its trusted key's fingerprint, and Pi's public key where it has one. */
export type MadeHost = { readonly box: SshHostId; readonly fingerprint: string; readonly publicKey: string };

/** Makes the SSH host "Build box" at `address` in `workspace` as `person`, trusting `hostKey`, signed in to by `way`. */
export async function buildBox(
	{ person, workspace }: { readonly person: PersonId; readonly workspace: WorkspaceId },
	{
		address,
		hostKey,
		way,
	}: { readonly address: SshAddress; readonly hostKey: string; readonly way: "password" | "managed" },
): Promise<MadeHost> {
	return caseServer().host.root(async (ctx) => {
		const access = await ctx.get(SshAccess, {});
		const draft = { workspace, machine: "" as const };
		const key = way === "managed" ? await access.stageManagedKey({ person, draft }, ctx) : undefined;
		const signIn: SignInChoice =
			key === undefined
				? {
						kind: "password",
						handle: await access.stagePassword({ person, draft, use: "signIn", password: "before" }, ctx),
					}
				: { kind: "managed", handle: key.handle };
		const input = { address, hostKeys: [hostKey], signIn };
		const by = { kind: "person", person } as const;
		const made = await makeThing(
			await ctx.get(Things, {}),
			SshHost,
			{ workspace, name: "Build box", input, by },
			ctx,
		);
		return {
			box: made.thing,
			fingerprint: fingerprintOf(hostKey).fingerprint,
			publicKey: key?.publicKey.trim() ?? "",
		};
	}, context);
}

/**
 * Another editor, the machine's owner, saves `address` on host `box` of `workspace`, with `hostKeys` trusted anew (none:
 * those it has) and a password of their own where `password` says so (a new host, port or key takes one).
 */
export async function saveElsewhere(
	{ box, workspace }: { readonly box: SshHostId; readonly workspace: WorkspaceId },
	{
		address,
		hostKeys = [],
		password = false,
	}: { readonly address: SshAddress; readonly hostKeys?: readonly string[]; readonly password?: boolean },
): Promise<void> {
	const editor = await owner(caseServer(), context);
	const signIn = password
		? await caseServer().host.root(async (ctx) => {
				const access = await ctx.get(SshAccess, {});
				const draft = { workspace, machine: box };
				return {
					kind: "password" as const,
					handle: await access.stagePassword(
						{ person: editor.person, draft, use: "signIn", password: "theirs" },
						ctx,
					),
				};
			}, context)
		: undefined;
	await ownerCalls(SshHost.name, { workspace, thing: box }, "setAddress", {
		address,
		hostKeys: [...hostKeys],
		...(signIn === undefined ? {} : { signIn }),
	});
}

/** What host `box` has saved: its address, the keys it trusts and how it signs in. */
export async function stored(box: SshHostId) {
	const kept = await (await caseServer().host.get(SshStore, {}, context)).hosts.get(box, context);
	if (kept === undefined) throw new Error("the host's data is gone");
	return { address: kept.address, hostKeys: kept.hostKeys, signIn: kept.signIn.kind };
}

/**
 * The public key of Pi's key staged on the server for `person`'s make in `workspace`: the draft keeps the one staged
 * while it waits (one staged by this very call is no key a page showed).
 */
export async function stagedKey(person: PersonId, workspace: WorkspaceId): Promise<string> {
	const access = await caseServer().host.get(SshAccess, {}, context);
	const { publicKey } = await access.stageManagedKey({ person, draft: { workspace, machine: "" } }, context);
	return publicKey.trim();
}
