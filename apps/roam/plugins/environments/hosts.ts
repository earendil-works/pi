// The machine kinds' connectors served (`MachineHosts`): the registry keyed by kind.
// The first connector by plugin name keeps a kind.

import type { FacetHost, KindName, PiRoamPrincipal, TableItem } from "@earendil-works/pi-roam/v1";
import { type MachineConnector, MachineHosts } from "./contract.server.ts";

/** Serves `MachineHosts` on `host`, the first by plugin name keeping a kind. */
export function serveHosts(host: FacetHost<PiRoamPrincipal>): void {
	host.serve(MachineHosts, { compose: byKind });
}

/** The connectors by kind, the first by plugin name keeping one. */
function byKind(table: readonly TableItem<MachineConnector>[]): ReadonlyMap<KindName, MachineConnector> {
	const kinds = new Map<KindName, MachineConnector>();
	for (const { value } of table) if (!kinds.has(value.kind)) kinds.set(value.kind, value);
	return kinds;
}
