// The Radius model provider on the server: Radius's models through the Pi's Radius sign-in. Its `info` names the
// models pi-ai ships for Radius (`models.ts`) and says "sign in again" while the Pi isn't signed in or Radius refused
// its sign-in; `authorize` answers one request's auth with a fresh access token of the sign-in (the refresh token stays
// in the vault), aimed at the signed-in gateway; signing in again is the Pi's sign-in's, never the provider's. An owner
// makes one (its requests bill the owner's organization), or the plugin does in the owner's name (`provider-sync.ts`):
// its hooks tell that sync which thing it made and when one is deleted. Where its models are defined:
// `radiusModelDefinitions`.

import { type FacetHost, invalid, type JsonValue, type P4Principal } from "@earendil-works/p4/v1";
import { type ModelDefinitionSource, thingServer } from "@earendil-works/p4/v1/server";
import { RADIUS_PROVIDER, RadiusModelProvider } from "./contract.ts";
import { messages } from "./messages.ts";
import { RadiusModels } from "./models.ts";
import { DEFAULT_GATEWAY } from "./oauth.ts";
import { ownerOnly } from "./owner.ts";
import { radiusError } from "./problems.ts";
import { ProviderSync } from "./provider-sync.ts";
import { RadiusSignIn } from "./sign-in.ts";

/** Serves the Radius model provider on `host`. */
export function serveModelProvider(host: FacetHost<P4Principal>): void {
	thingServer(host, RadiusModelProvider, {
		implement: ({ self: object }) => {
			const signIn = object.get(RadiusSignIn, {});
			const models = object.get(RadiusModels, {});
			return {
				info: object.derive([signIn.access, models.infos], ([access, infos]) => ({
					providerType: RADIUS_PROVIDER,
					// Beside the built-in Radius provider (its own sign-in) in a picker: told apart by name.
					providerName: "Radius (this Pi)",
					method: "oauth" as const,
					status: access === null ? ("signInAgain" as const) : ("signedIn" as const),
					models: infos,
				})),
				authorize: async (_args, ctx) => {
					const access = signIn.access.value;
					if (access === null) {
						const refused = signIn.account.value.status === "signInAgain";
						throw radiusError(messages.message(refused ? "signInRefused" : "notSignedIn"), "");
					}
					const apiKey = await signIn.token({ signIn: access.signIn }, ctx);
					// pi-ai's Radius models name Radius's own gateway: another one serves the same API at its `/v1`.
					return {
						auth: access.gateway === DEFAULT_GATEWAY ? { apiKey } : { apiKey, baseUrl: `${access.gateway}/v1` },
					};
				},
				signInAgain: async () => {
					throw invalid("args", "radius: the model provider signs in with the Pi's Radius sign-in", {
						message: messages.message("noSignInAgain"),
					});
				},
			};
		},
		making: async ({ thing, by }, ctx) => {
			if (by.kind === "person") await ownerOnly(by.person, messages.message("ownerOnlyProvider"), ctx);
			await (await ctx.get(ProviderSync, {})).made({ thing }, ctx);
		},
		deleted: async (thing, ctx) => {
			await (await ctx.get(ProviderSync, {})).gone({ thing }, ctx);
		},
	});
}

/** Where the Radius model provider's models are defined (`ModelDefinitions`): the shipped ones, whatever the thing. */
export const radiusModelDefinitions: ModelDefinitionSource = {
	kind: RadiusModelProvider.name,
	definition: async (_provider, model, ctx) => {
		const found = await (await ctx.get(RadiusModels, {})).definition({ model }, ctx);
		// The definitions are plain JSON (`plain` made them so; `unknown` in the schema).
		return found === null ? undefined : (found as JsonValue);
	},
};
