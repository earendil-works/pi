// The Radius thing on the server (`thingServer`): the Pi's sign-in to Radius as Manage shows it, over the sign-in
// (`account-sign-in.ts`), the owner's machines at Radius with where each is in Pi, over the sync (`sync.ts`), enrolling
// one at Radius (`radius-api.ts`, the sync woken to list it at once), the switches keeping Radius's models and MCP
// server in Pi, and the remote access switch with how it stands, over the registration (`remote.ts`). Signing in,
// signing out, turning any switch on or off, enrolling a machine and adding one to Pi are an owner's (the sign-in is
// the owner's); anyone else with Manage sees it all.

import { type Ctx, type FacetHost, forbidden, type MessageData, type P4Principal } from "@earendil-works/p4/v1";
import { thingServer } from "@earendil-works/p4/v1/server";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { RadiusAccount } from "./contract.ts";
import { McpSync } from "./mcp-sync.ts";
import { messages } from "./messages.ts";
import { ownerOnly } from "./owner.ts";
import { ProviderSync } from "./provider-sync.ts";
import { RadiusApi } from "./radius-api.ts";
import { RadiusRemote } from "./remote.ts";
import { RadiusSync } from "./sync.ts";

/** What refusing anyone but an owner says: for the sign-in, the machines in Pi, the tools and remote access. */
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
			const signIn = self.get(RadiusAccountSignIn, {});
			const sync = self.get(RadiusSync, {});
			const api = self.get(RadiusApi, {});
			const provider = self.get(ProviderSync, {});
			const mcp = self.get(McpSync, {});
			const remote = self.get(RadiusRemote, {});
			const person = caller.kind === "person" ? caller.person : undefined;
			/** The caller, an owner, or a refusal saying `message`. */
			const owner = async (message: MessageData, ctx: Ctx<P4Principal>) => {
				if (person === undefined) throw forbidden("radius: only an owner may", { message });
				await ownerOnly(person, message, ctx);
				return person;
			};
			return {
				account: () => signIn.account,
				sync: () => sync.on,
				listing: () => sync.listing,
				// Read whole: the owner's machines at Radius are few, and every one is shown.
				machines: () => self.list("machines", sync.rows).value,
				models: () => provider.on,
				tools: () => mcp.on,
				remote: () => remote.on,
				remoteStatus: () => remote.status,
				signIn: async ({ attempt }, ctx) =>
					signIn.signIn({ person: await owner(SIGN_IN_OWNER_ONLY, ctx), attempt }, ctx),
				signOut: async (_args, ctx) => {
					await owner(SIGN_IN_OWNER_ONLY, ctx);
					return signIn.signOut({}, ctx);
				},
				setSync: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					return sync.setOn(args, ctx);
				},
				addMachine: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					return sync.add(args, ctx);
				},
				enroll: async (args, ctx) => {
					await owner(MACHINES_OWNER_ONLY, ctx);
					const enrollment = await api.enroll(args, ctx);
					await sync.wake({}, ctx);
					return enrollment;
				},
				setModels: async (args, ctx) => {
					await owner(MODELS_OWNER_ONLY, ctx);
					return provider.setOn(args, ctx);
				},
				setTools: async (args, ctx) => {
					await owner(TOOLS_OWNER_ONLY, ctx);
					return mcp.setOn(args, ctx);
				},
				setRemote: async (args, ctx) => {
					await owner(REMOTE_OWNER_ONLY, ctx);
					return remote.setOn(args, ctx);
				},
			};
		},
	});
}
