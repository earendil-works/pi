// The Radius thing on the server (`thingServer`): the Pi's one Radius sign-in as Manage shows it, over the sign-in
// object (`sign-in.ts`), the owner's machines at Radius with where each is in Pi, over the sync (`sync.ts`), the
// switches keeping a Radius model provider and Radius's MCP server in Pi, over the provider sync (`provider-sync.ts`)
// and the MCP sync (`mcp-sync.ts`), and the switch registering this Pi with Radius with how its link stands, over the
// registration (`remote.ts`). Signing in, cancelling, signing out, turning any switch on or off and adding a
// machine to Pi are an owner's (the sign-in is the owner's); anyone else with Manage sees it all without a device code under way, which they could
// approve with their own Radius account.

import { type Ctx, type FacetHost, forbidden, type MessageData, type P4Principal } from "@earendil-works/p4/v1";
import { callerKey, OwnerAccess, thingServer } from "@earendil-works/p4/v1/server";
import { type AccountState, RadiusAccount } from "./contract.ts";
import { McpSync } from "./mcp-sync.ts";
import { messages } from "./messages.ts";
import { ownerOnly } from "./owner.ts";
import { ProviderSync } from "./provider-sync.ts";
import { RadiusRemote } from "./remote.ts";
import { RadiusSignIn } from "./sign-in.ts";
import { RadiusSync } from "./sync.ts";

/** What refusing anyone but an owner says: for the sign-in, the machines in Pi, the model provider and the tools. */
const SIGN_IN_OWNER_ONLY = messages.message("ownerOnly");
const MACHINES_OWNER_ONLY = messages.message("ownerOnlyMachines");
const MODELS_OWNER_ONLY = messages.message("ownerOnlyModels");
const TOOLS_OWNER_ONLY = messages.message("ownerOnlyTools");
const REMOTE_OWNER_ONLY = messages.message("ownerOnlyRemote");

/** Serves the Radius thing on `host`. */
export function serveAccount(host: FacetHost<P4Principal>): void {
	thingServer(host, RadiusAccount, {
		// Manage gives every member: built only for a caller holding it, a person (Manage is for people).
		implement: ({ caller, self }) => {
			const signIn = self.get(RadiusSignIn, {});
			const sync = self.get(RadiusSync, {});
			const provider = self.get(ProviderSync, {});
			const mcp = self.get(McpSync, {});
			const remote = self.get(RadiusRemote, {});
			const person = caller.kind === "person" ? caller.person : undefined;
			const owner = self.get(OwnerAccess, {
				// A caller key reads the person's id alone (the name is no part of it).
				callerKey: callerKey(person === undefined ? { kind: "server" } : { kind: "person", person, name: "" }),
			});
			/** Refuses the caller unless they are an owner, saying `message`. */
			const owners = async (message: MessageData, ctx: Ctx<P4Principal>) => {
				if (person === undefined) throw forbidden("radius: only an owner may", { message });
				await ownerOnly(person, message, ctx);
			};
			return {
				account: () =>
					self.derive([signIn.account, owner.owner], ([account, isOwner]) => shownTo(account, isOwner)),
				sync: () => sync.on,
				machines: () => sync.machines,
				models: () => provider.on,
				tools: () => mcp.on,
				remote: () => remote.on,
				link: () => remote.link,
				signIn: async (_args, ctx) => {
					await owners(SIGN_IN_OWNER_ONLY, ctx);
					return signIn.start({}, ctx);
				},
				cancel: async (_args, ctx) => {
					await owners(SIGN_IN_OWNER_ONLY, ctx);
					return signIn.cancel({}, ctx);
				},
				signOut: async (_args, ctx) => {
					await owners(SIGN_IN_OWNER_ONLY, ctx);
					return signIn.signOut({}, ctx);
				},
				setSync: async (args, ctx) => {
					await owners(MACHINES_OWNER_ONLY, ctx);
					return sync.setOn(args, ctx);
				},
				addMachine: async (args, ctx) => {
					await owners(MACHINES_OWNER_ONLY, ctx);
					return sync.add(args, ctx);
				},
				setModels: async (args, ctx) => {
					await owners(MODELS_OWNER_ONLY, ctx);
					return provider.setOn(args, ctx);
				},
				setTools: async (args, ctx) => {
					await owners(TOOLS_OWNER_ONLY, ctx);
					return mcp.setOn(args, ctx);
				},
				setRemote: async (args, ctx) => {
					await owners(REMOTE_OWNER_ONLY, ctx);
					return remote.setOn(args, ctx);
				},
			};
		},
	});
}

/** `account` as a caller sees it: an owner whole, anyone else without the device code under way. */
function shownTo(account: AccountState, owner: boolean): AccountState {
	if (owner || account.status !== "signingIn") return account;
	return { status: "signingIn", code: null, uri: null, expiresAt: account.expiresAt };
}
