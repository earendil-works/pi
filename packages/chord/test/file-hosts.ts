// The hosts the running test file set up, for file-hosts-setup.ts. Evaluated once per worker: its wrapping of the
// host's methods stays for the worker's life, and the setup file empties the list at each file's end.

import { ChordHost } from "../src/host/host.ts";

/**
 * Every host that loaded, routed or linked since the last file ended, weakly: GC tests expect hosts to go, and a host
 * whose heartbeat or route still runs is held by it anyway.
 */
export const fileHosts: WeakRef<ChordHost>[] = [];

// The methods a host that can outlive its file goes through: `load` (nearly every host), `route` (its resolves make
// hosts and links later), and the three that add a link (its heartbeat).
for (const method of ["load", "route", "accept", "connect", "routeLink"] as const) {
	// One wrapper for methods of any signature: it only records the host before the call.
	const prototype = ChordHost.prototype as unknown as Record<string, (...args: unknown[]) => unknown>;
	const original = prototype[method]!;
	prototype[method] = function (this: ChordHost, ...args: unknown[]) {
		fileHosts.push(new WeakRef(this));
		return original.apply(this, args);
	};
}
