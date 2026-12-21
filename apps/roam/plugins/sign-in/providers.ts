// The sign-in providers' registry (`SignInProviders`) and their routes, served under `/_pi-roam/sign-in/<name>/` (and
// under the old `/_p4/sign-in/<name>/`, `OLD_SIGN_IN_PREFIX`), with the relays' sign-in routes (`RelayedIdentities`,
// `relayed.ts`) first. The routes are public (whoever signs in is no one yet) and read from the registries at each
// request, so a provider's routes come and go with it. A removed provider's sign-ins stay until revoked.

import { contribute, type FacetHost, keyedEntries, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { Http, type HttpRoute } from "@earendil-works/pi-roam/v1/server";
import { RelayedIdentities, SIGN_IN_PREFIX, SignInProviders } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";
import { RELAYED_PAGE_CSP, relayedRoute } from "./relayed.ts";

/** The methods a provider's routes may answer. */
const METHODS = ["GET", "POST"] as const;

/**
 * The providers' routes' old prefix, the only base routes still served under `/_p4/`: a relay's shell may still open a
 * sign-in there, and desktop apps released before the rename ask a relayed Pi there. It goes once neither does
 * (`docs/install.md`, "Open").
 */
const OLD_SIGN_IN_PREFIX = "/_p4/sign-in/";

/** Serves `SignInProviders` on `host`, and its providers' routes. */
export function serveProviders(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(SignInProviders, {
		compose: (table, { report }) => {
			const byName = keyedEntries(table, (provider) => ({ [provider.name]: provider }), report);
			return new Map([...byName].map(([name, { value }]) => [name, value] as const));
		},
	});
	contribute(host, signInPlugin.id("routes"), (self) => {
		const providers = self.registry(SignInProviders);
		const relays = self.registry(RelayedIdentities);
		// One route per method under each prefix, dispatched at each request to the relay or provider registered now: a
		// provider's routes come and go with it, and a name none contributes gets 404. A relay's page posts back under
		// the prefix it was asked at (`prefix`).
		const dispatch =
			(method: string, prefix: string): HttpRoute =>
			(request, ctx) => {
				const { name, key } = routeKey(method, request.params["*"]);
				const at = `${prefix}${name}/`;
				const route = relayedRoute(relays.value, name, key, at) ?? providers.value.get(name)?.routes[key];
				return route === undefined ? Promise.resolve({ kind: "error", status: 404 }) : route(request, ctx);
			};
		self.contribute(Http, {
			// The relays' sign-in page's inline stylesheet, by its hash.
			csp: RELAYED_PAGE_CSP,
			routes: Object.fromEntries(
				[SIGN_IN_PREFIX, OLD_SIGN_IN_PREFIX].flatMap((prefix) =>
					METHODS.map((method) => [
						`${method} ${prefix}*`,
						{ public: true as const, handler: dispatch(method, prefix) },
					]),
				),
			),
		});
	});
}

/** The name and the route key (`GET /path`) of the path `rest` after a prefix, `<name>/<path>`, for `method`. */
function routeKey(method: string, rest = ""): { readonly name: string; readonly key: string } {
	const slash = rest.indexOf("/");
	const name = slash === -1 ? rest : rest.slice(0, slash);
	return { name, key: `${method} /${slash === -1 ? "" : rest.slice(slash + 1)}` };
}
