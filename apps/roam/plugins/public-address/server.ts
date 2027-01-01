// The public address on the server: its store, the seeded thing that shows and changes its host names, the HTTP
// admission, which follows them from the next request on, and the Pi's public address at the first of them
// (`PublicAddresses`), where invite links and copied addresses open unless a relay's ranks first.

import { contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import { manageValue } from "@earendil-works/pi-roam/v1/harness";
import { Http, PublicAddresses, thingServer } from "@earendil-works/pi-roam/v1/server";
import { serveManage } from "@earendil-works/pi-roam/v1/server/harness";
import { PublicAddressKind } from "./contract.ts";
import { publicAddressPlugin } from "./plugin.ts";
import { PublicAddressStore, serveStore } from "./store.ts";

/** Whether agents in Pi can change the public address, a value per thing. */
const AddressManage = publicAddressPlugin.thingValue(PublicAddressKind, "manage", manageValue);

export default defineFacet((host) => {
	serveStore(host);
	thingServer(host, PublicAddressKind, {
		values: [AddressManage],
		// Version 2 only added the switch whether agents here can change it: nothing to map.
		accepts: { 1: {} },
		implement: ({ thing, self }) => {
			const store = self.get(PublicAddressStore, {});
			return {
				hosts: () => store.hosts,
				// Built only for a holder who reads it: the router's allowed hosts but this thing's own.
				others: () =>
					self.derive([self.registry(Http), store.hosts], ([router, own]) =>
						[...router.hosts].filter((host) => !own.includes(host)).sort(),
					),
				change: (change, ctx) => store.change(change, ctx),
				...serveManage(AddressManage.at(self, thing)),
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
