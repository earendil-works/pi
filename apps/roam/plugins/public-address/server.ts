// The public address on the server: its store, the seeded thing that shows and changes its host names, the HTTP
// admission, which follows them from the next request on, and the Pi's public address at the first of them
// (`PublicAddresses`), where invite links and copied addresses open unless a relay's ranks first.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { Http, PublicAddresses, thingServer } from "@earendil-works/pi-roam/v1/server";
import { PublicAddressKind } from "./contract.ts";
import { publicAddressPlugin } from "./plugin.ts";
import { PublicAddressStore, serveStore } from "./store.ts";

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, PublicAddressKind, {
		implement: ({ self }) => {
			const store = self.get(PublicAddressStore, {});
			return {
				hosts: () => store.hosts,
				// Built only for a holder who reads it: the router's allowed hosts but this thing's own.
				others: () =>
					self.derive([self.registry(Http), store.hosts], ([router, own]) =>
						[...router.hosts].filter((host) => !own.includes(host)).sort(),
					),
				change: (change, ctx) => store.change(change, ctx),
			};
		},
	});
	// A host-lifetime object (named for its first contribution): both contributions follow the stored names.
	contribute(host, publicAddressPlugin.id("admission"), (self) => {
		const store = self.get(PublicAddressStore, {});
		self.contribute(
			Http,
			self.derive([store.hosts], ([hosts]) => ({ hosts })),
		);
		// Https: the Pi answers a host name behind a proxy or tunnel, which serves it so (as a device link's).
		self.contribute(
			PublicAddresses,
			self.derive([store.hosts], ([[first]]) =>
				first === undefined ? null : { kind: "host", origin: `https://${first}` },
			),
		);
	});
});
