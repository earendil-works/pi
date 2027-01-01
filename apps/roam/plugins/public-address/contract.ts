// The public address kind (`pi.public-address.address`, data only: every facet imports it): the host names this Pi
// answers on besides localhost. Pi's HTTP server refuses a request whose `Host` is neither a loopback name nor a host
// name contributed to `Http` (a guard against DNS rebinding); a Pi behind a reverse proxy or tunnel gets the proxy's
// name (`Host: p4.example.com`) and needs it here. The plugin seeds one in Pi. Read for everyone at Viewer; changing
// the names is Admin's (people and agents): a name added exposes the Pi there.

import { admin, arr, editor, type IdOf, method, obj, opt, str, viewer } from "@earendil-works/pi-roam/v1";
import { MANAGED } from "@earendil-works/pi-roam/v1/harness";
import { messages } from "./messages.ts";
import { publicAddressPlugin } from "./plugin.ts";

// The plugin's message catalog, for translations (`translations`).
export { messages } from "./messages.ts";

/** At most this many host names. */
export const HOSTS_MAX = 32;

/**
 * A host name as a request's `Host` header names it, lowercase, with an optional port: `p4.example.com`,
 * `pi.local:8443`.
 */
export const Host = str({
	min: 1,
	max: 260,
	pattern: "^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)*(:[0-9]{1,5})?$",
});

/** Host names, in the order added. */
export const Hosts = arr(Host, { max: HOSTS_MAX });

/** A change of the host names: those in `add` added at the end, those in `remove` taken out, the others kept. */
export const HostsChange = obj({ add: opt(Hosts), remove: opt(Hosts) });

/**
 * The public address: its host names (`hosts`), the host names other plugins allow (`others`: what the HTTP server
 * admits beside them, sorted), and the change of its own.
 * Version 1: plugins written for 1.12.0 get it as `PublicAddressKind` (`moved.json`).
 */
export const PublicAddressKindV1 = publicAddressPlugin.thing("address", {
	version: 1,
	placeAtLeast: { people: editor, agents: admin },
	seed: { name: "Public address", input: {} },
	input: obj({}),
	state: { hosts: Hosts, others: arr(str()) },
	methods: {
		/** Applies `add` and `remove` in one commit (removals first); answers the host names then. */
		change: method(HostsChange, Hosts),
	},
	ticks: {
		read: { label: messages.message("tickRead"), gives: ["hosts", "others"], atLeast: viewer },
		// No rung: Admin's, for people and agents alike.
		edit: { label: messages.message("tickEdit"), gives: ["read", "change"] },
	},
});

/** The public address (`PublicAddressKindV1`), version 2: with the switch whether agents in its place can change it (`MANAGED`). */
export const PublicAddressKind = PublicAddressKindV1.evolve((e) =>
	e
		.addMembers(MANAGED)
		.changeTick("read", { gives: ["hosts", "others", "disabled"] })
		.changeTick("edit", { gives: ["read", "change", "switchTool"] }),
);

/** A public address's id. */
export type PublicAddressId = IdOf<typeof PublicAddressKind>;

/** A public address's id as a schema (see `PublicAddressKind`). */
export const PublicAddressId = str<PublicAddressId>();
