// The session's machine list on page stand-ins (test code): `Machines` served from rows a case sets, so the Terminals
// pane and its commands know the person's access to each machine (Use opens, types and kills; Read only watches).

import { allow, constant, ordered, type Static } from "@earendil-works/pi-roam/v1";
import { type MachineAccess, type MachineId, MachineRow, Machines } from "@earendil-works/pi-roam/v1/environments";
import { type StandIn, type StandInList, standInRows } from "@earendil-works/pi-roam/v1/testing/page";

/** A machine of the list, named `name`, ready, the person's access to it `access`. */
export function machineRow(machine: MachineId, name: string, access: MachineAccess): Static<typeof MachineRow> {
	return { machine, name, sortName: name, access, agentsWork: true, status: "ready" };
}

/** `Machines`, served for every workspace from `rows` (which a case sets), and the rows' own list. */
export function machinesStandIn(rows: readonly Static<typeof MachineRow>[]): {
	readonly standIn: StandIn;
	readonly rows: StandInList<typeof MachineRow>;
} {
	const list = standInRows(
		"machines",
		ordered(MachineRow, { key: ["machine"], order: ["sortName", "machine"] }),
		rows,
	);
	return {
		rows: list,
		standIn: {
			serve: (host) => {
				list.serve(host);
				host.serve(
					Machines,
					(_params, _principal, _admitted, self) => ({ machines: list.list(self, "machines").value }),
					{ admit: () => constant(allow({})) },
				);
			},
		},
	};
}
