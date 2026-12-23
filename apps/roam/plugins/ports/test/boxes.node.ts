// The test carrier's side of the port forwards' component tests (`test/plugins/ports-carrier`), in the test process: a box's
// forwards and whether it can forward, as its carrier says them.

import { BACKGROUND_CONTEXT as context } from "@earendil-works/pi-roam/v1";
import type { MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Forward, ForwardId, ForwardStatus } from "@earendil-works/pi-roam/v1/ports";
import { ForwardCarriers, type ForwardOpen } from "@earendil-works/pi-roam/v1/server/ports";
import { caseServer } from "@earendil-works/pi-roam/v1/testing";
import { Box, type TestCarrier } from "../../../test/plugins/ports-carrier/contract.ts";

async function carrier(): Promise<TestCarrier> {
	const { value } = await caseServer().host.registry(ForwardCarriers, context);
	// The test carrier plugin contributes its own type.
	return value.get(Box.name)!.value as TestCarrier;
}

/** Box `machine` forwards `request.port`, the forward it answers. */
export async function forward(machine: MachineId, request: ForwardOpen): Promise<Forward> {
	return (await carrier()).open(machine, request, context);
}

/** Makes `forward` of `machine` public or private. */
export async function setPublic(machine: MachineId, forward: ForwardId, open: boolean): Promise<void> {
	await (await carrier()).setPublic(machine, { forward, public: open }, context);
}

/** Closes `forward` of `machine`. */
export async function close(machine: MachineId, forward: ForwardId): Promise<void> {
	await (await carrier()).close(machine, forward, context);
}

/** Takes `forward`'s addresses away. */
export async function withoutAddress(machine: MachineId, forward: ForwardId): Promise<void> {
	(await carrier()).withoutAddress(machine, forward);
}

/** Says whether `machine` can forward now, and why not. */
export async function setStatus(machine: MachineId, status: ForwardStatus): Promise<void> {
	(await carrier()).setStatus(machine, status);
}
