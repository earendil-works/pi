// The sign-in providers' registry (`SignInProviders`) and their routes, served under `/_p4/sign-in/<name>/`, with the
// relays' sign-in routes (`RelayedIdentities`, `relayed.ts`) first. The routes are public (whoever signs in is no one
// yet) and read from the registries at each request, so a provider's routes come and go with it. A removed provider's
// sign-ins stay until revoked.

import { contribute, type FacetHost, keyedEntries, type P4Principal } from "@earendil-works/p4/v1";
import { Http, type HttpRoute } from "@earendil-works/p4/v1/server";
import { RelayedIdentities, SIGN_IN_PREFIX, SignInProviders } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";
import { RELAYED_PAGE_CSP, relayedRoute } from "./relayed.ts";

/** The methods a provider's routes may answer. */
const METHODS = ["GET", "POST"] as const;

/** Serves `SignInProviders` on `host`, and its providers' routes. */
export function serveProviders(host: FacetHost<P4Principal>): void {
	host.serve(SignInProviders, {
		compose: (table, { report }) => {
			const byName = keyedEntries(table, (provider) => ({ [provider.name]: provider }), report);
			return new Map([...byName].map(([name, { value }]) => [name, value] as const));
		},
	});
	contribute(host, signInPlugin.id("routes"), (self) => {
		const providers = self.registry(SignInProviders);
		const relays = self.registry(RelayedIdentities);
		// One route per method under the prefix, dispatched at each request to the relay or provider registered now: a
		// provider's routes come and go with it, and a name none contributes gets 404.
		const dispatch =
			(method: string): HttpRoute =>
			(request, ctx) => {
				const rest = request.params["*"] ?? "";
				const slash = rest.indexOf("/");
				const name = slash === -1 ? rest : rest.slice(0, slash);
				const key = `${method} /${slash === -1 ? "" : rest.slice(slash + 1)}`;
				const route = relayedRoute(relays.value, name, key) ?? providers.value.get(name)?.routes[key];
				return route === undefined ? Promise.resolve({ kind: "error", status: 404 }) : route(request, ctx);
			};
		self.contribute(Http, {
			// The relays' sign-in page's inline stylesheet, by its hash.
			csp: RELAYED_PAGE_CSP,
			routes: Object.fromEntries(
				METHODS.map((method) => [
					`${method} ${SIGN_IN_PREFIX}*`,
					{ public: true as const, handler: dispatch(method) },
				]),
			),
		});
	});
}
