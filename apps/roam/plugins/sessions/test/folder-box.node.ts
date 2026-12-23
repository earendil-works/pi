// A box's refused connect, through the same keeper whose status the location page reads.

import assert from "node:assert/strict";
import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import { MachineConnections } from "@earendil-works/pi-roam/v1/server/environments";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { OfflineBox } from "../../../test/plugins/folder-box/contract.ts";

/** Makes a first reach of an offline box, so the machine picker lists it as unavailable already. */
export async function reachOffline(machine: MachineId) {
	const keep = (await caseServer().host.registry(MachineConnections, context)).value;
	await assert.rejects(keep.reach(machine, OfflineBox.name, context), /box offline/);
}
