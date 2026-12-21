// This device's connector (`thisDeviceConnector`) against `MachineConnector`'s contract test kit
// (`machineConnectorCases`, `/v1/testing`): what every machine kind's connector keeps, on Node and, where pi-env's
// daemon is built, wholly through it.

import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { FolderPath } from "@earendil-works/pi-roam/v1";
import { piEnvDaemons } from "@earendil-works/pi-roam/v1/server";
import { ids, machineConnectorCases } from "@earendil-works/pi-roam/v1/testing";
import { MachineV1 } from "../contract.ts";
import type { LocalMode } from "../local-mode.ts";
import { thisDeviceConnector } from "../this-device.ts";

const daemon = piEnvDaemons().local;
const modes: readonly (readonly [string, LocalMode])[] = [
	["This device on Node", { kind: "node" }],
	...(daemon === undefined ? [] : [["This device through pi-env", { kind: "pi-env", daemon }] as const]),
];

for (const [name, mode] of modes) {
	machineConnectorCases(name, async (t) => {
		// Its home, data and state directories: folders of the case's own.
		const dir = await mkdtemp(join(tmpdir(), "pi-roam-this-device-"));
		t.after(() => rm(dir, { recursive: true, force: true }));
		return {
			connector: thisDeviceConnector(mode, () => ({
				dataDir: join(dir, "data"),
				stateDir: join(dir, "state"),
				home: dir as FolderPath,
			})),
			machine: ids.thing("this-device", MachineV1),
		};
	});
}
