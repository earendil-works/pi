// The model provider linked to Global Radius. Its key restores model choices when the owner turns it back on;
// neither turning it off nor deleting it by hand touches a credential or a standalone Radius provider.

import { bool, contribute, type FacetHost, method, obj, type P4Principal } from "@earendil-works/p4/v1";
import { ProviderId } from "@earendil-works/p4/v1/providers";
import { makeThing, Things } from "@earendil-works/p4/v1/server";
import { RadiusProviderAccess, type RadiusProviderAccessValue } from "@earendil-works/p4/v1/server/providers";
import { RadiusAccountSignIn } from "./account-sign-in.ts";
import { FIRST_KEPT, Kept, keepOne } from "./kept-thing.ts";
import { messages } from "./messages.ts";
import { RadiusLogin } from "./own.ts";
import { radiusPlugin } from "./plugin.ts";
import { radiusError } from "./problems.ts";

/** The switch and the linked provider's deletion notification. */
export const ProviderSync = radiusPlugin.local("provider-sync", {
	version: 3,
	params: {},
	members: {
		on: bool(),
		setOn: method(obj({ on: bool() })),
		gone: method(obj({ thing: ProviderId })),
	},
});

const Linked = radiusPlugin.document("linked-provider", {
	schema: Kept,
	version: 1,
	initial: FIRST_KEPT,
	persist: true,
	checkpointWhen: () => true,
});

/** Qualified because the provider kind is shared with other makers. */
export const MODELS_KEY = radiusPlugin.id("models");

/** Keeps one linked provider in Global while the switch is on. */
export function serveProviderSync(host: FacetHost<P4Principal>): void {
	host.serve(ProviderSync, (_params, self) => {
		const things = self.get(Things, {});
		const keeping = keepOne(self, self.document(Linked), "model provider", async (ctx) => {
			const workspace = await things.pi({}, ctx);
			const by = { kind: "plugin", plugin: radiusPlugin.name } as const;
			return (
				await makeThing(
					things,
					RadiusLogin,
					{
						workspace,
						by,
						key: MODELS_KEY,
						name: "Radius models",
						input: { source: "radius" },
					},
					ctx,
				)
			).thing;
		});
		return {
			on: keeping.on,
			setOn: ({ on }, ctx) => keeping.setOn(on, ctx),
			gone: ({ thing }, ctx) => keeping.gone(thing, ctx),
		};
	});
	contribute(host, radiusPlugin.id("provider-source"), (self) => {
		const sync = self.get(ProviderSync, {});
		const login = self.get(RadiusAccountSignIn, {});
		const source = self.writable<RadiusProviderAccessValue>({
			maker: radiusPlugin.name,
			status: "signInAgain",
			authorize: async (context) => {
				const access = login.access.value;
				if (access === null) throw radiusError(messages.message("notSignedIn"), "");
				const apiKey = await login.token({ signIn: access.signIn }, context);
				return { auth: { apiKey }, source: "OAuth" };
			},
			gone: async (thing, ctx) => {
				await sync.gone({ thing }, ctx);
			},
		});
		const follow = () => {
			const status = login.account.value.status === "signedIn" ? "signedIn" : "signInAgain";
			if (status !== source.value.status) source.set({ ...source.value, status });
		};
		self.open(
			async () => follow(),
			() => {},
		);
		self.on(login.account, follow);
		self.contribute(RadiusProviderAccess, source);
	});
}
