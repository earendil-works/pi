// The relay's address on the server: `PublicAddresses`' contribution while it is on. Whether it is on is stored, so a
// test server a case left it on serves no other case.

import { bool, defineFacet, method, nul, obj, opt, str } from "@earendil-works/pi-roam/v1";
import { PublicAddresses } from "@earendil-works/pi-roam/v1/server";
import { RELAY_BASE, RelayAddress } from "./contract.ts";
import { relayAddressPlugin } from "./plugin.ts";

/** Whether the relay reaches this Pi, and where. */
const Stored = relayAddressPlugin.document("stored", {
	version: 1,
	schema: obj({ on: bool(), base: str() }),
	initial: () => ({ on: false, base: RELAY_BASE }),
	persist: true,
	checkpointWhen: () => true,
});

/** The relay: what names the address, one for every page. */
const Relay = relayAddressPlugin.local("relay", {
	version: 1,
	params: {},
	members: { turn: method(obj({ on: bool(), base: opt(str()) }), nul()) },
});

export default defineFacet((host) => {
	host.serve(Relay, (_params, self) => {
		const stored = self.document(Stored);
		self.contribute(
			PublicAddresses,
			self.derive([stored], ([{ on, base }]) => (on ? { kind: "relay", base, joinUrl: `${base}/join` } : null)),
		);
		return {
			turn: async ({ on, base = RELAY_BASE }, ctx) => {
				await stored.change((draft) => {
					draft.on = on;
					draft.base = base;
				}, ctx);
				return null;
			},
		};
	});
	host.serve(RelayAddress, (_params, _principal, self) => {
		const relay = self.get(Relay, {});
		return { turn: (args, ctx) => relay.turn(args, ctx) };
	});
});
