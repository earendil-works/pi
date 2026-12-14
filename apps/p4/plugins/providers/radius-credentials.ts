// The Pi's own Radius credential and the provider linked to it. The credential store never reads the access
// registry: the Radius plugin itself needs the credential to contribute its verified access.

import { type FacetHost, forbidden, invalid, type P4Principal } from "@earendil-works/p4/v1";
import { RadiusCredentials, RadiusProviderAccess } from "./contract.server.ts";
import { messages } from "./messages.ts";
import { ModelProviderStore, RadiusLinks } from "./own.server.ts";

/** Serves the Radius plugin's credential and the linked provider's access and lifecycle. */
export function serveRadiusCredentials(host: FacetHost<P4Principal>): void {
	host.serve(
		RadiusCredentials,
		(_params, self) => {
			const store = self.get(ModelProviderStore, {});
			const row = self.liveQuery(store.rows.radius, {}, { first: 1 });
			return {
				current: self.derive([row], ([{ rows }]) => {
					const selected = rows[0];
					return selected?.signIn === undefined ? null : { signIn: selected.signIn, status: selected.status };
				}),
				signIn: (args, ctx) => store.signIn(args, ctx),
				signOut: (args, ctx) => store.signOut(args, ctx),
				authorize: async ({ signIn }, ctx) => {
					const selected = row.value.rows[0];
					if (selected?.signIn !== signIn)
						throw invalid("args", "providers: this Radius sign-in is no longer current");
					return store.authorize({ provider: selected.provider, signIn }, ctx);
				},
				credential: ({ signIn }, ctx) => store.radiusCredential({ signIn }, ctx),
			};
		},
		{ untraced: true },
	);
	host.serve(RadiusProviderAccess, {
		compose: ([first, ...others], { report }) => {
			for (const other of others)
				report({
					message: "a second Radius provider access is contributed",
					plugins: [first!.plugin, other.plugin],
				});
			return first?.value;
		},
	});
	host.serve(RadiusLinks, (_params, self) => {
		const store = self.get(ModelProviderStore, {});
		const access = self.registry(RadiusProviderAccess);
		return {
			link: async ({ provider, by }, ctx) => {
				if (by !== access.value?.maker) {
					throw forbidden("providers: only the Radius plugin may link a provider", {
						message: messages.message("linkedRadius"),
					});
				}
				return store.link({ provider }, ctx);
			},
			deleted: async ({ provider }, ctx) => {
				const [row] = (await store.rows.one.page({ provider }, 1, ctx)).items;
				// Tell the source first: on failure the deletion retries with its link still in place.
				if (row?.source.kind === "radius") await access.value?.gone(provider, ctx);
				return store.remove({ provider }, ctx);
			},
		};
	});
}
