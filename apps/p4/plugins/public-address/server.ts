// The public address on the server: its store, the seeded thing that shows and changes its host names, and the HTTP
// admission, which follows them from the next request on.

import { contribute, defineFacet } from "@earendil-works/p4/v1";
import { Http, thingServer } from "@earendil-works/p4/v1/server";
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
	// A host-lifetime object: its contribution follows the stored names.
	contribute(host, publicAddressPlugin.id("admission"), (self) => {
		const store = self.get(PublicAddressStore, {});
		self.contribute(
			Http,
			self.derive([store.hosts], ([hosts]) => ({ hosts })),
		);
	});
});
