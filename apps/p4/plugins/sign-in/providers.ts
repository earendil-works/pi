// The sign-in providers (`SignInProviders`): one value per provider (its name, title and routes), composed
// by name (a second of one name is reported, the first by plugin name kept), and their routes served under
// `/_p4/sign-in/<name>/`, public (whoever signs in is no one yet), read from the registry at each request: a provider's
// routes come and go with it; a name no provider contributes gets 404. A removed provider's sign-ins stay until
// revoked. A provider's routes are `GET` and `POST` ones.

import { contribute, type FacetHost, keyedEntries, type P4Principal } from "@earendil-works/p4/v1";
import { Http, type HttpRoute } from "@earendil-works/p4/v1/server";
import { SIGN_IN_PREFIX, SignInProviders } from "./contract.server.ts";
import { signInPlugin } from "./plugin.ts";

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
		// One route per method under the prefix, dispatched at each request to the provider registered now: a
		// provider's routes come and go with it, and a name no provider contributes gets 404.
		const dispatch =
			(method: string): HttpRoute =>
			(request, ctx) => {
				const rest = request.params["*"] ?? "";
				const slash = rest.indexOf("/");
				const name = slash === -1 ? rest : rest.slice(0, slash);
				const route = providers.value.get(name)?.routes[`${method} /${slash === -1 ? "" : rest.slice(slash + 1)}`];
				return route === undefined ? Promise.resolve({ kind: "error", status: 404 }) : route(request, ctx);
			};
		self.contribute(Http, {
			routes: Object.fromEntries(
				METHODS.map((method) => [
					`${method} ${SIGN_IN_PREFIX}*`,
					{ public: true as const, handler: dispatch(method) },
				]),
			),
		});
	});
}
