// The carrier a call reaches a machine's forwards through, after the machine rule for the caller in the workspace the
// call names the machine in. The machine's kind is read from the things layer's answer there, never from the caller.

import {
	type Caller,
	type Ctx,
	callerKeyOf,
	invalid,
	type Reference,
	type RegistryValue,
	type TableItem,
	type WorkspaceId,
} from "@earendil-works/pi-roam/v1";
import { Machine, type MachineId } from "@earendil-works/pi-roam/v1/environments";
import type { Things } from "@earendil-works/pi-roam/v1/server";
import type { MachineRules } from "@earendil-works/pi-roam/v1/server/environments";
import type { ForwardCarrier } from "./contract.server.ts";
import { messages } from "./messages.ts";

/** The forward carrier of `machine` for `caller` at `workspace` (see the file's head), of `carriers` by kind, by the machine rule `rules`. */
export async function carrierFor(
	rules: RegistryValue<MachineRules>,
	things: Reference<typeof Things>,
	carriers: ReadonlyMap<string, TableItem<ForwardCarrier>>,
	workspace: WorkspaceId,
	machine: MachineId,
	caller: Caller,
	ctx: Ctx,
): Promise<ForwardCarrier> {
	await rules.value.check({ workspace, machine, caller }, ctx);
	const answer = await things.answerOf({ workspace, thing: machine, callerKey: callerKeyOf(caller) }, ctx);
	const carrier = answer?.implements === Machine.name ? carriers.get(answer.kind)?.value : undefined;
	if (carrier === undefined) {
		throw invalid("args", `ports: machine ${machine} can't forward ports (its kind carries no forwards)`, {
			message: messages.message("noCarrier"),
		});
	}
	return carrier;
}
