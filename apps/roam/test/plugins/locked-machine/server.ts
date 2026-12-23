// The locked machine's server facet (test code): the vault is always ready and can always forward, with no forward open;
// its one policy value, `closed`, stands as every policy asks it, so a lock is in force as soon as it is read.

import { bool, constant, contribute, defineFacet } from "@earendil-works/pi-roam/v1";
import type { MachineForwards } from "@earendil-works/pi-roam/v1/ports";
import { thingServer } from "@earendil-works/pi-roam/v1/server";
import { type ForwardCarrier, ForwardCarriers } from "@earendil-works/pi-roam/v1/server/ports";
import { Vault } from "./contract.ts";
import { lockedMachinePlugin } from "./plugin.ts";

export default defineFacet((host) => {
	thingServer(host, Vault, {
		implement: () => ({ status: constant("ready" as const) }),
		policy: {
			value: {
				fields: { closed: bool() },
				read: async () => ({ closed: true }),
				apply: async () => ({ closed: { kind: "written" } }),
			},
			lock: { withholds: ["use", "read"] },
		},
	});
	contribute(host, lockedMachinePlugin.id("carrier"), (self) => {
		self.contribute(ForwardCarriers, [CARRIER]);
	});
});

const NONE_OPEN: MachineForwards = { status: { kind: "ready" }, forwards: [] };

/** Nothing opens on the vault. */
const refused = async (): Promise<never> => {
	throw new Error("test: the vault opens no forward");
};

const CARRIER: ForwardCarrier = {
	kind: Vault.name,
	follow: async () => ({ value: NONE_OPEN, detach: () => {} }),
	read: async () => NONE_OPEN,
	open: refused,
	setPublic: refused,
	close: refused,
};
