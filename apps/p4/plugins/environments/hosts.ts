// The machine kinds' connectors served (`MachineHosts`, `contract.server.ts`): the registry keyed by kind, the first
// connector by plugin name keeping a kind (This device's is contributed in `server.ts`).

import type { FacetHost, KindName, P4Principal, TableItem } from "@earendil-works/p4/v1";
import { type MachineConnector, MachineHosts } from "./contract.server.ts";

/** Serves `MachineHosts` on `host`, the first by plugin name keeping a kind. */
export function serveHosts(host: FacetHost<P4Principal>): void {
	host.serve(MachineHosts, { compose: byKind });
}

/** The connectors by kind, the first by plugin name keeping one. */
function byKind(table: readonly TableItem<MachineConnector>[]): ReadonlyMap<KindName, MachineConnector> {
	const kinds = new Map<KindName, MachineConnector>();
	for (const { value } of table) if (!kinds.has(value.kind)) kinds.set(value.kind, value);
	return kinds;
}
