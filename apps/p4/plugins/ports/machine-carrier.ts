// The carrier a call reaches a machine's forwards through: the machine rule checked for the caller where the port
// forwards thing is held (a person's Use, the agents' Work, `checkMachine`), the machine's kind read from the things
// layer's answer there (never from the caller), and its kind's carrier from `ForwardCarriers`; a kind with none (an SSH
// host) is refused, saying so.

import {
	type Caller,
	type Context,
	callerKeyOf,
	invalid,
	type Reference,
	type TableItem,
	type WorkspaceId,
} from "@earendil-works/p4/v1";
import { type MachineId, MachineV1 } from "@earendil-works/p4/v1/environments";
import type { Things } from "@earendil-works/p4/v1/server";
import { checkMachine } from "@earendil-works/p4/v1/server/environments";
import type { ForwardCarrier } from "./contract.server.ts";
import { messages } from "./messages.ts";

/** The forward carrier of `machine` for `caller` at `workspace` (see the file's head), of `carriers` by kind. */
export async function carrierFor(
	things: Reference<typeof Things>,
	carriers: ReadonlyMap<string, TableItem<ForwardCarrier>>,
	workspace: WorkspaceId,
	machine: MachineId,
	caller: Caller,
	context: Context,
): Promise<ForwardCarrier> {
	const answer = await things.answerOf({ workspace, thing: machine, callerKey: callerKeyOf(caller) }, context);
	const machineAnswer = answer !== null && answer.implements === MachineV1.name ? answer : undefined;
	checkMachine(machine, caller, machineAnswer);
	const carrier = machineAnswer === undefined ? undefined : carriers.get(machineAnswer.kind)?.value;
	if (carrier === undefined) {
		throw invalid("args", `ports: machine ${machine} can't forward ports (its kind carries no forwards)`, {
			message: messages.message("noCarrier"),
		});
	}
	return carrier;
}
