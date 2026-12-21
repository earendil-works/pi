// The public address plugin's store (`pi.public-address.store`): the host names, one document of the store's own
// (one public address in Pi, so one value), and their change. Server only; it checks no caller (the things layer
// admits the thing's holders; the admission reads it as the server).

import { type FacetHost, invalid, method, obj, type PiRoamPrincipal } from "@earendil-works/pi-roam/v1";
import { HOSTS_MAX, Hosts, HostsChange } from "./contract.ts";
import { messages } from "./messages.ts";
import { hostOf } from "./own.ts";
import { publicAddressPlugin } from "./plugin.ts";

/** The stored host names: none until someone adds one. */
const Stored = publicAddressPlugin.document("hosts", {
	schema: obj({ hosts: Hosts }),
	version: 1,
	persist: true,
	// One small value: a checkpoint each time keeps it a single row.
	checkpointWhen: () => true,
	initial: () => ({ hosts: [] }),
});

/** The host names and their change: what the thing and the HTTP admission share. */
export const PublicAddressStore = publicAddressPlugin.local("store", {
	version: 1,
	params: {},
	members: {
		/** The host names, in the order added. */
		hosts: Hosts,
		/** Applies a change in the document's commit (removals first, then additions not there yet); answers the names. */
		change: method(HostsChange, Hosts),
	},
});

/** Serves `PublicAddressStore` on `host`. */
export function serveStore(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(PublicAddressStore, (_params, self) => {
		const stored = self.document(Stored);
		return {
			hosts: self.derive([stored], ([{ hosts }]) => hosts),
			change: async ({ add = [], remove = [] }, ctx) => {
				// A trust boundary: the schema's pattern lets a port past 65535 or https's own `:443` through, names no
				// browser sends in `Host`.
				const named = add.find((each) => hostOf(each) !== each);
				if (named !== undefined)
					throw invalid("args", `public-address: ${JSON.stringify(named)} is no host name as a browser sends it`, {
						message: messages.message("notHost"),
					});
				let hosts: string[] = [];
				await stored.change((draft) => {
					const kept = draft.hosts.filter((each) => !remove.includes(each));
					hosts = [...kept, ...new Set(add.filter((each) => !kept.includes(each)))];
					if (hosts.length > HOSTS_MAX)
						throw invalid("args", `public-address: at most ${HOSTS_MAX} host names`, {
							message: messages.message("tooMany"),
						});
					draft.hosts = hosts;
				}, ctx);
				return hosts;
			},
		};
	});
}
